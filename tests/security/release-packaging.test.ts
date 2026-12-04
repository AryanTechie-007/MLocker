import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Guards the electron-builder file list so a release can never ship the
 * developer's local database, its backups, or the Next.js build cache
 * (which can hold values from the developer's .env file).
 */
describe("Release packaging: no local data or secrets in the installer", () => {
  const pkg = JSON.parse(
    readFileSync(path.resolve(__dirname, "../../package.json"), "utf8")
  ) as { build: { files: string[] } };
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

  it("excludes the Next.js build cache and dev-server output", () => {
    expect(files).toContain("!.next/cache/**/*");
    expect(files).toContain("!.next/dev/**/*");
  });

  it("never packages .env files", () => {
    expect(files.some((f) => f.includes(".env") && !f.startsWith("!"))).toBe(false);
  });
});
