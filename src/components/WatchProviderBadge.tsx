"use client";

import React, { useState, useEffect } from "react";
import Image from "next/image";
import { Tv, ExternalLink, Gamepad2, Sparkles, ChevronDown } from "lucide-react";
import { WatchProvider, MediaType } from "@/lib/api/types";
import { getDirectStreamingUrl } from "@/lib/api/streaming-links";

interface Props {
  providers?: WatchProvider[];
  compact?: boolean;
  title?: string;
  mediaType?: MediaType;
  showQuickSearch?: boolean;
}

export function getProviderTheme(name: string) {
  const lower = (name || "").toLowerCase();

  const base = {
    color: "var(--text-secondary)",
    bg: "var(--bg-elevated)",
    border: "var(--divider)",
    action: "Watch on",
    isGame: false,
    isAnime: false,
  };

  // Gaming Storefronts
  if (lower.includes("steam")) {
    return { ...base, label: "Steam", action: "Play on", isGame: true };
  }
  if (lower.includes("epic")) {
    return { ...base, label: "Epic Games", action: "Get on", isGame: true };
  }
  if (lower.includes("gog")) {
    return { ...base, label: "GOG", action: "Get on", isGame: true };
  }
  if (lower.includes("xbox")) {
    return { ...base, label: "Xbox", action: "Get on", isGame: true };
  }
  if (lower.includes("playstation") || lower.includes("psn")) {
    return { ...base, label: "PlayStation", action: "Get on", isGame: true };
  }

  // Anime & Asian Media
  if (lower.includes("crunchyroll")) {
    return { ...base, label: "Crunchyroll", action: "Watch on", isAnime: true };
  }
  if (lower.includes("hidive")) {
    return { ...base, label: "HIDIVE", action: "Watch on", isAnime: true };
  }
  if (lower.includes("viki")) {
    return { ...base, label: "Viki", action: "Watch on" };
  }

  // Mainstream Streaming Platforms
  if (lower.includes("netflix")) return { ...base, label: "Netflix" };
  if (lower.includes("prime") || lower.includes("amazon")) return { ...base, label: "Prime Video" };
  if (lower.includes("disney") || lower.includes("hotstar")) {
    return { ...base, label: lower.includes("hotstar") ? "Hotstar" : "Disney+" };
  }
  if (lower.includes("hbo") || lower.includes("max")) {
    return { ...base, label: lower.includes("max") ? "Max" : "HBO" };
  }
  if (lower.includes("apple") || lower.includes("itunes")) return { ...base, label: "Apple TV" };
  if (lower.includes("hulu")) return { ...base, label: "Hulu" };
  if (lower.includes("paramount")) return { ...base, label: "Paramount+" };
  if (lower.includes("peacock")) return { ...base, label: "Peacock" };
  if (lower.includes("youtube")) return { ...base, label: "YouTube" };
  if (lower.includes("google play") || lower.includes("google tv")) {
    return { ...base, label: "Google TV", action: "Get on" };
  }
  if (lower.includes("tubi")) return { ...base, label: "Tubi", action: "Watch free on" };
  if (lower.includes("pluto")) return { ...base, label: "Pluto TV", action: "Watch free on" };
  if (lower.includes("jiocinema")) return { ...base, label: "JioCinema" };
  if (lower.includes("sony") || lower.includes("liv")) return { ...base, label: "Sony LIV" };
  if (lower.includes("zee5")) return { ...base, label: "ZEE5" };
  if (lower.includes("discovery")) return { ...base, label: "Discovery+" };
  if (lower.includes("starz")) return { ...base, label: "Starz" };
  if (lower.includes("mubi")) return { ...base, label: "MUBI" };
  if (lower.includes("criterion")) return { ...base, label: "Criterion" };
  if (lower.includes("iplayer") || lower.includes("bbc")) return { ...base, label: "BBC iPlayer" };

  return { ...base, label: name };
}

export interface QuickSearchOption {
  name: string;
  label: string;
  color: string;
  bg: string;
  border: string;
  url: string;
}

