import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/gif": ".gif",
};

const MAX_BYTES = 4 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 4500;

export function getPosterCacheDir(): string {
  const base = process.env.MLOCKER_USER_DATA || path.join(process.cwd(), ".cache");
  return path.join(base, "posters");
}

export function getPosterCacheHash(rawUrl: string): string | null {
  const parsed = validateSafePosterUrl(rawUrl);
  if (!parsed) return null;
  return crypto.createHash("sha256").update(parsed.toString()).digest("hex");
}

function buildHashSet(urls?: readonly string[]): Set<string> {
  const out = new Set<string>();
  if (!urls) return out;
  for (const raw of urls) {
    const trimmed = (raw || "").trim();
    if (!trimmed) continue;
    const h = getPosterCacheHash(trimmed);
    if (h) out.add(h);
  }
  return out;
}

export function isPosterCached(rawUrl: string): boolean {
  const hash = getPosterCacheHash(rawUrl);
  if (!hash) return false;
  return Boolean(findCachedFile(getPosterCacheDir(), hash));
}

export async function warmPosterUrls(
  urls: readonly string[],
  concurrency = 8
): Promise<{ checked: number; cachedNow: number; alreadyCached: number; failed: number }> {
  const unique = Array.from(new Set(urls.map((u) => (u || "").trim()).filter(Boolean)));
  let cachedNow = 0;
  let alreadyCached = 0;
  let failed = 0;
  let idx = 0;

  async function worker() {
    while (idx < unique.length) {
      const current = unique[idx++];
      if (isPosterCached(current)) {
        alreadyCached++;
        continue;
      }
      const res = await getOrFetchCachedPoster(current);
      if (res) cachedNow++;
      else failed++;
    }
  }

  const workers = Array.from({ length: Math.min(Math.max(1, concurrency), unique.length) }, () => worker());
  await Promise.all(workers);

  return { checked: unique.length, cachedNow, alreadyCached, failed };
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".local") || h === "::1" || h === "0.0.0.0") {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validateSafePosterUrl(rawUrl: string): URL | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (isBlockedHostname(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

export interface CachedPoster {
  bytes: Buffer;
  contentType: string;
  cacheHit: boolean;
}

function findCachedFile(dir: string, hash: string): { filePath: string; contentType: string } | null {
  for (const [ct, ext] of Object.entries(EXT_BY_TYPE)) {
    const p = path.join(dir, `${hash}${ext}`);
    if (fs.existsSync(p)) {
      return { filePath: p, contentType: ct === "image/jpg" ? "image/jpeg" : ct };
    }
  }
  return null;
}

export async function getOrFetchCachedPoster(rawUrl: string): Promise<CachedPoster | null> {
  const parsed = validateSafePosterUrl(rawUrl);
  if (!parsed) return null;

  const dir = getPosterCacheDir();
  const hash = crypto.createHash("sha256").update(parsed.toString()).digest("hex");

  try {
    const existing = findCachedFile(dir, hash);
    if (existing) {
      const bytes = await fs.promises.readFile(existing.filePath);
      return { bytes, contentType: existing.contentType, cacheHit: true };
    }
  } catch {
    // Fall through to remote fetch.
  }

  try {
    const res = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,*/*" },
    });
    if (!res.ok) return null;
    const rawCt = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.has(rawCt)) return null;
    const lenHeader = Number(res.headers.get("content-length") || "0");
    if (lenHeader > MAX_BYTES) return null;

    const ab = await res.arrayBuffer();
    if (ab.byteLength === 0 || ab.byteLength > MAX_BYTES) return null;
    const bytes = Buffer.from(ab);
    const ext = EXT_BY_TYPE[rawCt] || ".jpg";

    try {
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(path.join(dir, `${hash}${ext}`), bytes);
    } catch {
      // Serve bytes even if disk cache is read-only.
    }

    return {
      bytes,
      contentType: rawCt === "image/jpg" ? "image/jpeg" : rawCt,
      cacheHit: false,
    };
  } catch {
    return null;
  }
}

export interface PosterCacheStats {
  files: number;
  totalBytes: number;
  libraryFiles: number;
  libraryBytes: number;
  otherFiles: number;
  otherBytes: number;
}

export function getPosterCacheStats(libraryUrls?: readonly string[]): PosterCacheStats {
  const dir = getPosterCacheDir();
  const libraryHashes = buildHashSet(libraryUrls);
  try {
    if (!fs.existsSync(dir)) {
      return { files: 0, totalBytes: 0, libraryFiles: 0, libraryBytes: 0, otherFiles: 0, otherBytes: 0 };
    }
    let files = 0;
    let totalBytes = 0;
    let libraryFiles = 0;
    let libraryBytes = 0;
    let otherFiles = 0;
    let otherBytes = 0;
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      files++;
      totalBytes += st.size;
      const hash = path.parse(entry).name;
      if (libraryHashes.has(hash)) {
        libraryFiles++;
        libraryBytes += st.size;
      } else {
        otherFiles++;
        otherBytes += st.size;
      }
    }
    return { files, totalBytes, libraryFiles, libraryBytes, otherFiles, otherBytes };
  } catch {
    return { files: 0, totalBytes: 0, libraryFiles: 0, libraryBytes: 0, otherFiles: 0, otherBytes: 0 };
  }
}

export function clearPosterCache(options?: {
  preserveUrls?: readonly string[];
}): { removed: number; freedBytes: number; preserved: number } {
  const dir = getPosterCacheDir();
  const preservedHashes = buildHashSet(options?.preserveUrls);
  let removed = 0;
  let freedBytes = 0;
  let preserved = 0;
  try {
    if (!fs.existsSync(dir)) return { removed: 0, freedBytes: 0, preserved: 0 };
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      const hash = path.parse(entry).name;
      if (preservedHashes.has(hash)) {
        preserved++;
        continue;
      }
      freedBytes += st.size;
      fs.unlinkSync(full);
      removed++;
    }
  } catch {
    // Best-effort cache cleanup.
  }
  return { removed, freedBytes, preserved };
}
