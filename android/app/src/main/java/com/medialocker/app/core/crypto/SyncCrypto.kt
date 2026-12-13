package com.medialocker.app.core.crypto

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.medialocker.app.core.domain.SyncDeltaEnvelope
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class SyncPacketException(message: String, cause: Throwable? = null) : Exception(message, cause)

/**
 * Encrypts/decrypts .mlsync packets using the exact byte layout shared with Desktop:
 * [MLKS (4B)] [0x01 (1B)] [IV (12B)] [ciphertext || authTag (16B)]
 */
object SyncPacketCodec {
    private val MAGIC = "MLKS".toByteArray(StandardCharsets.US_ASCII)
    private const val PACKET_VERSION: Byte = 0x01
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128
    private const val TAG_BYTES = 16
    private const val MIN_BYTES = 4 + 1 + IV_BYTES + TAG_BYTES
    const val MAX_PACKET_BYTES = 10 * 1024 * 1024

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }
    private val secureRandom = SecureRandom()

    private fun decodeKey(folderKeyBase64: String): SecretKeySpec {
        val raw = Base64Compat.decode(folderKeyBase64)
        if (raw.size != 32) {
            throw SyncPacketException("Folder encryption key must be 32 bytes")
        }
        return SecretKeySpec(raw, "AES")
    }

    private fun buildAad(syncNamespaceId: String, originDeviceId: String, seq: Int): ByteArray =
        "mlocker-sync-v1|$syncNamespaceId|$originDeviceId|$seq".toByteArray(StandardCharsets.UTF_8)

    fun seal(envelope: SyncDeltaEnvelope, folderKeyBase64: String): ByteArray {
        val keySpec = decodeKey(folderKeyBase64)
        val iv = ByteArray(IV_BYTES).also { secureRandom.nextBytes(it) }
        val aad = buildAad(envelope.syncNamespaceId, envelope.originDeviceId, envelope.seq)
        val plaintext = json.encodeToString(envelope).toByteArray(StandardCharsets.UTF_8)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, keySpec, GCMParameterSpec(TAG_BITS, iv))
        cipher.updateAAD(aad)
        val ciphertextWithTag = cipher.doFinal(plaintext)

        val out = ByteBuffer.allocate(MAGIC.size + 1 + IV_BYTES + ciphertextWithTag.size)
        out.put(MAGIC)
        out.put(PACKET_VERSION)
        out.put(iv)
        out.put(ciphertextWithTag)
        val bytes = out.array()
        if (bytes.size > MAX_PACKET_BYTES) {
            throw SyncPacketException("Sync packet exceeds size limit")
        }
        return bytes
    }

    fun open(
        packet: ByteArray,
        folderKeyBase64: String,
        expectedNamespaceId: String,
        expectedOriginDeviceId: String,
        expectedSeq: Int,
    ): SyncDeltaEnvelope {
        if (packet.size < MIN_BYTES) throw SyncPacketException("Truncated sync packet")
        if (packet.size > MAX_PACKET_BYTES) throw SyncPacketException("Sync packet too large")
        if (!packet.copyOfRange(0, 4).contentEquals(MAGIC)) {
            throw SyncPacketException("Invalid sync packet magic")
        }
        if (packet[4] != PACKET_VERSION) {
            throw SyncPacketException("Unsupported sync packet version")
        }

        val keySpec = decodeKey(folderKeyBase64)
        val iv = packet.copyOfRange(5, 5 + IV_BYTES)
        val ciphertextWithTag = packet.copyOfRange(5 + IV_BYTES, packet.size)
        val aad = buildAad(expectedNamespaceId, expectedOriginDeviceId, expectedSeq)

        val plaintext = try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, keySpec, GCMParameterSpec(TAG_BITS, iv))
            cipher.updateAAD(aad)
            cipher.doFinal(ciphertextWithTag)
        } catch (e: Exception) {
            throw SyncPacketException("Failed decrypting sync packet", e)
        }

        val envelope = try {
            json.decodeFromString<SyncDeltaEnvelope>(String(plaintext, StandardCharsets.UTF_8))
        } catch (e: Exception) {
            throw SyncPacketException("Invalid JSON inside sync packet", e)
        }

        if (envelope.syncNamespaceId != expectedNamespaceId ||
            envelope.originDeviceId != expectedOriginDeviceId ||
            envelope.seq != expectedSeq
        ) {
            throw SyncPacketException("Envelope metadata mismatch")
        }
        return envelope
    }
}

/**
 * Pure JVM-safe Base64 helper wrapper so unit tests on desktop JVM (without Android android.util.Base64 mocks)
 * can use java.util.Base64 automatically.
 */
object Base64Compat {
    fun decode(input: String): ByteArray = java.util.Base64.getDecoder().decode(input.trim())
    fun encode(bytes: ByteArray): String = java.util.Base64.getEncoder().encodeToString(bytes)
}

data class PairedAccountState(
    val token: String,
    val deviceId: String,
    val deviceName: String,
    val syncNamespaceId: String,
    val desktopDeviceId: String,
    val folderKeyBase64: String,
    val tlsPin: String,
    val accountEmail: String,
    val desktopName: String,
    val lanAddrs: List<String>,
    val folderTreeUri: String?,
    val lanCursor: Int,
    val exportedOutboxSeq: Long,
    val outgoingFolderSeq: Int,
    val peerFolderCursors: Map<String, Int>,
    val lastSyncAtMs: Long?,
    val lastSyncTransport: String?,
    val lastError: String?,
)

/**
 * Android Keystore-backed storage for the single active paired Desktop account.
 */
