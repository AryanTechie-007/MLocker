import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { buildSingleFileZip } = require("../../electron/auto-backup.js");

describe("electron auto-backup zip writer", () => {
  it("builds a standards-compliant deflated zip readable by fflate", () => {
    const payload = Buffer.from("MLocker SQLite snapshot test payload ".repeat(50), "utf8");
    const zipBuf: Buffer = buildSingleFileZip("mlocker.db", payload);
    const extracted = unzipSync(new Uint8Array(zipBuf));
    expect(Object.keys(extracted)).toEqual(["mlocker.db"]);
    expect(strFromU8(extracted["mlocker.db"])).toBe(payload.toString("utf8"));
  });
});
