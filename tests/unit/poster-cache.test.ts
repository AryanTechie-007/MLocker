import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, afterEach } from "vitest";
import {
  clearPosterCache,
  getPosterCacheHash,
  getPosterCacheStats,
  validateSafePosterUrl,
} from "@/lib/poster-cache";

describe("poster-cache SSRF protection", () => {
  it("allows public http(s) poster URLs", () => {
    expect(validateSafePosterUrl("https://media.kitsu.app/anime/poster.jpg")?.hostname).toBe("media.kitsu.app");
    expect(validateSafePosterUrl("https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1.jpg")?.hostname).toBe("s4.anilist.co");
    expect(validateSafePosterUrl("https://is1-ssl.mzstatic.com/image/thumb/a.jpg")).not.toBeNull();
  });

  it("blocks non-http schemes and private/loopback hosts", () => {
    expect(validateSafePosterUrl("file:///etc/passwd")).toBeNull();
    expect(validateSafePosterUrl("javascript:alert(1)")).toBeNull();
    expect(validateSafePosterUrl("http://127.0.0.1:3000/api/media")).toBeNull();
    expect(validateSafePosterUrl("http://localhost/secret")).toBeNull();
    expect(validateSafePosterUrl("http://192.168.1.10/router.png")).toBeNull();
    expect(validateSafePosterUrl("http://10.0.0.1/internal.png")).toBeNull();
    expect(validateSafePosterUrl("http://169.254.169.254/latest/meta-data/")).toBeNull();
    expect(validateSafePosterUrl("http://[::1]/test.png")).toBeNull();
  });
});

describe("poster-cache stats & selective clearing", () => {
  const originalUserData = process.env.MLOCKER_USER_DATA;
  const tempDirs: string[] = [];

  function makeTempCache() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-poster-test-"));
    tempDirs.push(dir);
    process.env.MLOCKER_USER_DATA = dir;
    const postersDir = path.join(dir, "posters");
    fs.mkdirSync(postersDir, { recursive: true });
    return postersDir;
  }

  afterEach(() => {
    process.env.MLOCKER_USER_DATA = originalUserData;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("separates library and non-library cache stats accurately", () => {
    const postersDir = makeTempCache();
    const libUrl = "https://media.kitsu.app/anime/lib.jpg";
    const otherUrl = "https://is1-ssl.mzstatic.com/image/thumb/trending.jpg";
    const libHash = getPosterCacheHash(libUrl)!;
    const otherHash = getPosterCacheHash(otherUrl)!;

    fs.writeFileSync(path.join(postersDir, `${libHash}.jpg`), Buffer.alloc(100));
    fs.writeFileSync(path.join(postersDir, `${otherHash}.jpg`), Buffer.alloc(250));

    const stats = getPosterCacheStats([libUrl]);
    expect(stats).toEqual({
      files: 2,
      totalBytes: 350,
      libraryFiles: 1,
      libraryBytes: 100,
      otherFiles: 1,
      otherBytes: 250,
    });
  });

  it("clears only non-library posters when preserveUrls is passed", () => {
    const postersDir = makeTempCache();
    const libUrl = "https://media.kitsu.app/anime/lib.jpg";
    const otherUrl = "https://is1-ssl.mzstatic.com/image/thumb/search.jpg";
    const libHash = getPosterCacheHash(libUrl)!;
    const otherHash = getPosterCacheHash(otherUrl)!;

    fs.writeFileSync(path.join(postersDir, `${libHash}.jpg`), Buffer.alloc(120));
    fs.writeFileSync(path.join(postersDir, `${otherHash}.png`), Buffer.alloc(200));

    const partial = clearPosterCache({ preserveUrls: [libUrl] });
    expect(partial).toEqual({ removed: 1, freedBytes: 200, preserved: 1 });
    expect(fs.existsSync(path.join(postersDir, `${libHash}.jpg`))).toBe(true);
    expect(fs.existsSync(path.join(postersDir, `${otherHash}.png`))).toBe(false);

    const all = clearPosterCache();
    expect(all).toEqual({ removed: 1, freedBytes: 120, preserved: 0 });
    expect(fs.existsSync(path.join(postersDir, `${libHash}.jpg`))).toBe(false);
  });
});
