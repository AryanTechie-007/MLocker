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
  `## Media Locker ${tagName} — Queue Posters, Glassmorphism, Caching & Ollama Gate`,
  "",
  "### Highlights in v3.7.2 (includes v3.6.2, v3.7.0, v3.7.1 & v3.7.2):",
  "- **v3.7.2 — Smart Priority Queue Posters:** Added cached, self-healing `2:3` poster thumbnails to **Smart Priority Queue** rows and the **What Should I Consume Now?** card on Backlog Intelligence (Desktop/Web) and Android `ExploreScreen`, with cleaner rank/title/reason layout and category-colored labels.",
  "- **v3.7.1 — Full Glassmorphism Mode & Readable Text Colors:** Added a **Full Glassmorphism Mode** toggle (auto-enabled on custom wallpaper upload) moving the sidebar, mobile bars, Spotlight Hero, detail hero, cards, inputs, selects, buttons, stats strip, Command Palette, bulk bar, and dialogs onto cohesive frosted smoked/pearl glass. Added **Readable Text Color** presets (**Theme Default**, **Crisp Light**, **Crisp Dark**, **Custom** hex picker with automatic glass polarity), live readability preview, and flash-free boot hydration.",
  "- **v3.7.0 — Search Posters, Immediate Boot Caching & Dual Clear Cache Options:** Fixed invisible posters on Search & Add results and Trending Movies (previously stuck at `opacity: 0`), added immediate boot caching for every library and trending poster (removed the 1.5s delay and Android 250-item cap), and added **Clear Non-Library Cache** alongside **Clear All Cache** in Settings → Diagnostics.",
  "- **v3.6.2 — MLocker Assistant Gated Behind Ollama:** Disabled MLocker Assistant across Desktop/Web (`Discover` + `/api/assistant`) and Android (`ExploreScreen`) unless a loopback-only local Ollama server is enabled and reachable. Added `GET /api/assistant` status probing and a **Test Connection** button in Settings.",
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
        name: `Media Locker ${tagName} — Queue Posters, Glassmorphism, Caching & Ollama Gate`,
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
        name: `Media Locker ${tagName} — Queue Posters, Glassmorphism, Caching & Ollama Gate`,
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
  await uploadAsset(release, path.resolve("dist", `media-locker-extension-firefox-${version}.zip`), `media-locker-extension-firefox-${version}.zip`, "application/zip");
}

main().catch((err) => {
  console.error("Release failed:", err);
  process.exit(1);
});
