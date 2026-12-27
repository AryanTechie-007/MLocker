"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  LayoutGrid,
  List,
  Filter,
  Heart,
  Plus,
  Edit2,
  AlertCircle,
  CheckSquare,
} from "lucide-react";
import BulkActionBar from "@/components/BulkActionBar";
import MediaCard from "@/components/MediaCard";
import StatusBadge from "@/components/StatusBadge";
import EditMediaModal from "@/components/EditMediaModal";
import AddMediaModal from "@/components/AddMediaModal";
import {
  LibraryImportButton,
  LibraryImportDialog,
  useLibraryImport,
} from "@/components/LibraryImport";
import { MediaCardSkeleton, TableRowSkeleton } from "@/components/Skeleton";
import { PageHeader } from "@/components/ui/PageHeader";
import { CategoryTabs, CategoryTabItem } from "@/components/ui/CategoryTabs";
import { FilterBar } from "@/components/ui/FilterBar";
import { SearchInput } from "@/components/ui/SearchInput";
import { MediaGrid } from "@/components/ui/MediaGrid";
import { EmptyState } from "@/components/ui/EmptyState";
import { useToast } from "@/components/Toast";
import { UserMediaItem } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import {
  getMediaProgress,
  getMediaTypeLabel,
  getQuickIncrementSpec,
} from "@/lib/media-display";
import { matchesNlSearch, parseNlQuery } from "@/lib/domain/nl-search";

function parseJsonStringList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

const LIBRARY_PAGE_SIZE = 48;

