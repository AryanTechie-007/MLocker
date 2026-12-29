import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repo = "AryanTechie-007/MLocker";
const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf-8"));
const version = pkg.version;
const tagName = `v${version}`;
const isPrerelease = version.includes("-");
const releaseTitle = `Media Locker ${tagName} — Living Library Graph, Full Node View & Larger Posters`;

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
  "### Highlights in v6.2.0 (Living Library Graph, Full Node View & Larger Posters):",
  "- **Show Every Node Directly:** Defaulted the Library Graph to **All nodes** with **Tags** enabled and removed the hidden `120`/`300` API and Android `40`-title caps so your entire constellation renders directly on load.",
  "- **Larger Posters & Wide Open Space:** Scaled poster cards to **`92×130` px** (with `68×96` Node Inspector previews, bolder hub pills, and Android halo nodes), paired with wider `computeGraphWorldSize` spacing so every card breathes cleanly.",
  "- **Constantly Moving & Mouse-Responsive:** Added 60fps zero-re-render orbital drift, a cursor-tracking ambient nebula glow, magnetic cursor-wake ripples, elastic node dragging with coupled edge tethers, hover stabilization for easy clicking, and a **`Live` / `Paused`** toggle (`Space`). Android mirrors with `withFrameNanos` orbital drift.",
  "- **Full User Customization Preserved:** All 5 built-in palettes, saved custom themes, GIF/video backgrounds (up to 150 MB), 16 tint swatches + custom hex, sliders, Full Glassmorphism Mode, and Readable Text Color overrides remain completely intact across Windows, Linux, macOS, Web, and Android. Stays Desktop SQLite **v11** and Android Room **v2**.",
  "",
  "### Assets Included:",
  `- \`Media-Locker-Setup-${version}.exe\` — Windows 64-bit Installer (unsigned; local SQLite v11).`,
  `- \`Media-Locker-${version}.AppImage\` — Linux x64 portable AppImage.`,
  `- \`media-locker_${version}_amd64.deb\` — Debian/Ubuntu x64 package.`,
  `- \`Media-Locker-${version}-mac-arm64.dmg\` / \`.zip\` — macOS Apple Silicon (unsigned).`,
  `- \`Media-Locker-${version}-mac-x64.dmg\` / \`.zip\` — macOS Intel x64 (unsigned).`,
  `- \`Media-Locker-Android-${version}.apk\` — Android 8.0+ app (Standalone or Companion; Room v2).`,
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
  await uploadAsset(release, path.resolve("dist", `Media-Locker-${version}.AppImage`), `Media-Locker-${version}.AppImage`, "application/octet-stream");
  await uploadAsset(release, path.resolve("dist", `media-locker_${version}_amd64.deb`), `media-locker_${version}_amd64.deb`, "application/vnd.debian.binary-package");
  await uploadAsset(release, path.resolve("dist", "latest-linux.yml"), "latest-linux.yml", "text/yaml");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-${version}-mac-arm64.dmg`), `Media-Locker-${version}-mac-arm64.dmg`, "application/x-apple-diskimage");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-${version}-mac-arm64.zip`), `Media-Locker-${version}-mac-arm64.zip`, "application/zip");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-${version}-mac-arm64.zip.blockmap`), `Media-Locker-${version}-mac-arm64.zip.blockmap`, "application/octet-stream");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-${version}-mac-x64.dmg`), `Media-Locker-${version}-mac-x64.dmg`, "application/x-apple-diskimage");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-${version}-mac-x64.zip`), `Media-Locker-${version}-mac-x64.zip`, "application/zip");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-${version}-mac-x64.zip.blockmap`), `Media-Locker-${version}-mac-x64.zip.blockmap`, "application/octet-stream");
  await uploadAsset(release, path.resolve("dist", "latest-mac.yml"), "latest-mac.yml", "text/yaml");
  await uploadAsset(release, path.resolve("dist", `Media-Locker-Android-${version}.apk`), `Media-Locker-Android-${version}.apk`, "application/vnd.android.package-archive");
  await uploadAsset(release, path.resolve("dist", `media-locker-extension-${version}.zip`), `media-locker-extension-${version}.zip`, "application/zip");
  await uploadAsset(release, path.resolve("dist", `media-locker-extension-firefox-${version}.zip`), `media-locker-extension-firefox-${version}.zip`, "application/zip");
}

main().catch((err) => {
  console.error("Release failed:", err);
  process.exit(1);
});
