import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repo = "AryanTechie-007/MLocker";
const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf-8"));
const version = pkg.version;
const tagName = `v${version}`;

function getToken() {
  const ghTok = spawnSync("gh", ["auth", "token"], { encoding: "utf-8" });
  if (ghTok.status === 0 && ghTok.stdout.trim()) return ghTok.stdout.trim();
  const p = spawnSync("git", ["credential", "fill"], {
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf-8",
  });
  const m = p.stdout.match(/password=(.+)/);
  if (!m) {
    console.error("Failed to retrieve GitHub credentials");
    process.exit(1);
  }
  return m[1].trim();
}

const token = getToken();
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "MLocker-Release-Bot",
};

const releaseNotes = [
  `## Media Locker ${tagName} — Offline Poster Cache, Faster Multi-Source Search & Diagnostics`,
  "",
  "### New in v1.8.0:",
  "- **Offline Poster Disk Cache (Desktop/Web & Android):** Remote covers are cached safely to disk via SSRF-protected `GET /api/posters` (`userData/posters/`) and a **150 MB Coil disk cache** on Android so artwork keeps loading offline.",
  "- **More Poster Alternatives & Much Faster Search:** Added key-free **AniList GraphQL** and **Jikan (MAL)** providers for Anime & Manga on both Desktop/Web and Android, added **iTunes TV Shows** (`600×900` portrait), fixed `media=movie&entity=movie` on Apple movie search, added 3.5s per-provider timeouts + 5-min TTL search cache, adopted missing posters across duplicate provider hits, and enabled automatic cover hunting for items stored with `posterUrl: null`.",
  "- **5–8× Faster Cover Enrichment:** `POST /api/media/enrich` now enriches *any* poster-less item in parallel batches (`BATCH = 10`).",
  "- **Diagnostics & Repo Hygiene:** Added privacy-safe `GET /api/diagnostics` + `Settings → Diagnostics → Copy Diagnostic Info`, `LICENSE` (MIT), `CHANGELOG.md`, `CONTRIBUTING.md`, GitHub issue templates, `package.json` metadata (`author`/`description`), and smoke-test blueprint `tests/e2e/smoke.spec.ts`.",
  "",
  "### Assets Included:",
  `- \`Media-Locker-Setup-${version}.exe\` — Windows 64-bit Installer (unsigned; local SQLite v9).`,
  `- \`Media-Locker-Android-${version}.apk\` — Android 8.0+ companion APK (debug-signed).`,
  `- \`media-locker-extension-${version}.zip\` — Chromium MV3 browser extension.`,
].join("\n");

async function uploadAsset(release, filePath, assetName, contentType) {
  if (!fs.existsSync(filePath)) {
    console.warn(`Skipping missing asset: ${filePath}`);
    return;
  }
  const existing = release.assets?.find((a) => a.name === assetName);
  if (existing) {
    console.log(`Replacing existing asset ${assetName}...`);
    await fetch(`https://api.github.com/repos/${repo}/releases/assets/${existing.id}`, {
      method: "DELETE",
      headers,
    });
  }
  const stats = fs.statSync(filePath);
  console.log(`Uploading ${assetName} (${(stats.size / 1024 / 1024).toFixed(2)} MB)...`);
  const uploadRes = await fetch(
    `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": contentType,
        "Content-Length": stats.size.toString(),
      },
      body: fs.createReadStream(filePath),
      duplex: "half",
    }
  );
  if (!uploadRes.ok) {
    throw new Error(`Failed uploading ${assetName}: ${await uploadRes.text()}`);
  }
  const json = await uploadRes.json();
  console.log(`Uploaded: ${json.browser_download_url}`);
}

async function main() {
  let release;
  const checkRes = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tagName}`, {
    headers,
  });
  if (checkRes.ok) {
    release = await checkRes.json();
    console.log(`Updating existing release ${tagName}...`);
    const patchRes = await fetch(`https://api.github.com/repos/${repo}/releases/${release.id}`, {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `Media Locker ${tagName} — Offline Poster Cache & Faster Multi-Source Search`,
        body: releaseNotes,
      }),
    });
    if (!patchRes.ok) throw new Error(await patchRes.text());
    release = await patchRes.json();
  } else {
    console.log(`Creating release ${tagName}...`);
    const createRes = await fetch(`https://api.github.com/repos/${repo}/releases`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        tag_name: tagName,
        target_commitish: "main",
        name: `Media Locker ${tagName} — Offline Poster Cache & Faster Multi-Source Search`,
        body: releaseNotes,
        draft: false,
        prerelease: false,
      }),
    });
    if (!createRes.ok) throw new Error(await createRes.text());
    release = await createRes.json();
    console.log(`Created release: ${release.html_url}`);
  }

  await uploadAsset(release, path.resolve("dist", `Media-Locker-Setup-${version}.exe`), `Media-Locker-Setup-${version}.exe`, "application/octet-stream");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-Setup-${version}.exe.blockmap`), `Media-Locker-Setup-${version}.exe.blockmap`, "application/octet-stream");
  await uploadAsset(release, path.resolve("dist", "latest.yml"), "latest.yml", "text/yaml");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-Android-${version}.apk`), `Media-Locker-Android-${version}.apk`, "application/vnd.android.package-archive");
  await uploadAsset(release, path.resolve("dist", `media-locker-extension-${version}.zip`), `media-locker-extension-${version}.zip`, "application/zip");
}

main().catch((err) => {
  console.error("Release failed:", err);
  process.exit(1);
});
