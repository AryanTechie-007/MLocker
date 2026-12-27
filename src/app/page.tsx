"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Play, AlertCircle, Search } from "lucide-react";
import MediaCard from "@/components/MediaCard";
import SpotlightHero from "@/components/SpotlightHero";
import OnboardingWizard from "@/components/OnboardingWizard";
import UpNextSection from "@/components/UpNextSection";
import RecommendationsSection from "@/components/RecommendationsSection";
import AddMediaModal from "@/components/AddMediaModal";
import EditMediaModal from "@/components/EditMediaModal";
import { useToast } from "@/components/Toast";
import { MediaCardSkeleton } from "@/components/Skeleton";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { MediaShelf } from "@/components/ui/MediaShelf";
import { EmptyState } from "@/components/ui/EmptyState";
import { UserMediaItem, StatsResponse } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { getQuickIncrementSpec } from "@/lib/media-display";
import { getCategoryColor } from "@/lib/domain/themes";

interface DashboardData {
  stats: StatsResponse | null;
  inProgressItems: UserMediaItem[];
  recentItems: UserMediaItem[];
}

export default function Dashboard() {
  const { showToast } = useToast();

  // Modal controls
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedEditItem, setSelectedEditItem] = useState<UserMediaItem | null>(null);

  const {
    data,
    loading,
    error,
    errorMessage,
    refetch: fetchData,
  } = useApi<DashboardData>(
    async (signal) => {
      const [statsData, inProgressData, recentData] = await Promise.all([
        apiFetch<{ stats: StatsResponse }>("/api/stats", { signal }),
        apiFetch<{ items: UserMediaItem[] }>("/api/media?status=in_progress&includeSources=true", { signal }),
        apiFetch<{ items: UserMediaItem[] }>("/api/media?limit=12&sortBy=updatedAt&includeSources=true", { signal }),
      ]);

      return {
        stats: statsData.stats,
        inProgressItems: inProgressData.items || [],
        recentItems: recentData.items || [],
      };
    },
    [],
    {
      onError: (err) => {
        console.error("Dashboard fetch error:", err);
        showToast(getErrorMessage(err, "Failed to refresh dashboard data"), "error");
      },
    }
  );

  const stats = data?.stats ?? null;
  const inProgressItems = data?.inProgressItems ?? [];
  const recentItems = data?.recentItems ?? [];

  const handleIncrementProgress = async (item: UserMediaItem) => {
    const spec = getQuickIncrementSpec(item);
    if (!spec) return;

    try {
      await apiFetch(`/api/media/${item.id}`, {
        method: "PATCH",
        body: spec.patch,
      });
      showToast(spec.message, "success");
      fetchData();
    } catch (err) {
      console.error("Quick log error:", err);
      showToast(getErrorMessage(err, "Failed to update progress"), "error");
    }
  };

  const categoryQuickLinks = [
    { type: "movie", label: "Movies", count: stats?.mediaTypeCounts?.movie ?? 0 },
    { type: "tv", label: "TV Shows", count: stats?.mediaTypeCounts?.tv ?? 0 },
    { type: "anime", label: "Anime", count: stats?.mediaTypeCounts?.anime ?? 0 },
    { type: "manga", label: "Manga", count: stats?.mediaTypeCounts?.manga ?? 0 },
    { type: "game", label: "Games", count: stats?.mediaTypeCounts?.game ?? 0 },
    { type: "novel", label: "Books", count: stats?.mediaTypeCounts?.novel ?? 0 },
  ];

  return (
    <div className="page-shell">
      {/* A. Page Heading */}
      <PageHeader
        title="Your Archive"
        subtitle={
          inProgressItems.length > 0
            ? `${inProgressItems.length} ${inProgressItems.length === 1 ? "title" : "titles"} currently in progress`
            : "Personal media archive and progress tracker"
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="btn-primary"
            >
              <Plus size={16} />
              Add Media
            </button>
            <Link href="/discover" className="btn-secondary">
              What Next?
            </Link>
            <Link href="/search" className="btn-secondary">
              <Search size={15} />
              Search &amp; Add
            </Link>
          </>
        }
      />

      {error && !stats ? (
        <EmptyState
          icon={<AlertCircle size={20} style={{ color: "var(--status-dropped)" }} />}
          title="Could not load your archive"
          description={errorMessage || "Unable to fetch dashboard data."}
          action={
            <button type="button" onClick={() => fetchData()} className="btn-secondary">
              Retry
            </button>
          }
        />
      ) : (
        <>
          {stats && stats.totalTracked === 0 && (
            <OnboardingWizard onImported={() => fetchData()} />
          )}

          {(() => {
            const nonGameInProgress = inProgressItems.filter((it) => it.mediaType !== "game");
            const nonGameRecent = recentItems.filter((it) => it.mediaType !== "game");
            const spotlightItems = nonGameInProgress.length > 0 ? nonGameInProgress : nonGameRecent;
            if (spotlightItems.length === 0) return null;
            return (
              <SpotlightHero
                items={spotlightItems}
                onQuickIncrement={handleIncrementProgress}
                onResumeError={(source) =>
                  showToast(`Could not open ${source.name} in browser`, "error")
                }
              />
            );
          })()}

          {/* B. Continue (Most Prominent Section) */}
          <section style={{ marginBottom: "40px" }}>
            <SectionHeader
              title="Continue"
              subtitle="Titles you are actively watching, reading, or playing"
              actionHref="/library?status=in_progress"
              actionLabel="View all"
            />

            {loading && !data ? (
              <MediaShelf>
                <MediaCardSkeleton />
                <MediaCardSkeleton />
                <MediaCardSkeleton />
                <MediaCardSkeleton />
                <MediaCardSkeleton />
              </MediaShelf>
            ) : inProgressItems.length > 0 ? (
              <MediaShelf>
                {inProgressItems.map((item) => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    showTypeTag
                    onEdit={(it) => setSelectedEditItem(it)}
                    onQuickIncrement={handleIncrementProgress}
                  />
                ))}
              </MediaShelf>
            ) : (
              <EmptyState
                compact
                icon={<Play size={18} />}
                title="Nothing in progress"
                description="Mark any title as In Progress or add something new to keep it accessible here."
                action={
                  <button
                    type="button"
                    onClick={() => setIsAddModalOpen(true)}
                    className="btn-primary btn-sm"
                  >
                    <Plus size={14} /> Add Media
                  </button>
                }
              />
            )}
          </section>

          <UpNextSection onProgress={() => fetchData()} />

          <RecommendationsSection onAdded={() => fetchData()} />

          {/* C. Recently Added */}
          <section style={{ marginBottom: "40px" }}>
            <SectionHeader
              title="Recently Added"
              subtitle="Latest additions and updates in your library"
              actionHref="/library"
              actionLabel="Browse library"
            />

            {loading && !data ? (
              <MediaShelf>
                <MediaCardSkeleton />
                <MediaCardSkeleton />
                <MediaCardSkeleton />
                <MediaCardSkeleton />
                <MediaCardSkeleton />
                <MediaCardSkeleton />
              </MediaShelf>
            ) : recentItems.length > 0 ? (
              <MediaShelf>
                {recentItems.map((item) => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    showTypeTag
                    onEdit={(it) => setSelectedEditItem(it)}
                  />
                ))}
              </MediaShelf>
            ) : (
              <EmptyState
                compact
                icon={<Plus size={18} />}
                title="No titles yet"
                description="Search external catalogs or add a custom entry to populate your archive."
                action={
                  <Link href="/search" className="btn-secondary btn-sm">
                    Search &amp; Add
                  </Link>
                }
              />
            )}
          </section>

          {/* D. Compact Statistics Summary Strip & Category Index */}
          <section aria-label="Archive summary" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div className="stats-strip">
              <span>
                <span className="stats-strip-value">{stats?.totalTracked ?? 0}</span>
                Titles
              </span>
              <span className="stats-strip-divider" aria-hidden="true">·</span>
              <span>
                <span className="stats-strip-value">{inProgressItems.length}</span>
                In Progress
              </span>
              <span className="stats-strip-divider" aria-hidden="true">·</span>
              <span>
                <span className="stats-strip-value">{stats?.statusCounts?.completed ?? 0}</span>
                Completed
              </span>
              {(stats?.totalHoursPlayed ?? 0) > 0 && (
                <>
                  <span className="stats-strip-divider" aria-hidden="true">·</span>
                  <span>
                    <span className="stats-strip-value">{stats?.totalHoursPlayed}h</span>
                    Played
                  </span>
                </>
              )}
              {(stats?.totalEpisodesWatched ?? 0) > 0 && (
                <>
                  <span className="stats-strip-divider" aria-hidden="true">·</span>
                  <span>
                    <span className="stats-strip-value">{stats?.totalEpisodesWatched}</span>
                    Episodes
                  </span>
                </>
              )}
              <Link
                href="/stats"
                className="section-link"
                style={{ marginLeft: "auto", textTransform: "none", letterSpacing: "normal", fontFamily: "var(--font-sans)" }}
              >
                Statistics
              </Link>
            </div>

            {/* Subtle inline category links */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "8px 16px",
                padding: "0 4px",
                fontSize: "0.8rem",
                color: "var(--text-muted)",
              }}
            >
              {categoryQuickLinks.map((cat) => (
                <Link
                  key={cat.type}
                  href={`/library?type=${cat.type}`}
                  style={{
                    textDecoration: "none",
                    color: "var(--text-secondary)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: "7px",
                      height: "7px",
                      borderRadius: "999px",
                      background: getCategoryColor(cat.type),
                    }}
                  />
                  <span>{cat.label}</span>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: "0.74rem", color: "var(--text-muted)" }}>
                    ({cat.count})
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </>
      )}

      {/* Modals with explicit keys to guarantee zero stale-state retention across opens */}
      <AddMediaModal
        key={isAddModalOpen ? "add-modal-open" : "add-modal-closed"}
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSuccess={() => fetchData()}
      />

      <EditMediaModal
        key={selectedEditItem ? `edit-${selectedEditItem.id}` : "edit-closed"}
        item={selectedEditItem}
        isOpen={Boolean(selectedEditItem)}
        onClose={() => setSelectedEditItem(null)}
        onUpdated={() => fetchData()}
        onDeleted={() => fetchData()}
      />
    </div>
  );
}
