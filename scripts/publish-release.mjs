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
  `## Media Locker ${tagName} — Mobile Reader Suite & Local Ecosystem`,
  "",
  "### Android Companion (1+2+3+4 Tracking Combo + Widget):",
  "- **Hardened In-App WebView Reader:** Read saved manga/novel links inside MLocker with lifecycle auto-pause, configurable touch/scroll idle timeout (`60s`/`90s`/`120s`), host-only domain check, popup/redirect blocking, `+1 Ch`, and opt-in last-chapter link update.",
  "- **Tracked Chrome Custom Tabs Fallback:** Launch in your default browser with logins/ad-blockers intact and control a foreground stopwatch notification (`Pause` / `+1` / `Save & Stop`) wired to `TAB_HIDDEN`/`TAB_SHOWN`.",
  "- **Opt-In App Usage Tracking (`UsageStatsManager`):** Optionally track foreground time in approved native apps (Manga Plus, WEBTOON, VIZ, Mihon, Kotatsu, Kindle, etc.) while screen is on — never reads screen content or history.",
  "- **Share-to-MLocker & Home Widget:** Share chapter links from any mobile browser directly into MLocker, plus a local-only Android home screen widget.",
  "- **Reliability Fixes:** Startup crash-recovery sweep for orphaned sessions and proper background pause for fallback timers.",
  "",
  "### Desktop & Web Local Ecosystem (Schema v8, 100% Local-First):",
  "- **Intelligent Discovery & Cross-Medium Bridges:** 11 discovery modes, mood/time query parser, and cross-medium bridge suggestions.",
  "- **MLocker Wrapped & Taste Profile:** Local Monthly/Quarterly/Yearly recaps with Story/Square PNG/SVG card downloads, Media Personality archetype, Genre DNA, and offline `.mltaste.json` friend compatibility.",
  "- **Backlog Intelligence, Franchises, Timeline & Calendar:** Estimated backlog hours & pace forecast, decisive next-pick, universe ordering & canon tracking, chronological diary, planned sessions, and RFC 5545 `.ics` export.",
  "- **Personal Journal, Sub-Ratings & Rewatch History:** Criteria-based ratings per category, spoiler-tagged notes/quotes, rating deltas, and optional format tags.",
  "- **Smart Collections, Command Palette (`Ctrl+K`) & Universal Imports:** Typo-tolerant quick search across pages/notes, dynamic filters, optional achievements toggle, optional local-only Ollama loopback assistant, compact desktop mini-window, and imports for AniList, Trakt, Simkl, Steam, StoryGraph, Hardcover, Backloggd, Netflix CSV, Kindle clippings, and generic CSV/JSON.",
  "",
  "### Assets Included:",
  `- \`Media-Locker-Setup-${version}.exe\` — Windows 64-bit Installer (local SQLite auto-migrates to v8).`,
  `- \`Media-Locker-Android-${version}.apk\` — Android 8.0+ companion APK.`,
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
        name: `Media Locker ${tagName} — Mobile Reader Suite & Local Ecosystem`,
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
        name: `Media Locker ${tagName} — Mobile Reader Suite & Local Ecosystem`,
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
