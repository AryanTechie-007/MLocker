"use client";

import { ExternalLink, Star } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { buildRatePlatformLinks } from "@/lib/domain/rate-platforms";
import type { TitleHistoryResponse } from "@/lib/api/types";

interface RateOnPlatformsProps {
  mediaId: string;
  title: string;
  mediaType: string;
  externalSource?: string | null;
  externalId?: string | null;
}

/**
 * One-click navigation chips to rate a title directly on IMDb, Letterboxd,
 * AniList, MyAnimeList, Trakt, TMDB, Goodreads, StoryGraph, Steam, etc.
 * Zero OAuth tokens, zero scraping — links directly to the title page when a
 * provider reference exists, or falls back to the platform's search page.
 */
export default function RateOnPlatforms({
  mediaId,
  title,
  mediaType,
  externalSource,
  externalId,
}: RateOnPlatformsProps) {
  const { data: history } = useApi<TitleHistoryResponse | null>(
    async (signal) => {
      try {
        return await apiFetch<TitleHistoryResponse>(`/api/media/${mediaId}/history`, { signal });
      } catch {
        return null;
      }
    },
    [mediaId],
    { initialData: null }
  );

  const refs = (history?.providerRefs ?? []).map((r) => ({
    provider: r.provider,
    externalId: r.externalId,
    url: r.url ?? null,
  }));

  const links = buildRatePlatformLinks(mediaType, title, refs, externalSource, externalId);
  if (links.length === 0) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <span
        style={{
          fontSize: "0.7rem",
          fontFamily: "var(--font-mono)",
          color: "var(--text-muted)",
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
        }}
      >
        <Star size={11} style={{ color: "var(--accent)" }} /> Rate on Platform
      </span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
        {links.map((link) => (
          <a
            key={link.platform}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary btn-sm"
            title={
              link.isDirect
                ? `Open "${title}" directly on ${link.label} to rate`
                : `Search "${title}" on ${link.label} to rate`
            }
            style={{
              fontSize: "0.74rem",
              padding: "4px 9px",
              gap: "5px",
              textDecoration: "none",
            }}
          >
            <span>{link.label}</span>
            <ExternalLink size={10} style={{ color: link.isDirect ? "var(--accent)" : "var(--text-muted)" }} />
          </a>
        ))}
      </div>
    </div>
  );
}
