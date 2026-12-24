import { prisma } from "@/lib/prisma";
import type { FilterableMediaItem } from "@/lib/domain/smart-collections";
import { parseEcosystemPreferences, type EcosystemPreferences } from "@/lib/domain/ecosystem-prefs";

export function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
}

export async function loadUserMediaForDomain(userId: string): Promise<FilterableMediaItem[]> {
  const rows = await prisma.userMedia.findMany({
    where: { userId },
    select: {
      id: true,
      mediaType: true,
      title: true,
      posterUrl: true,
      year: true,
      genres: true,
      overview: true,
      status: true,
      rating: true,
      review: true,
      isFavorite: true,
      totalEpisodes: true,
      watchedEpisodes: true,
      totalChapters: true,
      readChapters: true,
      hoursPlayed: true,
      tags: true,
      formatTag: true,
      startDate: true,
      endDate: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  return rows.map((r) => ({
    ...r,
    genres: parseJsonStringArray(r.genres),
    tags: parseJsonStringArray(r.tags),
  }));
}

export async function getUserEcosystemPreferences(userId: string): Promise<EcosystemPreferences> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { ecosystemPreferences: true },
  });
  return parseEcosystemPreferences(user?.ecosystemPreferences);
}
