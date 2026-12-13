package com.medialocker.app

import com.medialocker.app.core.crypto.Base64Compat
import com.medialocker.app.core.crypto.SyncPacketCodec
import com.medialocker.app.core.crypto.SyncPacketException
import com.medialocker.app.core.domain.*
import kotlinx.serialization.json.JsonNull
import org.junit.Assert.*
import org.junit.Test
import java.security.SecureRandom

class SyncProtocolTest {
    @Test
    fun parsesValidQrUriAndRejectsMalformedOrUnsafeUris() {
        val valid = "mlocker://pair/v1?addrs=192.168.1.42%3A47832%2C100.64.0.9%3A47832&code=ABCD-EF23&pin=sha256%2F47DEQpj8HBSa%2B%2FTImW%2B5JCeuQeRkm5NMpJWZG3hSuFU%3D&acct=aryan%40local&desk=Desk-PC"
        val parsed = PairingQrPayload.parse(valid)
        assertNotNull(parsed)
        assertEquals(listOf("192.168.1.42:47832", "100.64.0.9:47832"), parsed!!.addrs)
        assertEquals("ABCD-EF23", parsed.code)
        assertEquals("sha256/47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=", parsed.pin)
        assertEquals("aryan@local", parsed.account)
        assertEquals("Desk-PC", parsed.desktopName)

        assertNull(PairingQrPayload.parse("https://evil.example/pair"))
        assertNull(PairingQrPayload.parse("mlocker://pair/v1?addrs=192.168.1.1:47832&code=ABC&pin=invalid&acct=a"))
    }

    @Test
    fun resolvesLwwWithOriginTieBreakerAndCanonicalDeduplication() {
        assertTrue(SyncConflictRules.incomingWins(null, VersionStamp(100, "a")))
        assertTrue(SyncConflictRules.incomingWins(VersionStamp(100, "a"), VersionStamp(101, "a")))
        assertFalse(SyncConflictRules.incomingWins(VersionStamp(100, "dev_b"), VersionStamp(100, "dev_b")))
        assertTrue(SyncConflictRules.incomingWins(VersionStamp(100, "dev_a"), VersionStamp(100, "dev_b")))
        assertFalse(SyncConflictRules.incomingWins(VersionStamp(100, "dev_b"), VersionStamp(100, "dev_a")))

        // Earlier creation wins; ties break by lexicographically smaller ID
        assertTrue(SyncConflictRules.shouldCanonicalBeatLocal(2000L, "m_desk", 1000L, "m_mob"))
        assertTrue(SyncConflictRules.shouldCanonicalBeatLocal(1000L, "m_b", 1000L, "m_a"))
        assertFalse(SyncConflictRules.shouldCanonicalBeatLocal(1000L, "m_a", 1000L, "m_b"))
    }

    @Test
    fun coalescesAndOrdersParentUpsertsAndChildDeletes() {
        val ordered = SyncConflictRules.coalesceChanges(
            listOf(
                WireChange("MediaSource", "s1", "upsert", 10L, "d1", "2026-12-13T10:00:00Z", JsonNull),
                WireChange("UserMedia", "m1", "upsert", 10L, "d1", "2026-12-13T10:00:00Z", JsonNull),
                WireChange("UserMedia", "m1", "upsert", 25L, "d1", "2026-12-13T10:00:15Z", JsonNull),
                WireChange("UserMedia", "m2", "delete", 30L, "d1", "2026-12-13T10:00:20Z"),
                WireChange("ActivitySession", "a1", "delete", 30L, "d1", "2026-12-13T10:00:20Z"),
            )
        )
        assertEquals(
            listOf(
                "UserMedia:m1:upsert:25",
                "MediaSource:s1:upsert:10",
                "ActivitySession:a1:delete:30",
                "UserMedia:m2:delete:30",
            ),
            ordered.map { "${it.entity}:${it.entityId}:${it.op}:${it.versionTs}" },
        )
    }

    @Test
    fun sealsAndOpensEncryptedMlsyncPacketsAndDetectsTampering() {
        val keyBytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val otherBytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val key = Base64Compat.encode(keyBytes)
        val otherKey = Base64Compat.encode(otherBytes)

        val env = SyncDeltaEnvelope(
            format = "mlocker-delta",
            version = 1,
            syncNamespaceId = "ns_123",
            originDeviceId = "dev_mob_1",
            seq = 4,
            sentAt = "2026-12-13T10:00:00Z",
            changes = listOf(
                WireChange("Collection", "col_1", "delete", 1797156000000L, "dev_mob_1", "2026-12-13T10:00:00Z")
            ),
        )

        val packet = SyncPacketCodec.seal(env, key)
        assertEquals("MLKS", String(packet.copyOfRange(0, 4)))

        val opened = SyncPacketCodec.open(packet, key, "ns_123", "dev_mob_1", 4)
        assertEquals(1, opened.changes.size)
        assertEquals("col_1", opened.changes[0].entityId)

        assertThrows(SyncPacketException::class.java) {
            SyncPacketCodec.open(packet, otherKey, "ns_123", "dev_mob_1", 4)
        }
        assertThrows(SyncPacketException::class.java) {
            SyncPacketCodec.open(packet, key, "ns_123", "dev_mob_1", 5)
        }
        val tampered = packet.copyOf()
        tampered[tampered.size - 1] = (tampered[tampered.size - 1].toInt() xor 0xff).toByte()
        assertThrows(SyncPacketException::class.java) {
            SyncPacketCodec.open(tampered, key, "ns_123", "dev_mob_1", 4)
        }
    }

    @Test
    fun enforcesSafeHttpUrlsAndSessionBounds() {
        assertTrue(DomainValidators.isValidSourceUrl("https://mangadex.org/title/123"))
        assertTrue(DomainValidators.isValidSourceUrl("http://localhost:3000"))
        assertFalse(DomainValidators.isValidSourceUrl("javascript:alert(1)"))
        assertFalse(DomainValidators.isValidSourceUrl("file:///etc/passwd"))
        assertFalse(DomainValidators.isValidSourceUrl("data:text/html,hi"))

        assertEquals(MediaType.NOVEL, MediaType.fromWire("book"))
        assertEquals(15, SessionAccounting.creditPulse(0, 1000L, 16000L, 15, isFocused = true))
        assertEquals(15, SessionAccounting.creditPulse(15, 1000L, 60000L, 15, isFocused = true))
        assertEquals(15, SessionAccounting.creditPulse(15, 1000L, 16000L, 15, isFocused = false))
    }
}
