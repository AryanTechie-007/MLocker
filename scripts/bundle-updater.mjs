// Bundles electron-updater (and its dependencies) into one file the packaged
// app can require. The installer ships no node_modules for the Electron main
// process, so the updater has to travel as a single self-contained script.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outfile = path.join(root, "electron", "vendor", "electron-updater.js");

await build({
  stdin: {
    contents: 'module.exports = require("electron-updater");',
    resolveDir: root,
    sourcefile: "electron-updater-entry.cjs",
    loader: "js",
  },
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  external: ["electron"],
  outfile,
  legalComments: "eof",
  logLevel: "warning",
});

const size = fs.statSync(outfile).size;
console.log(`[bundle-updater] wrote ${path.relative(root, outfile)} (${(size / 1024).toFixed(0)} KB)`);
