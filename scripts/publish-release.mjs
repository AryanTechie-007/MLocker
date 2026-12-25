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
  `## Media Locker ${tagName} — Bookmark M Redesign, Android Auto-Updater, Firefox, Quick-Log & Ranked Lists`,
  "",
  "### Highlights in v2.0.0:",
  "- **Theme-Reactive Bookmark M Identity:** New Bookmark M logo across Web/Desktop, Electron icons, Extension, Android Compose & launcher icons, Share PNG cards, and GitHub Pages — dynamically adapts to all 5 palettes.",
  "- **Android Self-Updater & Parity:** Checks GitHub Releases automatically & on-demand, downloads the APK, and opens the system installer via `FileProvider`. In-app reader remains mobile-only while Desktop launches external sites.",
  "- **Movie/Show Extension Tracking Fix + Firefox MV3:** Keeps logging continuously while the registered tab stays active & focused (no mouse/keyboard input required!). Added Firefox 121+ MV3 extension build.",
  "- **Collections & Lists Polish:** Drag-and-drop manual ordering (`POST /api/collections/[id]/reorder`), shareable Collection PNG cards (`1080×1080` / `1080×1920`), and Markdown/HTML exports.",
  "- **Progress History Log (SQLite v10), Recap Cards & Timeline Redesign:** Automatic date-stamped `ProgressLog`, Monthly/Yearly recap PNGs on `/stats`, and poster-card Universal Timeline with KPI strip & filters.",
  "- **Backup Safety Net & QoL:** Scheduled rolling local `.zip` backups in Settings (Desktop), Duplicate Merge dry-run previews, `Ctrl+Shift+M` Quick-Log mini-window, batch tagging in Library, `.zip`/`.json` Taste compare, Books without chapters, and 10 balanced Taste Archetypes (including **The Competitor** for sports).",
  "- **Spotlight Hero:** Netflix-style animated 5-second progress bar that wraps smoothly from the last card back to the first.",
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
        name: `Media Locker ${tagName} — Bookmark M, Android Auto-Updater, Firefox & Ranked Lists`,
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
        name: `Media Locker ${tagName} — Bookmark M, Android Auto-Updater, Firefox & Ranked Lists`,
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
