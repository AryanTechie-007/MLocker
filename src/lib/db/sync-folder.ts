/**
 * Option 2: Syncthing / Synced-Folder Encrypted JSON Delta Driver
 *
 * Writes locally authored changes (origin === null) as AES-256-GCM encrypted
 * .mlsync packets under <syncFolderPath>/<syncNamespaceId>/peers/<desktopDeviceId>/
 * and ingests packets written by paired peers into <peerDeviceId>/.
 * Never touches or syncs raw SQLite .db files.
 */

import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import {
  DELTA_PACKET_FORMAT,
  MAX_PACKET_CHANGES,
  SYNC_PROTOCOL_VERSION,
} from "@/lib/domain/sync";
import { SafeIdSchema } from "@/lib/domain/validation";
import { openSyncPacket, sealSyncPacket } from "@/lib/sync-packet";
import {
  applyBatch,
  ensureSyncConfig,
  getFolderKeyBase64,
  journalToWire,
} from "@/lib/db/sync";

const PACKET_FILE_RE = /^(\d{6,})\.mlsync$/;
const PEER_DIR_RE = /^[A-Za-z0-9_-]{4,128}$/;

export interface FolderSyncSummary {
  configured: boolean;
  importedPackets: number;
  importedChanges: number;
  exportedPackets: number;
  exportedChanges: number;
  error: string | null;
}