const OPTION_STYLE = {
  color: "var(--text-main)",
  bg: "var(--bg-elevated)",
  border: "var(--divider)",
};

export function getQuickSearchProviders(
  title: string,
  mediaType?: MediaType
): QuickSearchOption[] {
  const cleanTitle = encodeURIComponent(title.trim());

  if (mediaType === "game") {
    return [
      { ...OPTION_STYLE, name: "Steam", label: "Steam", url: `https://store.steampowered.com/search/?term=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Epic Games", label: "Epic Games", url: `https://store.epicgames.com/en-US/browse?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "GOG", label: "GOG", url: `https://www.gog.com/en/games?query=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Xbox", label: "Xbox Store", url: `https://www.xbox.com/en-US/games/browse?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "PlayStation", label: "PlayStation Store", url: `https://store.playstation.com/en-us/search/${cleanTitle}` },
    ];
  }

  if (mediaType === "anime") {
    return [
      { ...OPTION_STYLE, name: "Crunchyroll", label: "Crunchyroll", url: `https://www.crunchyroll.com/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Netflix", label: "Netflix", url: `https://www.netflix.com/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "HIDIVE", label: "HIDIVE", url: `https://www.hidive.com/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Hulu", label: "Hulu", url: `https://www.hulu.com/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Prime Video", label: "Prime Video", url: `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${cleanTitle}` },
    ];
  }

  if (mediaType === "manga") {
    return [
      { ...OPTION_STYLE, name: "MangaDex", label: "MangaDex", url: `https://mangadex.org/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "BookWalker", label: "BookWalker", url: `https://global.bookwalker.jp/search/?word=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Crunchyroll", label: "Crunchyroll", url: `https://www.crunchyroll.com/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Viz", label: "VIZ Media", url: `https://www.viz.com/search?search=${cleanTitle}` },
    ];
  }

  if (mediaType === "novel" || (mediaType as string) === "book") {
    return [
      { ...OPTION_STYLE, name: "Open Library", label: "Open Library", url: `https://openlibrary.org/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Goodreads", label: "Goodreads", url: `https://www.goodreads.com/search?q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Google Books", label: "Google Books", url: `https://www.google.com/search?tbm=bks&q=${cleanTitle}` },
      { ...OPTION_STYLE, name: "Amazon", label: "Kindle / Books", url: `https://www.amazon.com/s?k=${cleanTitle}&i=stripbooks` },
    ];
  }

  return [
    { ...OPTION_STYLE, name: "Crunchyroll", label: "Crunchyroll", url: `https://www.crunchyroll.com/search?q=${cleanTitle}` },
    { ...OPTION_STYLE, name: "Netflix", label: "Netflix", url: `https://www.netflix.com/search?q=${cleanTitle}` },
    { ...OPTION_STYLE, name: "Prime Video", label: "Prime Video", url: `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${cleanTitle}` },
    { ...OPTION_STYLE, name: "Disney+", label: "Disney+", url: `https://www.disneyplus.com/search?q=${cleanTitle}` },
    { ...OPTION_STYLE, name: "Max", label: "Max", url: `https://play.max.com/search?q=${cleanTitle}` },
    { ...OPTION_STYLE, name: "Apple TV", label: "Apple TV", url: `https://tv.apple.com/search?term=${cleanTitle}` },
    { ...OPTION_STYLE, name: "Hulu", label: "Hulu", url: `https://www.hulu.com/search?q=${cleanTitle}` },
    { ...OPTION_STYLE, name: "YouTube", label: "YouTube", url: `https://www.youtube.com/results?search_query=${cleanTitle}+full+movie` },
  ];
}

export default function WatchProviderBadge({
  providers,
  compact = false,
  title,
  mediaType,
  showQuickSearch = true,
}: Props) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDropdownOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dropdownOpen]);

  const seen = new Set<string>();
  const uniqueProviders: WatchProvider[] = [];

  if (providers && providers.length > 0) {
    for (const p of providers) {
      const theme = getProviderTheme(p.name);
      if (!seen.has(theme.label)) {
        seen.add(theme.label);
        uniqueProviders.push(p);
      }
    }
  }

  const displayProviders = uniqueProviders.slice(0, 3);
  const quickSearchOptions = title ? getQuickSearchProviders(title, mediaType) : [];

  if (displayProviders.length === 0 && (!showQuickSearch || !title)) {
    return null;
  }

  return (
    <div
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        flexWrap: "wrap",
        marginTop: "2px",
      }}
    >
      {displayProviders.map((wp, index) => {
        const theme = getProviderTheme(wp.name);
        let directUrl = wp.url;
        if (!directUrl || directUrl.includes("themoviedb.org")) {
          directUrl = getDirectStreamingUrl(wp.name, title || wp.name);
        }

        const badgeContent = (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              padding: compact ? "2px 6px" : "3px 8px",
              borderRadius: "5px",
              fontSize: compact ? "0.68rem" : "0.74rem",
              fontWeight: 500,
              color: theme.color,
              background: theme.bg,
              border: `1px solid ${theme.border}`,
              lineHeight: 1.2,
            }}
          >
            {wp.logoUrl ? (
              <Image
                src={wp.logoUrl}
                alt={theme.label}
                width={12}
                height={12}
                style={{ borderRadius: "2px", objectFit: "cover" }}
              />
            ) : theme.isGame ? (
              <Gamepad2 size={11} />
            ) : theme.isAnime ? (
              <Sparkles size={11} />
            ) : (
              <Tv size={11} />
            )}
            <span>{compact ? theme.label : `${theme.action || "Watch on"} ${theme.label}`}</span>
            {directUrl && <ExternalLink size={9} opacity={0.7} />}
          </span>
        );

        if (directUrl) {
          return (
            <a
              key={index}
              href={directUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title={`Open ${wp.name} on ${theme.label}`}
              style={{ textDecoration: "none", display: "inline-block" }}
            >
              {badgeContent}
            </a>
          );
        }

        return <span key={index}>{badgeContent}</span>;
      })}

      {showQuickSearch && title && (
        <div style={{ position: "relative", display: "inline-block" }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setDropdownOpen((prev) => !prev);
            }}
            aria-expanded={dropdownOpen}
            title="Search title on external storefronts"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "3px",
              padding: compact ? "2px 6px" : "3px 7px",
              borderRadius: "5px",
              fontSize: compact ? "0.66rem" : "0.72rem",
              fontWeight: 500,
              color: "var(--text-secondary)",
              background: "var(--bg-subtle)",
              border: "1px solid var(--border-subtle)",
              cursor: "pointer",
              lineHeight: 1.2,
            }}
          >
            <span>Find on</span>
            <ChevronDown size={10} />
          </button>

          {dropdownOpen && (
            <>
              <div
                style={{ position: "fixed", inset: 0, zIndex: 998 }}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  setDropdownOpen(false);
                }}
              />
              <div
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 6px)",
                  left: 0,
                  zIndex: 999,
                  minWidth: "172px",
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--divider)",
                  borderRadius: "8px",
                  boxShadow: "var(--shadow-popover)",
                  padding: "6px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  style={{
                    fontSize: "0.68rem",
                    fontWeight: 600,
                    color: "var(--text-muted)",
                    padding: "4px 8px",
                    borderBottom: "1px solid var(--border-subtle)",
                    textTransform: "uppercase",
                    letterSpacing: "0.05em",
                  }}
                >
                  Direct Searches
                </div>
                {quickSearchOptions.map((opt) => (
                  <a
                    key={opt.name}
                    href={opt.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setDropdownOpen(false)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "6px 8px",
                      borderRadius: "5px",
                      textDecoration: "none",
                      color: "var(--text-main)",
                      fontSize: "0.76rem",
                      fontWeight: 500,
                    }}
                  >
                    <span>{opt.label}</span>
                    <ExternalLink size={10} opacity={0.65} />
                  </a>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
