// Zips extension/ into dist/media-locker-extension-<version>.zip for the
// GitHub release (users load it unpacked in a Chromium browser).
import fs from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "extension");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const basePkgVersion = String(pkg.version).split("-")[0];
if (manifest.version !== basePkgVersion) {
  console.error(`extension/manifest.json version ${manifest.version} != package.json base version ${basePkgVersion}`);
  process.exit(1);
}

const files = {};
(function walk(rel) {
  for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) walk(child);
    else files[child] = new Uint8Array(fs.readFileSync(path.join(dir, child)));
  }
})("");

const out = path.join(root, "dist", `media-locker-extension-${pkg.version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, zipSync(files, { level: 9 }));
console.log(`Packed ${Object.keys(files).length} files -> ${path.relative(root, out)}`);