function parsePeerCursors(raw: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const obj: unknown = JSON.parse(raw);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (PEER_DIR_RE.test(k) && typeof v === "number" && Number.isInteger(v) && v >= 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function formatSeqFilename(seq: number): string {
  return `${String(seq).padStart(6, "0")}.mlsync`;
}

export function validateSyncFolderPath(folderPath: string): string {
  const resolved = path.resolve(folderPath.trim());
  if (!fs.existsSync(resolved)) {
    throw new Error("Selected sync folder does not exist.");
  }
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    throw new Error("Sync path must be a folder, not a file.");
  }
  // Probe writeability without leaving debris
  fs.accessSync(resolved, fs.constants.R_OK | fs.constants.W_OK);
  return resolved;
}

const activeFolderRuns = new Map<string, Promise<FolderSyncSummary>>();

/**
 * Runs one bidirectional folder sync pass (ingest peers -> export local deltas)
 * serialized per userId.
 */
export function runFolderSync(userId: string): Promise<FolderSyncSummary> {
  const existing = activeFolderRuns.get(userId);
  if (existing) return existing;
  const run = runFolderSyncImpl(userId).finally(() =>
    activeFolderRuns.delete(userId)
  );
  activeFolderRuns.set(userId, run);
  return run;
}

async function runFolderSyncImpl(userId: string): Promise<FolderSyncSummary> {
  const config = await ensureSyncConfig(userId);
  if (!config.syncFolderPath) {
    return {
      configured: false,
      importedPackets: 0,
      importedChanges: 0,
      exportedPackets: 0,
      exportedChanges: 0,
      error: null,
    };
  }

  let folderKeyBase64: string;
  try {
    folderKeyBase64 = getFolderKeyBase64(config);
  } catch {
    const message = "Sync folder key could not be unlocked with the current app secret.";
    await prisma.userSyncConfig.update({
      where: { userId },
      data: { lastFolderError: message },
    });
    return {
      configured: true,
      importedPackets: 0,
      importedChanges: 0,
      exportedPackets: 0,
      exportedChanges: 0,
      error: message,
    };
  }

  let importedPackets = 0;
  let importedChanges = 0;
  let exportedPackets = 0;
  let exportedChanges = 0;

  try {
    const rootDir = validateSyncFolderPath(config.syncFolderPath);
    const namespaceDir = path.join(rootDir, config.syncNamespaceId);
    const peersDir = path.join(namespaceDir, "peers");
    const ownDir = path.join(peersDir, config.desktopDeviceId);
    fs.mkdirSync(ownDir, { recursive: true });

    // 1. Ingest incoming peer .mlsync packets
    const cursors = parsePeerCursors(config.peerFolderCursors);
    const peerEntries = fs.readdirSync(peersDir, { withFileTypes: true });
    for (const entry of peerEntries) {
      if (!entry.isDirectory()) continue;
      const peerDeviceId = entry.name;
      if (
        peerDeviceId === config.desktopDeviceId ||
        !PEER_DIR_RE.test(peerDeviceId) ||
        !SafeIdSchema.safeParse(peerDeviceId).success
      ) {
        continue;
      }

      const peerDir = path.join(peersDir, peerDeviceId);
      const lastSeq = cursors[peerDeviceId] ?? 0;
      const packetFiles = fs
        .readdirSync(peerDir, { withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => {
          const m = f.name.match(PACKET_FILE_RE);
          return m ? { name: f.name, seq: Number(m[1]) } : null;
        })
        .filter((f): f is { name: string; seq: number } =>
          Boolean(f && Number.isSafeInteger(f.seq) && f.seq > lastSeq)
        )
        .sort((a, b) => a.seq - b.seq);

      for (const pf of packetFiles) {
        const bytes = fs.readFileSync(path.join(peerDir, pf.name));
        const envelope = openSyncPacket(bytes, folderKeyBase64, {
          syncNamespaceId: config.syncNamespaceId,
          originDeviceId: peerDeviceId,
          seq: pf.seq,
        });
        if (envelope.changes.length > 0) {
          const results = await applyBatch(
            userId,
            peerDeviceId,
            envelope.changes,
            "folder"
          );
          importedChanges += results.filter(
            (r) => r.status === "applied" || r.status === "remap"
          ).length;
        }
        cursors[peerDeviceId] = pf.seq;
        importedPackets++;
      }
    }

    if (importedPackets > 0) {
      await prisma.userSyncConfig.update({
        where: { userId },
        data: { peerFolderCursors: JSON.stringify(cursors) },
      });
    }

    // 2. Export locally authored changes (origin === null) since exportedUpTo
    let exportedUpTo = config.exportedUpTo;
    let outgoingSeq = config.outgoingFolderSeq;
    for (let round = 0; round < 200; round++) {
      const rows = await prisma.syncChange.findMany({
        where: {
          userId,
          origin: null,
          id: { gt: exportedUpTo },
        },
        orderBy: { id: "asc" },
        take: MAX_PACKET_CHANGES,
      });
      if (rows.length === 0) break;

      const wireChanges = await journalToWire(userId, rows);
      exportedUpTo = rows[rows.length - 1].id;

      if (wireChanges.length > 0) {
        outgoingSeq += 1;
        const packetBytes = sealSyncPacket(
          {
            format: DELTA_PACKET_FORMAT,
            version: SYNC_PROTOCOL_VERSION,
            syncNamespaceId: config.syncNamespaceId,
            originDeviceId: config.desktopDeviceId,
            seq: outgoingSeq,
            sentAt: new Date().toISOString(),
            changes: wireChanges,
          },
          folderKeyBase64
        );
        const targetFile = path.join(ownDir, formatSeqFilename(outgoingSeq));
        const tmpFile = `${targetFile}.${process.pid}.tmp`;
        fs.writeFileSync(tmpFile, packetBytes);
        fs.renameSync(tmpFile, targetFile);
        exportedPackets++;
        exportedChanges += wireChanges.length;
      }

      await prisma.userSyncConfig.update({
        where: { userId },
        data: {
          outgoingFolderSeq: outgoingSeq,
          exportedUpTo,
        },
      });
    }

    await prisma.userSyncConfig.update({
      where: { userId },
      data: {
        lastFolderSyncAt: new Date(),
        lastFolderError: null,
      },
    });

    return {
      configured: true,
      importedPackets,
      importedChanges,
      exportedPackets,
      exportedChanges,
      error: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Folder sync failed";
    await prisma.userSyncConfig.update({
      where: { userId },
      data: { lastFolderError: message },
    });
    return {
      configured: true,
      importedPackets,
      importedChanges,
      exportedPackets,
      exportedChanges,
      error: message,
    };
  }
}
