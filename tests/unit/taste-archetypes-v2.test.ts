import { describe, expect, it } from "vitest";
import { buildTasteProfile, type TasteSourceItem } from "@/lib/domain/taste-profile";

const make = (id: string, genres: string[], mediaType = "anime"): TasteSourceItem => ({
  id,
  mediaType,
  title: `Title ${id}`,
  genres,
  rating: 9,
  status: "completed",
  isFavorite: true,
});

describe("taste profile v2.0 archetypes", () => {
  it("categorizes sports-focused libraries as The Competitor instead of The Odyssey Seeker", () => {
    const profile = buildTasteProfile([
      make("1", ["Sports", "Drama"]),
      make("2", ["Sports", "Basketball"]),
      make("3", ["Sports", "Soccer"]),
    ]);
    expect(profile.archetype.name).toBe("The Competitor");
  });

  it("distinguishes Sci-Fi, Fantasy, and Historical/Documentary libraries", () => {
    expect(
      buildTasteProfile([make("1", ["Science Fiction", "Cyberpunk"]), make("2", ["Sci-Fi"])]).archetype.name
    ).toBe("The Futurist");
    expect(
      buildTasteProfile([make("1", ["Fantasy", "Magic"]), make("2", ["High Fantasy"])]).archetype.name
    ).toBe("The Realm Walker");
    expect(
      buildTasteProfile([make("1", ["Documentary", "History"], "movie"), make("2", ["Biography"], "novel")]).archetype.name
    ).toBe("The Chronicler");
  });
});
