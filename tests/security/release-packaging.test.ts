import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guards the electron-builder configuration so a release can never ship the
 * developer's local database, its backups, .env files, or the full
 * node_modules tree (which made installs take minutes).
 */
describe("Release packaging: no local data or secrets in the installer", () => {
  const root = path.resolve(__dirname, "../..");
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
    build: { files: string[]; afterPack?: string; extraResources?: unknown };
  };
  const files = pkg.build.files;

  it("does not include the whole prisma folder (dev.db and backups live there)", () => {
    expect(files).not.toContain("prisma/**/*");
    expect(files.some((f) => /\.db\b/.test(f) && !f.startsWith("!"))).toBe(false);
    expect(files.some((f) => f.includes("backups") && !f.startsWith("!"))).toBe(false);
  });

  it("still ships the schema and migrations the embedded migrator reads", () => {
    expect(files).toContain("prisma/schema.prisma");
    expect(files).toContain("prisma/migrations/**/*");
  });

  it("never packages .env files", () => {
    expect(files.some((f) => f.includes(".env") && !f.startsWith("!"))).toBe(false);
    const afterPack = readFileSync(path.join(root, "scripts/after-pack.cjs"), "utf8");
    expect(afterPack).toMatch(/startsWith\("\.env"\)/);
    const prepare = readFileSync(path.join(root, "scripts/prepare-standalone.mjs"), "utf8");
    expect(prepare).toMatch(/startsWith\("\.env"\)/);
  });

  it("ships the traced standalone server instead of node_modules and the raw .next folder", () => {
    expect(files).toContain("!node_modules/**/*");
    expect(files.some((f) => f.startsWith(".next") && !f.startsWith("!"))).toBe(false);
    expect(pkg.build.afterPack).toBe("./scripts/after-pack.cjs");
    expect(pkg.build.extraResources).toBeUndefined();
    expect(pkg.scripts["electron:dist"]).toContain("electron:prepare");
    expect(pkg.scripts["electron:prepare"]).toContain("prepare-standalone.mjs");
    const config = readFileSync(path.join(root, "next.config.ts"), "utf8");
    expect(config).toMatch(/output:\s*"standalone"/);
  });

  it("skips the Next.js build cache when copying the standalone server", () => {
    const afterPack = readFileSync(path.join(root, "scripts/after-pack.cjs"), "utf8");
    expect(afterPack).toContain(".next/cache");
    expect(afterPack).toContain(".next/dev");
  });
});
