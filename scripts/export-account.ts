/**
 * Offline account export: writes the same .zip as Settings → Your data → Export,
 * reading straight from a MLocker SQLite file. Use it when you can no longer
 * sign in to an account (e.g. a forgotten password) but still have the database.
 *
 * It never modifies your database: the file (plus any -wal/-shm companions) is
 * copied to a temp folder first and only the copy is opened.
 *
 * Usage:
 *   npx vite-node scripts/export-account.ts --db "%APPDATA%\media-locker\dev.db" --list
 *   npx vite-node scripts/export-account.ts --db <path> --email you@example.com --out backup.zip
 * (Newer installs name the file mlocker.db instead of dev.db.)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { buildExportFiles } from "../src/lib/db/data-transfer";
import { buildArchive } from "../src/lib/data-archive";
import packageJson from "../package.json";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  const dbPath = arg("db");
  const email = arg("email")?.trim().toLowerCase();
  const list = process.argv.includes("--list");
  if (!dbPath || (!list && !email)) {
    fail("Usage: --db <path to .db> (--list | --email <address> [--out <file.zip>])");
  }
  if (!fs.existsSync(dbPath)) fail(`Database not found: ${dbPath}`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mlocker-export-"));
  const copy = path.join(tmpDir, "copy.db");
  for (const suffix of ["", "-wal", "-shm"]) {
    if (fs.existsSync(dbPath + suffix)) fs.copyFileSync(dbPath + suffix, copy + suffix);
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: `file:${copy.replace(/\\/g, "/")}` } },
  });

  try {
    if (list) {
      const users = await prisma.user.findMany({
        orderBy: { createdAt: "asc" },
        select: {
          email: true,
          name: true,
          createdAt: true,
          _count: { select: { mediaItems: true, collections: true } },
        },
      });
      for (const u of users) {
        console.log(
          `${u.email}  (${u.name ?? "no name"}, created ${u.createdAt.toISOString().slice(0, 10)}): ` +
            `${u._count.mediaItems} items, ${u._count.collections} collections`
        );
      }
      return;
    }

    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) fail(`No account with email ${email} in ${dbPath}. Run with --list to see accounts.`);

    const { files, manifest } = await buildExportFiles(prisma, user.id, packageJson.version ?? null);
    const out =
      arg("out") ?? `mlocker-export-${email!.replace(/[^a-z0-9]+/g, "_")}-${manifest.exportedAt.slice(0, 10)}.zip`;
    fs.writeFileSync(out, buildArchive(files));
    console.log(`Wrote ${path.resolve(out)}`);
    console.log(JSON.stringify(manifest.counts));
  } finally {
    await prisma.$disconnect();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
