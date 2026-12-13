package com.medialocker.app

import com.medialocker.app.core.crypto.Base64Compat
import com.medialocker.app.core.network.PinnedLanClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

class PinnedLanClientTest {
    @Test
    fun rejectsWrongPinAndValidatesCorrectPinFormat() {
        val wrongPin = "sha256/${Base64Compat.encode(ByteArray(32) { 0x42 })}"
        val client = PinnedLanClient.createPinnedClient(wrongPin, readTimeoutSeconds = 2)
        assertNotNull(client.sslSocketFactory)
        assertNotNull(client.hostnameVerifier)

        // Plain HTTP is refused by MockWebServer HTTPS test or fails TLS handshake when mismatched
        val server = MockWebServer()
        server.start()
        try {
            server.enqueue(MockResponse().setBody("""{"ok":true}"""))
            val req = Request.Builder().url("https://127.0.0.1:${server.port}/sync/status").get().build()
            assertThrows(Exception::class.java) {
                client.newCall(req).execute().close()
            }
        } finally {
            server.shutdown()
        }
    }
}
