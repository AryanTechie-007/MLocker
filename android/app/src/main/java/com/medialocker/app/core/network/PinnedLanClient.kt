package com.medialocker.app.core.network

import com.medialocker.app.core.crypto.Base64Compat
import com.medialocker.app.core.domain.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.BufferedReader
import java.io.InputStreamReader
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.TimeUnit
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager

class LanSyncException(
    message: String,
    val statusCode: Int = 0,
    val isUnauthorized: Boolean = false,
) : Exception(message)

/**
 * OkHttp TLS client configured strictly with SPKI certificate pinning against
 * Desktop's QR-provided `sha256/<base64>` fingerprint. Rejects all other certs.
 */
object PinnedLanClient {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    fun computeSpkiPin(cert: X509Certificate): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(cert.publicKey.encoded)
        return "sha256/${Base64Compat.encode(digest)}"
    }

    fun createPinnedClient(expectedPin: String, readTimeoutSeconds: Long = 15): OkHttpClient {
        val expectedBytes = runCatching {
            Base64Compat.decode(expectedPin.removePrefix("sha256/"))
        }.getOrNull() ?: throw IllegalArgumentException("Invalid SPKI pin format")

        val trustManager = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()

            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                val leaf = chain?.firstOrNull()
                    ?: throw CertificateException("No server certificate presented")
                val actualDigest = MessageDigest.getInstance("SHA-256")
                    .digest(leaf.publicKey.encoded)
                if (!MessageDigest.isEqual(actualDigest, expectedBytes)) {
                    throw CertificateException("Server certificate SPKI pin mismatch")
                }
            }
        }

        val sslContext = SSLContext.getInstance("TLS").apply {
            init(null, arrayOf(trustManager), SecureRandom())
        }

        // Pinning binds cryptographically to Desktop's ECDSA public key rather than DNS hostname
        val verifier = HostnameVerifier { _, session ->
            val certs = runCatching { session.peerCertificates }.getOrNull() ?: return@HostnameVerifier false
            val leaf = certs.firstOrNull() as? X509Certificate ?: return@HostnameVerifier false
            val actual = MessageDigest.getInstance("SHA-256").digest(leaf.publicKey.encoded)
            MessageDigest.isEqual(actual, expectedBytes)
        }

        return OkHttpClient.Builder()
            .sslSocketFactory(sslContext.socketFactory, trustManager)
            .hostnameVerifier(verifier)
            .connectTimeout(4, TimeUnit.SECONDS)
            .readTimeout(readTimeoutSeconds, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .build()
    }

    suspend fun findReachableHost(addrs: List<String>, tlsPin: String): String? =
        withContext(Dispatchers.IO) {
            val client = createPinnedClient(tlsPin, readTimeoutSeconds = 4)
            for (addr in addrs) {
                val ok = runCatching {
                    val req = Request.Builder()
                        .url("https://$addr/sync/status")
                        .get()
                        .build()
                    client.newCall(req).execute().use { it.isSuccessful }
                }.getOrDefault(false)
                if (ok) return@withContext addr
            }
            null
        }

    suspend fun pair(
        addrs: List<String>,
        tlsPin: String,
        code: String,
        deviceName: String,
    ): Pair<String, PairResponse> = withContext(Dispatchers.IO) {
        val client = createPinnedClient(tlsPin, readTimeoutSeconds = 12)
        val bodyStr = json.encodeToString(PairRequest(code = code, name = deviceName, platform = "android"))
        var lastError: Exception? = null

        for (addr in addrs) {
            try {
                val req = Request.Builder()
                    .url("https://$addr/sync/pair")
                    .post(bodyStr.toRequestBody(jsonMedia))
                    .build()
                client.newCall(req).execute().use { res ->
                    val raw = res.body?.string().orEmpty()
                    if (!res.isSuccessful) {
                        val msg = extractError(raw) ?: "Pairing failed (HTTP ${res.code})"
                        throw LanSyncException(msg, statusCode = res.code)
                    }
                    val parsed = json.decodeFromString<PairResponse>(raw)
                    return@withContext addr to parsed
                }
            } catch (e: LanSyncException) {
                // Server responded and rejected code; don't retry same code against other IPs
                throw e
            } catch (e: Exception) {
                lastError = e
            }
        }
        throw LanSyncException(
            "Could not reach Desktop on Wi-Fi (${lastError?.message ?: "timeout"}). Ensure both devices are on the same network.",
        )
    }

    suspend fun push(
        addr: String,
        tlsPin: String,
        token: String,
        changes: List<WireChange>,
        historyBundle: SyncHistoryBundle? = null,
    ): PushResponse = withContext(Dispatchers.IO) {
        val client = createPinnedClient(tlsPin, readTimeoutSeconds = 20)
        val payload = json.encodeToString(PushBody(changes, historyBundle))
        val req = Request.Builder()
            .url("https://$addr/sync/push")
            .header("Authorization", "Bearer $token")
            .post(payload.toRequestBody(jsonMedia))
            .build()
        client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (res.code == 401) {
                throw LanSyncException("Device pairing was revoked on Desktop.", 401, isUnauthorized = true)
            }
            if (!res.isSuccessful) {
                throw LanSyncException(extractError(raw) ?: "Push failed (${res.code})", res.code)
            }
            json.decodeFromString<PushResponse>(raw)
        }
    }

    suspend fun pull(
        addr: String,
        tlsPin: String,
        token: String,
        cursor: Int,
        limit: Int = 500,
        protocol: Int = 2,
    ): PullResponse = withContext(Dispatchers.IO) {
        val client = createPinnedClient(tlsPin, readTimeoutSeconds = 20)
        val req = Request.Builder()
            .url("https://$addr/sync/pull?cursor=$cursor&limit=$limit&protocol=$protocol")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        client.newCall(req).execute().use { res ->
            val raw = res.body?.string().orEmpty()
            if (res.code == 401) {
                throw LanSyncException("Device pairing was revoked on Desktop.", 401, isUnauthorized = true)
            }
            if (!res.isSuccessful) {
                throw LanSyncException(extractError(raw) ?: "Pull failed (${res.code})", res.code)
            }
            json.decodeFromString<PullResponse>(raw)
        }
    }

    /**
     * Opens a blocking SSE connection to Desktop `/sync/events`; invokes `onChanges`
     * whenever Desktop emits an `event: changes` frame, and returns when closed.
     */
    fun listenEvents(
        addr: String,
        tlsPin: String,
        token: String,
        cursor: Int,
        onChanges: () -> Unit,
        onCallCreated: (okhttp3.Call) -> Unit,
        shouldStop: () -> Boolean,
    ) {
        val client = createPinnedClient(tlsPin, readTimeoutSeconds = 0)
        val req = Request.Builder()
            .url("https://$addr/sync/events?cursor=$cursor")
            .header("Authorization", "Bearer $token")
            .header("Accept", "text/event-stream")
            .get()
            .build()
        val call = client.newCall(req)
        onCallCreated(call)
        call.execute().use { res ->
            if (res.code == 401) {
                throw LanSyncException("Device pairing revoked", 401, isUnauthorized = true)
            }
            if (!res.isSuccessful) {
                throw LanSyncException("Event stream failed (${res.code})", res.code)
            }
            val body = res.body ?: return
            BufferedReader(InputStreamReader(body.byteStream())).use { reader ->
                var eventName = ""
                while (!shouldStop()) {
                    val line = reader.readLine() ?: break
                    when {
                        line.startsWith("event:") -> eventName = line.removePrefix("event:").trim()
                        line.startsWith("data:") && eventName == "changes" -> onChanges()
                        line.isEmpty() -> eventName = ""
                    }
                }
            }
        }
    }

    private fun extractError(raw: String): String? {
        return runCatching {
            val idx = raw.indexOf("\"error\"")
            if (idx < 0) return null
            val obj = kotlinx.serialization.json.Json.parseToJsonElement(raw)
            (obj as? kotlinx.serialization.json.JsonObject)?.get("error")?.toString()?.trim('"')
        }.getOrNull()
    }
}
