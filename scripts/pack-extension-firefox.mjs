// Builds a Firefox MV3 compatible zip from extension/ into
// dist/media-locker-extension-firefox-<version>.zip without duplicating code.
import fs from "node:fs";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "extension");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const baseManifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const basePkgVersion = String(pkg.version).split("-")[0];
if (baseManifest.version !== basePkgVersion) {
  console.error(`extension/manifest.json version ${baseManifest.version} != package.json base version ${basePkgVersion}`);
  process.exit(1);
}

const firefoxManifest = {
  manifest_version: 3,
  name: baseManifest.name,
  short_name: baseManifest.short_name,
  version: baseManifest.version,
  description: baseManifest.description,
  browser_specific_settings: {
    gecko: {
      id: "mlocker-companion@medialocker.app",
      strict_min_version: "121.0",
    },
  },
  permissions: baseManifest.permissions,
  optional_host_permissions: baseManifest.optional_host_permissions,
  background: {
    scripts: ["background.js"],
    type: "module",
  },
  action: baseManifest.action,
  options_ui: baseManifest.options_ui,
  icons: baseManifest.icons,
};

const files = {};
(function walk(rel) {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) walk(child);
    else if (child === "manifest.json") files[child] = strToU8(JSON.stringify(firefoxManifest, null, 2));
    else files[child] = new Uint8Array(fs.readFileSync(path.join(dir, child)));
  }
})("");

const out = path.join(root, "dist", `media-locker-extension-firefox-${pkg.version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zipSync(files, { level: 9 }));
console.log(`Packed ${Object.keys(files).length} files -> ${path.relative(root, out)}`);
