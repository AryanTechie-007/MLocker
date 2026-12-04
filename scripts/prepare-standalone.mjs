/**
 * Runs after `next build` and before electron-builder.
 *
 * `output: "standalone"` emits .next/standalone with the server and the traced
 * node_modules, but (by design) without the static assets, and it copies the
 * project's .env files into it. This script:
 *   1. copies public/ and .next/static/ into the standalone folder,
 *   2. deletes any .env* file there so local secrets never reach an installer,
 *   3. checks that the pieces the desktop app needs are present.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const standalone = path.join(root, ".next", "standalone");

function fail(message) {
  console.error(`[prepare-standalone] ${message}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  fail('No .next/standalone build found. Run `npm run build` with output: "standalone" first.');
}

// 1. Static assets
fs.cpSync(path.join(root, "public"), path.join(standalone, "public"), { recursive: true });
fs.cpSync(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"), {
  recursive: true,
});

// 2. Never ship env files (Next copies them into the standalone folder)
for (const name of fs.readdirSync(standalone)) {
  if (name.startsWith(".env")) {
    fs.rmSync(path.join(standalone, name), { force: true });
    console.log(`[prepare-standalone] removed ${name}`);
  }
}

// 3. Sanity checks
const required = [
  "server.js",
  ".next/required-server-files.json",
  ".next/static",
  "node_modules/next/dist/server/next.js",
  "node_modules/.prisma/client/schema.prisma",
];
for (const rel of required) {
  if (!fs.existsSync(path.join(standalone, rel))) fail(`missing ${rel}`);
}
if (!fs.readdirSync(path.join(standalone, "node_modules/.prisma/client")).some((f) => f.endsWith(".node"))) {
  fail("missing Prisma query engine in node_modules/.prisma/client");
}

let files = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(path.join(dir, entry.name));
    else files++;
  }
};
walk(standalone);
console.log(`[prepare-standalone] ready: ${files} files in .next/standalone`);