function LibraryContent() {
  const { showToast } = useToast();
  const searchParams = useSearchParams();
  const rawType = searchParams.get("type") || "all";
  const initialType = rawType === "book" ? "novel" : rawType;
  const initialStatus = searchParams.get("status") || "all";

  // Filters & Controls
  const [activeType, setActiveType] = useState<string>(initialType);
  const [activeStatus, setActiveStatus] = useState<string>(initialStatus);
  const [filterFavorites, setFilterFavorites] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [disabledNlChips, setDisabledNlChips] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState("updatedAt");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [visibleCount, setVisibleCount] = useState(LIBRARY_PAGE_SIZE);

  // Bulk selection
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modals
  const [selectedEditItem, setSelectedEditItem] = useState<UserMediaItem | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const {
    data: itemsData,
    loading,
    error,
    errorMessage,
    refetch: fetchItems,
  } = useApi<UserMediaItem[]>(
    async (signal) => {
      const data = await apiFetch<{ items: UserMediaItem[] }>("/api/media", { signal });
      return data.items || [];
    },
    [],
    {
      initialData: [],
      onError: (err) => {
        console.error("Fetch library items error:", err);
      },
    }
  );

  const items = itemsData || [];

  const parsedNl = parseNlQuery(searchQuery);
  const disabledChipSet = new Set(disabledNlChips);

  // Filter & Sort Logic (preserves book -> novel normalization + NL search chips)
  const filteredItems = items.filter((item) => {
    const itemType = (item.mediaType as string) === "book" ? "novel" : item.mediaType;
    const currentActiveType = activeType === "book" ? "novel" : activeType;
    if (currentActiveType !== "all" && itemType !== currentActiveType) return false;
    if (activeStatus !== "all" && item.status !== activeStatus) return false;
    if (filterFavorites && !item.isFavorite) return false;
    if (searchQuery.trim()) {
      if (parsedNl.isStructured) {
        const searchable = {
          id: item.id,
          title: item.title,
          mediaType: itemType,
          status: item.status,
          rating: item.rating ?? null,
          isFavorite: Boolean(item.isFavorite),
          genres: parseJsonStringList(item.genres),
          tags: parseJsonStringList(item.tags),
          hoursPlayed: item.hoursPlayed ?? 0,
          repeatCount: item.repeatCount ?? 0,
          totalEpisodes: item.totalEpisodes ?? null,
          totalChapters: item.totalChapters ?? null,
        };
        if (!matchesNlSearch(searchable, parsedNl, disabledChipSet)) return false;
      } else {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.title?.toLowerCase().includes(q);
        const matchGenre = item.genres?.toLowerCase().includes(q);
        if (!matchTitle && !matchGenre) return false;
      }
    }
    return true;
  });

  const sortedItems = [...filteredItems].sort((a, b) => {
    if (sortBy === "rating") {
      return (b.rating || 0) - (a.rating || 0);
    }
    if (sortBy === "year") {
      return (b.year || 0) - (a.year || 0);
    }
    if (sortBy === "title") {
      return a.title.localeCompare(b.title);
    }
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });

  const categoryDefs = [
    { type: "all", label: "All" },
    { type: "movie", label: "Movies" },
    { type: "tv", label: "TV Shows" },
    { type: "anime", label: "Anime" },
    { type: "manga", label: "Manga" },
    { type: "game", label: "Games" },
    { type: "novel", label: "Books" },
  ];

  const categoryTabs: CategoryTabItem[] = categoryDefs.map((tab) => ({
    type: tab.type,
    label: tab.label,
    count: items.filter((i) => {
      const iType = (i.mediaType as string) === "book" ? "novel" : i.mediaType;
      return tab.type === "all" || iType === tab.type;
    }).length,
  }));

  const hasActiveFilters =
    activeType !== "all" ||
    activeStatus !== "all" ||
    filterFavorites ||
    searchQuery.trim().length > 0;

  const displayedItems = sortedItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, sortedItems.length - displayedItems.length);

  const resetFilters = () => {
    setActiveType("all");
    setActiveStatus("all");
    setFilterFavorites(false);
    setSearchQuery("");
    setVisibleCount(LIBRARY_PAGE_SIZE);
  };

  // After an import, clear filters so every newly added title is visible, then reload.
  const importState = useLibraryImport({
    onImported: () => {
      resetFilters();
      fetchItems();
    },
  });

  // Only act on selected titles that are still in the library and visible.
  const visibleSelected = sortedItems
    .filter((i) => selectedIds.has(i.id))
    .map((i) => i.id);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  const handleQuickIncrement = async (item: UserMediaItem) => {
    const spec = getQuickIncrementSpec(item);
    if (!spec) return;
    try {
      await apiFetch(`/api/media/${item.id}`, {
        method: "PATCH",
        body: spec.patch,
      });
      showToast(spec.message, "success");
      fetchItems();
    } catch (err) {
      console.error("Quick progress update error:", err);
      showToast(getErrorMessage(err, "Failed to update progress"), "error");
    }
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="My Library"
        subtitle={`${sortedItems.length} ${sortedItems.length === 1 ? "title" : "titles"}${
          items.length !== sortedItems.length ? ` of ${items.length}` : ""
        }`}
        actions={
          <>
            <LibraryImportButton state={importState} />
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="btn-primary"
            >
              <Plus size={16} />
              Add Media
            </button>
          </>
        }
      />

      {/* Category Navigation */}
      <CategoryTabs
        tabs={categoryTabs}
        activeType={activeType}
        onChange={(nextType) => {
          setActiveType(nextType);
          setVisibleCount(LIBRARY_PAGE_SIZE);
        }}
        ariaLabel="Library media categories"
      />

      {/* Simplified Two-Tier Toolbar */}
      <FilterBar
        primary={
          <>
            <div style={{ flex: "1 1 240px", minWidth: "200px", maxWidth: "380px" }}>
              <SearchInput
                value={searchQuery}
                onChange={(nextQ) => {
                  setSearchQuery(nextQ);
                  setDisabledNlChips([]);
                  setVisibleCount(LIBRARY_PAGE_SIZE);
                }}
                placeholder='Search or try: "unwatched sci-fi movies under 2h rated 8+"'
                aria-label="Filter library"
                style={{ height: "38px" }}
              />
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginLeft: "auto" }}>
              <select
                value={activeStatus}
                onChange={(e) => {
                  setActiveStatus(e.target.value);
                  setVisibleCount(LIBRARY_PAGE_SIZE);
                }}
                className="select-control"
                aria-label="Filter by status"
                style={{ width: "auto", minWidth: "150px", height: "38px", padding: "6px 12px" }}
              >
                <option value="all">All Statuses</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="plan_to_consume">Planned</option>
                <option value="on_hold">On Hold</option>
                <option value="dropped">Dropped</option>
              </select>

              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setVisibleCount(LIBRARY_PAGE_SIZE);
                }}
                className="select-control"
                aria-label="Sort media"
                style={{ width: "auto", minWidth: "160px", height: "38px", padding: "6px 12px" }}
              >
                <option value="updatedAt">Recently Updated</option>
                <option value="rating">Highest Rated</option>
                <option value="year">Release Year</option>
                <option value="title">Title (A–Z)</option>
              </select>

              <div className="view-toggle" role="group" aria-label="Library view mode">
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className="view-toggle-btn"
                  data-active={viewMode === "grid" ? "true" : "false"}
                  title="Poster Grid"
                  aria-label="Poster Grid"
                  aria-pressed={viewMode === "grid"}
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className="view-toggle-btn"
                  data-active={viewMode === "list" ? "true" : "false"}
                  title="Compact Table"
                  aria-label="Compact Table"
                  aria-pressed={viewMode === "list"}
                >
                  <List size={15} />
                </button>
              </div>
            </div>
          </>
        }
        secondary={
          <>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => {
                  setFilterFavorites(!filterFavorites);
                  setVisibleCount(LIBRARY_PAGE_SIZE);
                }}
                className="card-action-btn"
                data-active={filterFavorites ? "true" : "false"}
                aria-pressed={filterFavorites}
                style={{ height: "30px", padding: "0 10px", fontSize: "0.78rem" }}
              >
                <Heart size={12} fill={filterFavorites ? "currentColor" : "none"} />
                Favorites Only
              </button>

              <button
                type="button"
                onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
                className="card-action-btn"
                data-active={selectMode ? "true" : "false"}
                aria-pressed={selectMode}
                disabled={items.length === 0}
                style={{ height: "30px", padding: "0 10px", fontSize: "0.78rem" }}
              >
                <CheckSquare size={12} />
                {selectMode ? "Selecting" : "Select"}
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="btn-ghost"
                  style={{ padding: "5px 10px", fontSize: "0.78rem", color: "var(--text-muted)" }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </>
        }
      />

      {parsedNl.isStructured && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "6px",
            marginBottom: "14px",
          }}
        >
          <span style={{ fontSize: "0.7rem", fontFamily: "var(--font-mono)", color: "var(--text-muted)", marginRight: "4px" }}>
            PARSED FILTERS
          </span>
          {parsedNl.chips.map((chip) => {
            const active = !disabledChipSet.has(chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                className={active ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
                style={{ fontSize: "0.74rem", opacity: active ? 1 : 0.55 }}
                onClick={() => {
                  setDisabledNlChips((prev) =>
                    prev.includes(chip.id) ? prev.filter((id) => id !== chip.id) : [...prev, chip.id]
                  );
                  setVisibleCount(LIBRARY_PAGE_SIZE);
                }}
              >
                {chip.label} {active ? "×" : "+"}
              </button>
            );
          })}
          {parsedNl.residualText && (
            <span className="badge badge-plan" style={{ fontSize: "0.72rem" }}>
              text: &quot;{parsedNl.residualText}&quot;
            </span>
          )}
        </div>
      )}

      {/* Library Content */}
      {loading ? (
        viewMode === "grid" ? (
          <MediaGrid>
            {Array.from({ length: 10 }).map((_, i) => (
              <MediaCardSkeleton key={i} />
            ))}
          </MediaGrid>
        ) : (
          <div className="surface-card" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <tbody>
                {Array.from({ length: 6 }).map((_, i) => (
                  <TableRowSkeleton key={i} />
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : error ? (
        <EmptyState
          icon={<AlertCircle size={20} style={{ color: "var(--status-dropped)" }} />}
          title="Could not load library"
          description={errorMessage || "Unable to retrieve your media items."}
          action={
            <button type="button" onClick={() => fetchItems()} className="btn-secondary">
              Try Again
            </button>
          }
        />
      ) : sortedItems.length === 0 ? (
        <EmptyState
          icon={<Filter size={20} />}
          title={hasActiveFilters ? "No titles match these filters" : "Your library is empty"}
          description={
            hasActiveFilters
              ? "Try adjusting your search or status filter, or add a new entry."
              : "Add your first movie, series, anime, manga, game, or book to begin tracking, or import a backup or a Letterboxd, Goodreads or MyAnimeList export."
          }
          action={
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", justifyContent: "center" }}>
              {hasActiveFilters ? (
                <button type="button" onClick={resetFilters} className="btn-secondary">
                  Reset Filters
                </button>
              ) : (
                <LibraryImportButton state={importState} label="Import a file" />
              )}
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="btn-primary"
              >
                <Plus size={16} /> Add Media
              </button>
            </div>
          }
        />
      ) : viewMode === "grid" ? (
        <MediaGrid>
          {displayedItems.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              onEdit={(it) => setSelectedEditItem(it)}
              onQuickIncrement={
                item.status === "in_progress" ? handleQuickIncrement : undefined
              }
              selection={
                selectMode
                  ? { selected: selectedIds.has(item.id), onToggle: toggleSelected }
                  : undefined
              }
            />
          ))}
        </MediaGrid>
      ) : (
        /* Compact Table View */
        <div className="surface-card" style={{ overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              textAlign: "left",
              fontSize: "0.875rem",
            }}
          >
            <thead>
              <tr
                style={{
                  borderBottom: "1px solid var(--divider)",
                  color: "var(--text-muted)",
                  fontSize: "0.75rem",
                  fontFamily: "var(--font-mono)",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                {selectMode && (
                  <th style={{ padding: "12px 0 12px 16px", width: 28 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all shown titles"
                      checked={sortedItems.length > 0 && visibleSelected.length === sortedItems.length}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? new Set(sortedItems.map((i) => i.id)) : new Set())
                      }
                      style={{ accentColor: "var(--accent)" }}
                    />
                  </th>
                )}
                <th style={{ padding: "12px 16px", fontWeight: 500 }}>Title</th>
                <th style={{ padding: "12px 14px", fontWeight: 500 }}>Type</th>
                <th style={{ padding: "12px 14px", fontWeight: 500 }}>Status</th>
                <th style={{ padding: "12px 14px", fontWeight: 500 }}>Rating</th>
                <th style={{ padding: "12px 14px", fontWeight: 500 }}>Progress</th>
                <th style={{ padding: "12px 16px", fontWeight: 500, textAlign: "right" }}>
                  Edit
                </th>
              </tr>
            </thead>
            <tbody>
              {displayedItems.map((item) => {
                const progress = getMediaProgress(item);
                return (
                  <tr
                    key={item.id}
                    style={{
                      borderBottom: "1px solid var(--border-subtle)",
                      background: selectMode && selectedIds.has(item.id) ? "var(--bg-subtle)" : undefined,
                    }}
                  >
                    {selectMode && (
                      <td style={{ padding: "12px 0 12px 16px" }}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.title}`}
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggleSelected(item.id)}
                          style={{ accentColor: "var(--accent)" }}
                        />
                      </td>
                    )}
                    <td style={{ padding: "12px 16px", fontWeight: 600 }}>
                      <Link
                        href={`/media/${item.id}`}
                        style={{ color: "var(--text-main)", textDecoration: "none" }}
                      >
                        {item.title}
                      </Link>
                      {item.year && (
                        <span
                          style={{
                            marginLeft: "8px",
                            fontSize: "0.78rem",
                            fontWeight: 400,
                            color: "var(--text-muted)",
                            fontFamily: "var(--font-mono)",
                          }}
                        >
                          {item.year}
                        </span>
                      )}
                    </td>
                    <td
                      style={{
                        padding: "12px 14px",
                        color: "var(--text-secondary)",
                        fontSize: "0.8125rem",
                      }}
                    >
                      {getMediaTypeLabel(item.mediaType)}
                    </td>
                    <td style={{ padding: "12px 14px" }}>
                      <StatusBadge status={item.status} />
                    </td>
                    <td
                      style={{
                        padding: "12px 14px",
                        color: item.rating ? "var(--accent)" : "var(--text-muted)",
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.8125rem",
                        fontWeight: 600,
                      }}
                    >
                      {item.rating ? `★ ${item.rating}` : "—"}
                    </td>
                    <td
                      style={{
                        padding: "12px 14px",
                        color: "var(--text-secondary)",
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.8125rem",
                      }}
                    >
                      {progress.text || "—"}
                    </td>
                    <td style={{ padding: "12px 16px", textAlign: "right" }}>
                      <button
                        type="button"
                        onClick={() => setSelectedEditItem(item)}
                        className="btn-icon"
                        style={{ width: "30px", height: "30px" }}
                        aria-label={`Edit ${item.title}`}
                        title="Quick update"
                      >
                        <Edit2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && sortedItems.length > LIBRARY_PAGE_SIZE && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "12px",
            flexWrap: "wrap",
            padding: "8px 0 4px",
          }}
        >
          <span style={{ fontSize: "0.82rem", color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>
            Showing {displayedItems.length} of {sortedItems.length}
          </span>
          {remainingCount > 0 && (
            <>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => setVisibleCount((prev) => prev + LIBRARY_PAGE_SIZE)}
              >
                Show {Math.min(LIBRARY_PAGE_SIZE, remainingCount)} more
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setVisibleCount(sortedItems.length)}
              >
                Show all ({sortedItems.length})
              </button>
            </>
          )}
        </div>
      )}

      {selectMode && (
        <BulkActionBar
          selectedIds={visibleSelected}
          visibleCount={sortedItems.length}
          onSelectAll={() => setSelectedIds(new Set(sortedItems.map((i) => i.id)))}
          onClear={() => setSelectedIds(new Set())}
          onDone={exitSelectMode}
          onChanged={(action) => {
            if (action === "delete") setSelectedIds(new Set());
            fetchItems();
          }}
        />
      )}

      <LibraryImportDialog state={importState} />

      {/* Edit & Add Modals with explicit keys to guarantee zero stale-state retention */}
      <EditMediaModal
        key={selectedEditItem ? `edit-${selectedEditItem.id}` : "edit-closed"}
        item={selectedEditItem}
        isOpen={Boolean(selectedEditItem)}
        onClose={() => setSelectedEditItem(null)}
        onUpdated={() => fetchItems()}
        onDeleted={() => fetchItems()}
      />

      <AddMediaModal
        key={isAddModalOpen ? `add-open-${activeType}` : "add-closed"}
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        defaultType={activeType === "all" ? "game" : activeType}
        onSuccess={() => fetchItems()}
      />
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            textAlign: "center",
            padding: "80px 20px",
            color: "var(--text-secondary)",
          }}
        >
          Loading library...
        </div>
      }
    >
      <LibraryContent />
    </Suspense>
  );
}
