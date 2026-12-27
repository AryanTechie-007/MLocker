import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repo = "AryanTechie-007/MLocker";
const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf-8"));
const version = pkg.version;
const tagName = `v${version}`;
const isPrerelease = version.includes("-");
const releaseTitle = `Media Locker ${tagName} — Media Intelligence (Title–Unit–Event History)`;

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
  `## ${releaseTitle}`,
  ...(isPrerelease
    ? [
        "",
        "> **Pre-release (`prerelease: true`):** Published for sequential milestone testing. Production **v3.10.0** Desktop & Android auto-updaters ignore this build until **v4.0.0** (M6.10).",
      ]
    : []),
  "",
  "### Highlights in v4.0.0 (Media Intelligence — M6.1 through M6.10):",
  "- **Title–Unit–Event Architecture (SQLite v11 & Android Room v2):** Added `MediaProviderRef`, `MediaUnit`, and `MediaEvent` tables (keeping existing `ActivityEvent` pulse auditing and cached `UserMedia` counters intact, plus `repeatCount` and `lastActivityAt`). Ships with real exported Room v1/v2 schema JSONs, explicit `MIGRATION_1_2` (no destructive fallback), and full `v1 → v10 → v11` upgrade regression tests.",
  "- **Unit-Level Tracking, Rewatches & Multi-Provider APIs:** Full tenant-isolated API suite (`/history`, `/units`, `/events`, `/rewatch`, `/providers`) and Android `MediaRepository` parity for seasons/episodes, chapters/volumes, game milestones, movie viewings, per-unit ratings, repeat cycles, and idempotent migration of legacy `ProgressLog`, `RatingHistory`, and primary provider IDs.",
  "- **Portable Backups & Compatibility:** `.zip` exports now include optional `history.json` while keeping all v3.x exports and `SyncProtocol v1` LAN/folder peers 100% compatible.",
  "- **Redesigned Detail History & 6-Section Navigation:** Added `MediaHistoryPanel` (Desktop/Web) and `MediaHistorySection` (Android), `×N` repeat badges on cards, and consolidated navigation (**Dashboard**, **Library**, **What Next?**, **Collections**, **Activity**, **Insights**) — while keeping **every custom theme, palette, GIF/video background (150 MB), tint swatch, slider, glassmorphism mode, and readable text override intact**.",
  "",
  "### Assets Included:",
  `- \`Media-Locker-Setup-${version}.exe\` — Windows 64-bit Installer (unsigned; local SQLite v10).`,
  `- \`Media-Locker-Android-${version}.apk\` — Android 8.0+ companion APK.`,
  `- \`media-locker-extension-${version}.zip\` — Chromium MV3 browser extension.`,
  `- \`media-locker-extension-firefox-${version}.zip\` — Firefox 121+ MV3 browser extension.`,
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
        name: releaseTitle,
        body: releaseNotes,
        prerelease: isPrerelease,
      }),
    });
    if (!patchRes.ok) throw new Error(await patchRes.text());
    release = await patchRes.json();
  } else {
    console.log(`Creating release ${tagName} (prerelease=${isPrerelease})...`);
    const createRes = await fetch(`https://api.github.com/repos/${repo}/releases`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        tag_name: tagName,
        target_commitish: "main",
        name: releaseTitle,
        body: releaseNotes,
        draft: false,
        prerelease: isPrerelease,
      }),
    });
    if (!createRes.ok) throw new Error(await createRes.text());
    release = await createRes.json();
    console.log(`Created release: ${release.html_url}`);
  }

  const channelYml = isPrerelease && fs.existsSync(path.resolve("dist", "alpha.yml"))
    ? "alpha.yml"
    : "latest.yml";
  await uploadAsset(release, path.resolve("dist", `Media-Locker-Setup-${version}.exe`), `Media-Locker-Setup-${version}.exe`, "application/octet-stream");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-Setup-${version}.exe.blockmap`), `Media-Locker-Setup-${version}.exe.blockmap`, "application/octet-stream");
  await uploadAsset(release, path.resolve("dist", channelYml), channelYml, "text/yaml");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-Android-${version}.apk`), `Media-Locker-Android-${version}.apk`, "application/vnd.android.package-archive");
  await uploadAsset(release, path.resolve("dist", `media-locker-extension-${version}.zip`), `media-locker-extension-${version}.zip`, "application/zip");
  await uploadAsset(release, path.resolve("dist", `media-locker-extension-firefox-${version}.zip`), `media-locker-extension-firefox-${version}.zip`, "application/zip");
}

main().catch((err) => {
  console.error("Release failed:", err);
  process.exit(1);
});
