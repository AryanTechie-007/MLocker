import { describe, it, expect } from "vitest";
import { validateSafePosterUrl } from "@/lib/poster-cache";

describe("poster-cache SSRF protection", () => {
  it("allows public http(s) poster URLs", () => {
    expect(validateSafePosterUrl("https://media.kitsu.app/anime/poster.jpg")?.hostname).toBe("media.kitsu.app");
    expect(validateSafePosterUrl("https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1.jpg")?.hostname).toBe("s4.anilist.co");
    expect(validateSafePosterUrl("https://is1-ssl.mzstatic.com/image/thumb/a.jpg")).not.toBeNull();
  });

  it("blocks non-http schemes and private/loopback hosts", () => {
    expect(validateSafePosterUrl("file:///etc/passwd")).toBeNull();
    expect(validateSafePosterUrl("javascript:alert(1)")).toBeNull();
    expect(validateSafePosterUrl("http://127.0.0.1:3000/api/media")).toBeNull();
    expect(validateSafePosterUrl("http://localhost/secret")).toBeNull();
    expect(validateSafePosterUrl("http://192.168.1.10/router.png")).toBeNull();
    expect(validateSafePosterUrl("http://10.0.0.1/internal.png")).toBeNull();
    expect(validateSafePosterUrl("http://169.254.169.254/latest/meta-data/")).toBeNull();
    expect(validateSafePosterUrl("http://[::1]/test.png")).toBeNull();
  });
});
