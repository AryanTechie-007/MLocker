/**
 * electron-builder afterPack hook: copies Next's standalone server into
 * <resources>/standalone verbatim.
 *
 * extraResources can't be used for this because electron-builder strips
 * node_modules folders from it, and the standalone server needs its traced
 * node_modules (next, react, @prisma/client and the Prisma query engine).
 * .env files are skipped so local secrets never reach an installer.
 */
const fs = require("node:fs");
const path = require("node:path");

module.exports = async function afterPack(context) {
  const source = path.join(context.packager.projectDir, ".next", "standalone");
  if (!fs.existsSync(path.join(source, "server.js"))) {
    throw new Error("Missing .next/standalone. Run `npm run electron:prepare` first.");
  }

  const resourcesDir =
    context.electronPlatformName === "darwin"
      ? path.join(
          context.appOutDir,
          `${context.packager.appInfo.productFilename}.app`,
          "Contents",
          "Resources"
        )
      : path.join(context.appOutDir, "resources");
  const target = path.join(resourcesDir, "standalone");

  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, {
    recursive: true,
    filter: (src) => {
      const name = path.basename(src);
      if (name.startsWith(".env")) return false;
      const rel = path.relative(source, src).split(path.sep).join("/");
      return !(rel.startsWith(".next/cache") || rel.startsWith(".next/dev"));
    },
  });

  const engine = path.join(target, "node_modules", ".prisma", "client");
  if (!fs.existsSync(engine) || !fs.readdirSync(engine).some((f) => f.endsWith(".node"))) {
    throw new Error("Prisma query engine missing from the packaged standalone server.");
  }
  const updater = path.join(resourcesDir, "app", "electron", "vendor", "electron-updater.js");
  if (!fs.existsSync(updater)) {
    throw new Error("Bundled electron-updater missing. Run `npm run electron:prepare` first.");
  }
  // The embedded migration runner reads these at startup.
  const migrationsSource = path.join(context.packager.projectDir, "prisma", "migrations");
  const migrationsTarget = path.join(resourcesDir, "app", "prisma", "migrations");
  for (const dir of fs.readdirSync(migrationsSource, { withFileTypes: true })) {
    if (dir.isDirectory() && !fs.existsSync(path.join(migrationsTarget, dir.name, "migration.sql"))) {
      throw new Error(`Migration ${dir.name} missing from the packaged app.`);
    }
  }
  console.log(`  • copied standalone server  to=${target}`);
};
