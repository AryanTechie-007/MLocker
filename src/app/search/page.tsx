"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Search as SearchIcon,
  Film,
  Tv,
  Gamepad2,
  Sparkles,
  BookMarked,
  BookOpen,
  Plus,
  Check,
  AlertCircle,
  Loader2,
} from "lucide-react";
import AddMediaModal from "@/components/AddMediaModal";
import WatchProviderBadge from "@/components/WatchProviderBadge";
import { PageHeader } from "@/components/ui/PageHeader";
import { SearchInput } from "@/components/ui/SearchInput";
import { MediaGrid } from "@/components/ui/MediaGrid";
import { EmptyState } from "@/components/ui/EmptyState";
import { MediaCardSkeleton } from "@/components/Skeleton";
import { MediaSearchResult, MediaType, UserMediaItem } from "@/lib/api/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { getMediaTypeLabel, normalizeMediaType } from "@/lib/media-display";

function SearchPosterImage({ posterUrl, title }: { posterUrl: string | null | undefined; title: string }) {
  const proxied = posterUrl && /^https?:\/\//.test(posterUrl)
    ? `/api/posters?url=${encodeURIComponent(posterUrl)}`
    : posterUrl || null;
  const [fallbackState, setFallbackState] = useState<{ base: string | null; usedDirect: boolean; failed: boolean }>({
    base: posterUrl ?? null,
    usedDirect: false,
    failed: false,
  });

  if (fallbackState.base !== (posterUrl ?? null)) {
    setFallbackState({ base: posterUrl ?? null, usedDirect: false, failed: false });
  }

  const src = fallbackState.failed
    ? null
    : fallbackState.usedDirect
      ? posterUrl || null
      : proxied;

  if (!src) {
    return (
      <div className="media-card-fallback">
        <Film size={22} />
        <span style={{ fontSize: "0.78rem", fontWeight: 600 }}>{title}</span>
      </div>
    );
  }

  return (
    <Image
      key={src}
      src={src}
      alt={title}
      fill
      sizes="(max-width: 640px) 46vw, (max-width: 1024px) 28vw, 190px"
      className="media-card-poster-img"
      onError={() => {
        if (!fallbackState.usedDirect && posterUrl && /^https?:\/\//.test(posterUrl) && src.startsWith("/api/posters")) {
          setFallbackState({ base: posterUrl, usedDirect: true, failed: false });
        } else {
          setFallbackState({ base: posterUrl ?? null, usedDirect: true, failed: true });
        }
      }}
    />
  );
}

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [activeType, setActiveType] = useState<MediaType | "all">("all");
  const [results, setResults] = useState<MediaSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Selected item for adding
  const [selectedItem, setSelectedItem] = useState<MediaSearchResult | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Existing library lookup so we distinguish items already in the library
  const { data: libraryItemsData, refetch: refreshLibraryIndex } = useApi<UserMediaItem[]>(
    async (signal) => {
      const data = await apiFetch<{ items: UserMediaItem[] }>("/api/media", { signal });
      return data.items || [];
    },
    [],
    { initialData: [] }
  );
  const libraryItems = libraryItemsData || [];

  const { data: trendingData, loading: trendingLoading } = useApi<MediaSearchResult[]>(
    async (signal) => {
      const data = await apiFetch<{ movies: MediaSearchResult[] }>("/api/trending", { signal });
      return data.movies || [];
    },
    [],
    { initialData: [] }
  );
  const trendingMovies = trendingData || [];

  const categories: Array<{ type: MediaType | "all"; label: string; icon: typeof Film }> = [
    { type: "all", label: "All Titles", icon: Film },
    { type: "movie", label: "Movies", icon: Film },
    { type: "tv", label: "TV Shows", icon: Tv },
    { type: "anime", label: "Anime", icon: Sparkles },
    { type: "manga", label: "Manga", icon: BookMarked },
    { type: "game", label: "Games", icon: Gamepad2 },
    { type: "novel", label: "Novels & Books", icon: BookOpen },
  ];

  const handleSearch = useCallback(
    async (searchQuery = query, searchType = activeType) => {
      if (!searchQuery.trim()) {
        abortControllerRef.current?.abort();
        setResults([]);
        setHasSearched(false);
        setSearchError(null);
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setHasSearched(true);
      setSearchError(null);

      try {
        const data = await apiFetch<{ results: MediaSearchResult[] }>(
          `/api/search?q=${encodeURIComponent(searchQuery.trim())}&type=${searchType}`,
          { signal: controller.signal }
        );
        if (!controller.signal.aborted) {
          setResults(data.results || []);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        console.error("Search error:", err);
        setSearchError(getErrorMessage(err, "Search failed. Please try again."));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [query, activeType]
  );

  // Debounced auto-search on input
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query.trim().length >= 2) {
        handleSearch(query, activeType);
      } else if (query.trim().length === 0) {
        abortControllerRef.current?.abort();
        setResults([]);
        setHasSearched(false);
        setSearchError(null);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [query, activeType, handleSearch]);

  const findExistingMatch = (result: MediaSearchResult): UserMediaItem | undefined => {
    const normResultType = normalizeMediaType(result.mediaType);
    const normTitle = result.title.toLowerCase().trim();
    return libraryItems.find((lib) => {
      const libType = normalizeMediaType(lib.mediaType);
      if (libType !== normResultType) return false;
      if (result.externalId && lib.externalId && lib.externalId === result.externalId) {
        return true;
      }
      return lib.title.toLowerCase().trim() === normTitle;
    });
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="Search & Add"
        subtitle="Find movies, TV shows, anime, manga, games, and books or create a manual entry."
        actions={
          <button
            type="button"
            onClick={() => setIsManualModalOpen(true)}
            className="btn-secondary"
          >
            <Plus size={15} /> Add Custom Entry
          </button>
        }
      />

      {/* Search Bar & Category Filter Strip */}
      <div style={{ display: "flex", flexDirection: "column", gap: "14px", marginBottom: "24px" }}>
        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <div style={{ flex: 1 }}>
            <SearchInput
              value={query}
              onChange={setQuery}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              placeholder="Search titles (e.g. Dune, Spirited Away, Elden Ring)..."
              aria-label="Search media catalogs"
              style={{ height: "44px", fontSize: "0.95rem" }}
              rightSlot={
                <>
                  {loading && (
                    <Loader2
                      size={16}
                      className="spinner"
                      style={{ color: "var(--accent)" }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => handleSearch()}
                    className="btn-primary btn-sm"
                  >
                    Search
                  </button>
                </>
              }
            />
          </div>
        </div>

        <nav className="category-tabs" aria-label="Search categories" style={{ marginBottom: 0 }}>
          {categories.map((cat) => {
            const isSelected = activeType === cat.type;
            return (
              <button
                key={cat.type}
                type="button"
                onClick={() => {
                  const newType = cat.type;
                  setActiveType(newType);
                  if (query.trim().length >= 2) {
                    handleSearch(query, newType);
                  }
                }}
                className="category-tab"
                data-active={isSelected ? "true" : "false"}
                aria-pressed={isSelected}
              >
                {cat.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Results / Loading / Error / Empty States */}
      {loading && results.length === 0 ? (
        <MediaGrid>
          {Array.from({ length: 10 }).map((_, i) => (
            <MediaCardSkeleton key={i} />
          ))}
        </MediaGrid>
      ) : searchError ? (
        <EmptyState
          icon={<AlertCircle size={20} style={{ color: "var(--status-dropped)" }} />}
          title="Search failed"
          description={searchError}
          action={
            <button
              type="button"
              onClick={() => handleSearch()}
              className="btn-secondary"
            >
              Retry Search
            </button>
          }
        />
      ) : results.length > 0 ? (
        <div>
          <p
            style={{
              fontSize: "0.82rem",
              color: "var(--text-secondary)",
              marginBottom: "16px",
            }}
          >
            {results.length} {results.length === 1 ? "result" : "results"} for &ldquo;{query}&rdquo;
          </p>

          <MediaGrid>
            {results.map((item, idx) => {
              const existingMatch = findExistingMatch(item);
              const metaParts = [
                getMediaTypeLabel(item.mediaType),
                item.year ? String(item.year) : null,
                item.externalRating ? `★ ${item.externalRating.toFixed(1)}` : null,
              ].filter(Boolean);

              return (
                <article
                  key={`${item.externalSource}-${item.externalId}-${idx}`}
                  className="media-card"
                >
                  {/* Artwork */}
                  <div className="media-card-poster-link" style={{ cursor: "default" }}>
                    <SearchPosterImage posterUrl={item.posterUrl} title={item.title} />
                  </div>

                  {/* Metadata & Action */}
                  <div className="media-card-body">
                    <h3 className="media-card-title" title={item.title}>
                      {item.title}
                    </h3>
                    <div className="media-card-meta" title={metaParts.join(" · ")}>
                      {metaParts.join(" · ")}
                    </div>

                    {item.watchProviders && item.watchProviders.length > 0 && (
                      <div style={{ marginTop: "2px" }}>
                        <WatchProviderBadge
                          providers={item.watchProviders}
                          compact
                          title={item.title}
                          mediaType={item.mediaType}
                          showQuickSearch={false}
                        />
                      </div>
                    )}

                    <div className="media-card-actions" style={{ marginTop: "auto", paddingTop: "6px" }}>
                      {existingMatch ? (
                        <Link
                          href={`/media/${existingMatch.id}`}
                          className="card-action-btn"
                          data-active="true"
                          style={{
                            width: "100%",
                            height: "30px",
                            textDecoration: "none",
                            justifyContent: "center",
                          }}
                        >
                          <Check size={13} />
                          In Library
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="btn-secondary btn-sm"
                          style={{ width: "100%", justifyContent: "center" }}
                        >
                          <Plus size={13} />
                          Add to Library
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </MediaGrid>
        </div>
      ) : hasSearched ? (
        <EmptyState
          icon={<SearchIcon size={20} />}
          title={`No results for "${query}"`}
          description="Try another title, check spelling, or create a custom manual entry."
          action={
            <button
              type="button"
              onClick={() => setIsManualModalOpen(true)}
              className="btn-primary"
            >
              <Plus size={15} /> Add Custom Entry
            </button>
          }
        />
      ) : trendingLoading && trendingMovies.length === 0 ? (
        <MediaGrid>
          {Array.from({ length: 12 }).map((_, i) => (
            <MediaCardSkeleton key={i} />
          ))}
        </MediaGrid>
      ) : trendingMovies.length > 0 ? (
        <div>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "14px" }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "var(--text-primary)" }}>
              Trending Movies
            </h2>
            <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
              Top movies right now — or search above across all 6 categories
            </span>
          </div>

          <MediaGrid>
            {trendingMovies.map((item, idx) => {
              const existingMatch = findExistingMatch(item);
              const metaParts = [
                getMediaTypeLabel(item.mediaType),
                item.year ? String(item.year) : null,
                item.genres?.[0] || null,
              ].filter(Boolean);

              return (
                <article
                  key={`trending-${item.externalId}-${idx}`}
                  className="media-card"
                >
                  <div className="media-card-poster-link" style={{ cursor: "pointer" }} onClick={() => !existingMatch && setSelectedItem(item)}>
                    <SearchPosterImage posterUrl={item.posterUrl} title={item.title} />
                  </div>
                  <div className="media-card-body">
                    <h3 className="media-card-title" title={item.title}>{item.title}</h3>
                    <div className="media-card-meta" title={metaParts.join(" · ")}>{metaParts.join(" · ")}</div>
                    <div className="media-card-actions" style={{ marginTop: "auto", paddingTop: "6px" }}>
                      {existingMatch ? (
                        <Link
                          href={`/media/${existingMatch.id}`}
                          className="card-action-btn"
                          data-active="true"
                          style={{ width: "100%", height: "30px", textDecoration: "none", justifyContent: "center" }}
                        >
                          <Check size={13} />
                          In Library
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="btn-secondary btn-sm"
                          style={{ width: "100%", justifyContent: "center" }}
                        >
                          <Plus size={13} />
                          Add to Library
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </MediaGrid>
        </div>
      ) : (
        <EmptyState
          icon={<SearchIcon size={20} />}
          title="Search external catalogs"
          description="Type at least two characters above to search movies, television, anime, manga, PC games, and books."
        />
      )}

      {selectedItem && (
        <AddMediaModal
          key={`search-item-${selectedItem.externalId || selectedItem.title}`}
          isOpen={Boolean(selectedItem)}
          onClose={() => setSelectedItem(null)}
          mediaItem={selectedItem}
          onSuccess={() => refreshLibraryIndex()}
        />
      )}

      <AddMediaModal
        key={isManualModalOpen ? `manual-${activeType}` : "manual-closed"}
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        defaultType={activeType === "all" ? "game" : activeType}
        onSuccess={() => refreshLibraryIndex()}
      />
    </div>
  );
}
