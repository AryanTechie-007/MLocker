/**
 * Packs and unpacks MLocker export archives (.zip).
 *
 * Unpacking treats the archive as hostile input:
 * - the compressed upload size is capped before anything is parsed,
 * - only the known export file names are decompressed (everything else is ignored),
 * - decompressed output is counted as it streams and aborted past a hard cap,
 *   which defeats "zip bombs" even when the archive lies about its sizes,
 * - entry paths are never used to touch the filesystem.
 */

import { Gunzip, Unzip, UnzipInflate, strToU8, strFromU8, zipSync } from "fflate";
import { ARCHIVE_FILES } from "./domain/data-export";

export const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024; // 25 MB compressed upload
export const MAX_ENTRY_BYTES = 64 * 1024 * 1024; // 64 MB for any single JSON file
export const MAX_TOTAL_BYTES = 128 * 1024 * 1024; // 128 MB decompressed in total

export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArchiveError";
  }
}

const READABLE_FILES: string[] = [
  ARCHIVE_FILES.manifest,
  ARCHIVE_FILES.library,
  ARCHIVE_FILES.collections,
  ARCHIVE_FILES.sessions,
  ARCHIVE_FILES.preferences,
  ARCHIVE_FILES.history,
];

export function buildArchive(files: Record<string, string>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) {
    entries[name] = strToU8(content);
  }
  return zipSync(entries, { level: 6 });
}

/**
 * Maps an entry path to one of the export file names, or null to ignore it.
 * Accepts files at the root or inside a single top-level folder (people often
 * unzip and re-zip a backup, which wraps it in a folder).
 */
function resolveEntryName(path: string): string | null {
  const clean = path.replace(/\\/g, "/");
  if (clean.startsWith("__MACOSX/") || clean.endsWith("/")) return null;
  const parts = clean.split("/").filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;
  const base = parts[parts.length - 1];
  return READABLE_FILES.includes(base) ? base : null;
}

function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Decompresses the entries `resolveName` accepts (it maps an entry path to the
 * key to store it under, or null to skip it), with the same hostile-input caps
 * as backups: per-entry and total size limits enforced while streaming.
 */
export function extractZipEntries(
  bytes: Uint8Array,
  resolveName: (path: string) => string | null
): Map<string, Uint8Array> {
  if (bytes.length === 0) {
    throw new ArchiveError("The file is empty.");
  }
  if (bytes.length > MAX_ARCHIVE_BYTES) {
    throw new ArchiveError(
      `The file is too large (${Math.round(bytes.length / 1024 / 1024)} MB; limit ${MAX_ARCHIVE_BYTES / 1024 / 1024} MB).`
    );
  }
  if (!isZip(bytes)) {
    throw new ArchiveError("This file is not a .zip archive.");
  }

  const outputs = new Map<string, Uint8Array[]>();
  const finished = new Set<string>();
  let totalBytes = 0;
  let failure: ArchiveError | null = null;

  const unzipper = new Unzip();
  unzipper.register(UnzipInflate);
  unzipper.onfile = (file) => {
    if (failure) return;
    const name = resolveName(file.name);
    if (!name) return;
    if (outputs.has(name)) {
      failure = new ArchiveError(`The archive contains ${name} more than once.`);
      return;
    }
    if (file.compression !== 0 && file.compression !== 8) {
      failure = new ArchiveError(`${name} uses an unsupported compression method.`);
      return;
    }
    if (file.originalSize !== undefined && file.originalSize > MAX_ENTRY_BYTES) {
      failure = new ArchiveError(`${name} is too large to import.`);
      return;
    }

    const chunks: Uint8Array[] = [];
    outputs.set(name, chunks);
    let entryBytes = 0;

    file.ondata = (err, data, final) => {
      if (failure) return;
      if (err) {
        failure = new ArchiveError(`${name} is damaged and could not be read.`);
        return;
      }
      entryBytes += data.length;
      totalBytes += data.length;
      if (entryBytes > MAX_ENTRY_BYTES || totalBytes > MAX_TOTAL_BYTES) {
        failure = new ArchiveError("The archive expands to more data than MLocker will import.");
        try {
          file.terminate();
        } catch {
          // terminate is best-effort for synchronous decoders
        }
        return;
      }
      chunks.push(data);
      if (final) finished.add(name);
    };
    file.start();
  };

  try {
    unzipper.push(bytes, true);
  } catch {
    if (!failure) failure = new ArchiveError("The .zip file is damaged and could not be read.");
  }
  if (failure) throw failure;

  const result = new Map<string, Uint8Array>();
  for (const [name, chunks] of outputs) {
    if (!finished.has(name)) {
      throw new ArchiveError(`${name} is incomplete; the .zip file may be damaged.`);
    }
    result.set(name, joinChunks(chunks));
  }
  return result;
}

function joinChunks(chunks: Uint8Array[]): Uint8Array {
  const size = chunks.reduce((n, c) => n + c.length, 0);
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    joined.set(c, offset);
    offset += c.length;
  }
  return joined;
}

/** UTF-8 text without a leading BOM. */
export function decodeText(bytes: Uint8Array): string {
  const text = strFromU8(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** True when the bytes start a .zip archive. */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return isZip(bytes);
}

/** True when the bytes are gzip-compressed. */
export function looksLikeGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Gunzips with the same output cap as archive entries. */
export function gunzipLimited(bytes: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let failure: ArchiveError | null = null;
  const gunzip = new Gunzip((data) => {
    if (failure) return;
    total += data.length;
    if (total > MAX_ENTRY_BYTES) {
      failure = new ArchiveError("The file expands to more data than MLocker will import.");
      return;
    }
    chunks.push(data);
  });
  try {
    gunzip.push(bytes, true);
  } catch {
    if (!failure) failure = new ArchiveError("The .gz file is damaged and could not be read.");
  }
  if (failure) throw failure;
  return joinChunks(chunks);
}

/**
 * Extracts and JSON-parses the export documents from an archive.
 * Returns undefined for documents that are not present.
 */
export function readArchive(bytes: Uint8Array): Record<string, unknown> {
  const entries = extractZipEntries(bytes, resolveEntryName);
  const documents: Record<string, unknown> = {};
  for (const [name, data] of entries) {
    try {
      documents[name] = JSON.parse(decodeText(data));
    } catch {
      throw new ArchiveError(`${name} is not valid JSON.`);
    }
  }
  return documents;
}
