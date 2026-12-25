import { describe, expect, it } from "vitest";
import {
  exportCollectionHtml,
  exportCollectionMarkdown,
  slugifyCollectionName,
} from "@/lib/domain/collection-export";

describe("collection export (Markdown & HTML)", () => {
  const sample = {
    name: "Top 10 Horror <script>alert(1)</script>",
    description: "Late night classics & modern scares",
    items: [
      { order: 0, title: "The Thing", mediaType: "movie", year: 1982, rating: 9.5, status: "completed" },
      { order: 1, title: "Silent Hill 2", mediaType: "game", year: 2001, rating: 10, status: "completed" },
    ],
  };

  it("slugifies collection names safely", () => {
    expect(slugifyCollectionName("Top 10 Horror!")).toBe("top-10-horror");
    expect(slugifyCollectionName("   ")).toBe("mlocker-collection");
  });

  it("exports ranked Markdown list", () => {
    const md = exportCollectionMarkdown(sample);
    expect(md).toContain("1. **The Thing** — Movie · 1982 · ★ 9.5/10 · completed");
    expect(md).toContain("2. **Silent Hill 2** — Game · 2001 · ★ 10/10 · completed");
  });

  it("escapes untrusted HTML inside exported standalone page", () => {
    const html = exportCollectionHtml(sample);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Silent Hill 2");
  });
});
