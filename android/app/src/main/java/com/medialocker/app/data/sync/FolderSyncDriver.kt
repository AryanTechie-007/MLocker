package com.medialocker.app.data.sync

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import com.medialocker.app.core.crypto.PairedAccountState
import com.medialocker.app.core.crypto.SyncPacketCodec
import com.medialocker.app.core.domain.DomainValidators
import com.medialocker.app.core.domain.SyncDeltaEnvelope
import com.medialocker.app.data.db.MediaRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.Locale

data class FolderSyncResult(
    val importedPackets: Int = 0,
    val importedChanges: Int = 0,
    val exportedPackets: Int = 0,
    val exportedChanges: Int = 0,
)

/**
 * Option 2: Storage Access Framework (Syncthing) encrypted JSON delta driver.
 * Reads <tree>/<syncNamespaceId>/peers/<peerDeviceId>/<seq>.mlsync and writes
 * outgoing packets exclusively under <tree>/<syncNamespaceId>/peers/<ownDeviceId>/.
 */
class FolderSyncDriver(
    private val context: Context,
    private val repository: MediaRepository,
) {
    private val packetRegex = Regex("^(\\d{6,})\\.mlsync$")
    private val peerDirRegex = Regex("^[A-Za-z0-9_-]{4,128}$")

    suspend fun sync(account: PairedAccountState): Pair<FolderSyncResult, PairedAccountState> =
        withContext(Dispatchers.IO) {
            val treeStr = account.folderTreeUri ?: return@withContext FolderSyncResult() to account
            val treeUri = Uri.parse(treeStr)
            val root = DocumentFile.fromTreeUri(context, treeUri)
                ?: throw IllegalStateException("Sync folder is no longer accessible. Re-select it in Settings.")
            if (!root.canRead() || !root.canWrite()) {
                throw IllegalStateException("Missing read/write permission for sync folder.")
            }

            val nsDir = findOrCreateDir(root, account.syncNamespaceId)
            val peersDir = findOrCreateDir(nsDir, "peers")
            val ownDir = findOrCreateDir(peersDir, account.deviceId)

            var importedPackets = 0
            var importedChanges = 0
            val updatedPeerCursors = account.peerFolderCursors.toMutableMap()

            // 1. Ingest incoming encrypted delta packets from peers (Desktop or other devices)
            for (peerDir in peersDir.listFiles()) {
                if (!peerDir.isDirectory) continue
                val peerDeviceId = peerDir.name ?: continue
                if (peerDeviceId == account.deviceId || !peerDirRegex.matches(peerDeviceId)) continue

                val lastSeq = updatedPeerCursors[peerDeviceId] ?: 0
                val candidates = peerDir.listFiles()
                    .mapNotNull { file ->
                        if (!file.isFile) return@mapNotNull null
                        val name = file.name ?: return@mapNotNull null
                        val match = packetRegex.matchEntire(name) ?: return@mapNotNull null
                        val seq = match.groupValues[1].toIntOrNull() ?: return@mapNotNull null
                        if (seq > lastSeq) Triple(seq, file, name) else null
                    }
                    .sortedBy { it.first }

                for ((seq, file, _) in candidates) {
                    val bytes = context.contentResolver.openInputStream(file.uri)?.use { it.readBytes() }
                        ?: continue
                    if (bytes.size > SyncPacketCodec.MAX_PACKET_BYTES) continue
                    val envelope = SyncPacketCodec.open(
                        packet = bytes,
                        folderKeyBase64 = account.folderKeyBase64,
                        expectedNamespaceId = account.syncNamespaceId,
                        expectedOriginDeviceId = peerDeviceId,
                        expectedSeq = seq,
                    )
                    if (envelope.changes.isNotEmpty()) {
                        importedChanges += repository.applyIncomingChanges(envelope.changes, peerDeviceId)
                    }
                    updatedPeerCursors[peerDeviceId] = seq
                    importedPackets++
                }
            }

            // 2. Export local unexported outbox items
            var exportedSeq = account.exportedOutboxSeq
            var outgoingFolderSeq = account.outgoingFolderSeq
            var exportedPackets = 0
            var exportedChanges = 0

            while (true) {
                val entries = repository.getUnexportedFolderOutbox(exportedSeq, 500)
                if (entries.isEmpty()) break

                val wireChanges = repository.buildOutgoingWireChanges(entries)
                exportedSeq = entries.last().seq

                if (wireChanges.isNotEmpty()) {
                    outgoingFolderSeq += 1
                    val envelope = SyncDeltaEnvelope(
                        format = "mlocker-delta",
                        version = 1,
                        syncNamespaceId = account.syncNamespaceId,
                        originDeviceId = account.deviceId,
                        seq = outgoingFolderSeq,
                        sentAt = DomainValidators.nowIso(),
                        changes = wireChanges,
                    )
                    val packetBytes = SyncPacketCodec.seal(envelope, account.folderKeyBase64)
                    val finalName = String.format(Locale.US, "%06d.mlsync", outgoingFolderSeq)
                    val tmpName = "$finalName.tmp"
                    val tmpFile = ownDir.createFile("application/octet-stream", tmpName)
                        ?: throw IllegalStateException("Could not create sync delta file in folder")
                    context.contentResolver.openOutputStream(tmpFile.uri)?.use { out ->
                        out.write(packetBytes)
                        out.flush()
                    } ?: throw IllegalStateException("Could not write sync delta file")
                    if (!tmpFile.renameTo(finalName)) {
                        // Fallback if storage provider forbids rename: write directly under finalName
                        val direct = ownDir.findFile(finalName)
                            ?: ownDir.createFile("application/octet-stream", finalName)
                            ?: throw IllegalStateException("Could not finalize sync delta file")
                        context.contentResolver.openOutputStream(direct.uri)?.use { out ->
                            out.write(packetBytes)
                            out.flush()
                        }
                        tmpFile.delete()
                    }
                    exportedPackets++
                    exportedChanges += wireChanges.size
                }
            }

            val nextAccount = account.copy(
                exportedOutboxSeq = exportedSeq,
                outgoingFolderSeq = outgoingFolderSeq,
                peerFolderCursors = updatedPeerCursors,
            )
            FolderSyncResult(
                importedPackets = importedPackets,
                importedChanges = importedChanges,
                exportedPackets = exportedPackets,
                exportedChanges = exportedChanges,
            ) to nextAccount
        }

    private fun findOrCreateDir(parent: DocumentFile, name: String): DocumentFile {
        val existing = parent.findFile(name)
        if (existing != null && existing.isDirectory) return existing
        return parent.createDirectory(name)
            ?: throw IllegalStateException("Unable to create sync directory '$name'")
    }
}