class SyncCredentialStore(context: Context) {
    private val prefs: SharedPreferences = try {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "mlocker_sync_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    } catch (_: Exception) {
        context.getSharedPreferences("mlocker_sync_fallback_prefs", Context.MODE_PRIVATE)
    }

    private val json = Json { ignoreUnknownKeys = true }

    fun getPairedAccount(): PairedAccountState? {
        val token = prefs.getString("token", null) ?: return null
        val deviceId = prefs.getString("deviceId", null) ?: return null
        val syncNamespaceId = prefs.getString("syncNamespaceId", null) ?: return null
        val desktopDeviceId = prefs.getString("desktopDeviceId", null) ?: return null
        val folderKeyBase64 = prefs.getString("folderKeyBase64", null) ?: return null
        val tlsPin = prefs.getString("tlsPin", null) ?: return null

        val addrsRaw = prefs.getString("lanAddrs", "[]") ?: "[]"
        val addrs = runCatching { json.decodeFromString<List<String>>(addrsRaw) }.getOrDefault(emptyList())
        val peersRaw = prefs.getString("peerFolderCursors", "{}") ?: "{}"
        val peers = runCatching { json.decodeFromString<Map<String, Int>>(peersRaw) }.getOrDefault(emptyMap())
        val lastSync = prefs.getLong("lastSyncAtMs", -1L).let { if (it > 0) it else null }

        return PairedAccountState(
            token = token,
            deviceId = deviceId,
            deviceName = prefs.getString("deviceName", "Android") ?: "Android",
            syncNamespaceId = syncNamespaceId,
            desktopDeviceId = desktopDeviceId,
            folderKeyBase64 = folderKeyBase64,
            tlsPin = tlsPin,
            accountEmail = prefs.getString("accountEmail", "Local Account") ?: "Local Account",
            desktopName = prefs.getString("desktopName", "MLocker Desktop") ?: "MLocker Desktop",
            lanAddrs = addrs,
            folderTreeUri = prefs.getString("folderTreeUri", null),
            lanCursor = prefs.getInt("lanCursor", 0),
            exportedOutboxSeq = prefs.getLong("exportedOutboxSeq", 0L),
            outgoingFolderSeq = prefs.getInt("outgoingFolderSeq", 0),
            peerFolderCursors = peers,
            lastSyncAtMs = lastSync,
            lastSyncTransport = prefs.getString("lastSyncTransport", null),
            lastError = prefs.getString("lastError", null),
        )
    }

    fun savePairedAccount(state: PairedAccountState) {
        prefs.edit()
            .putString("token", state.token)
            .putString("deviceId", state.deviceId)
            .putString("deviceName", state.deviceName)
            .putString("syncNamespaceId", state.syncNamespaceId)
            .putString("desktopDeviceId", state.desktopDeviceId)
            .putString("folderKeyBase64", state.folderKeyBase64)
            .putString("tlsPin", state.tlsPin)
            .putString("accountEmail", state.accountEmail)
            .putString("desktopName", state.desktopName)
            .putString("lanAddrs", json.encodeToString(state.lanAddrs))
            .putString("folderTreeUri", state.folderTreeUri)
            .putInt("lanCursor", state.lanCursor)
            .putLong("exportedOutboxSeq", state.exportedOutboxSeq)
            .putInt("outgoingFolderSeq", state.outgoingFolderSeq)
            .putString("peerFolderCursors", json.encodeToString(state.peerFolderCursors))
            .putLong("lastSyncAtMs", state.lastSyncAtMs ?: -1L)
            .putString("lastSyncTransport", state.lastSyncTransport)
            .putString("lastError", state.lastError)
            .apply()
    }

    fun updateSyncProgress(
        lanCursor: Int? = null,
        exportedOutboxSeq: Long? = null,
        outgoingFolderSeq: Int? = null,
        peerFolderCursors: Map<String, Int>? = null,
        lanAddrs: List<String>? = null,
        folderTreeUri: String? = null,
        clearFolderTreeUri: Boolean = false,
        lastSyncAtMs: Long? = null,
        lastSyncTransport: String? = null,
        lastError: String? = null,
        clearError: Boolean = false,
    ) {
        val current = getPairedAccount() ?: return
        savePairedAccount(
            current.copy(
                lanCursor = lanCursor ?: current.lanCursor,
                exportedOutboxSeq = exportedOutboxSeq ?: current.exportedOutboxSeq,
                outgoingFolderSeq = outgoingFolderSeq ?: current.outgoingFolderSeq,
                peerFolderCursors = peerFolderCursors ?: current.peerFolderCursors,
                lanAddrs = lanAddrs ?: current.lanAddrs,
                folderTreeUri = if (clearFolderTreeUri) null else (folderTreeUri ?: current.folderTreeUri),
                lastSyncAtMs = lastSyncAtMs ?: current.lastSyncAtMs,
                lastSyncTransport = lastSyncTransport ?: current.lastSyncTransport,
                lastError = if (clearError) null else (lastError ?: current.lastError),
            )
        )
    }

    fun getOrCreateLocalDeviceId(): String {
        val existing = prefs.getString("localFallbackDeviceId", null)
        if (!existing.isNullOrBlank()) return existing
        val created = "mob_${java.util.UUID.randomUUID().toString().replace("-", "").take(16)}"
        prefs.edit().putString("localFallbackDeviceId", created).apply()
        return created
    }

    fun clearPairedAccount() {
        val localId = prefs.getString("localFallbackDeviceId", null)
        prefs.edit().clear().apply()
        if (localId != null) {
            prefs.edit().putString("localFallbackDeviceId", localId).apply()
        }
    }
}
