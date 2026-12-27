"use client";

import { useState } from "react";
import Image from "next/image";
import {
  FolderHeart,
  Plus,
  Trash2,
  Edit2,
  Loader2,
  AlertCircle,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ImageDown,
  FileText,
  FileCode2,
  ListOrdered,
  LayoutGrid,
} from "lucide-react";
import MediaCard from "@/components/MediaCard";
import EditMediaModal from "@/components/EditMediaModal";
import ConfirmDialog from "@/components/ConfirmDialog";
import SmartCollectionsPanel from "@/components/SmartCollectionsPanel";
import FranchisesPanel from "@/components/FranchisesPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { MediaGrid } from "@/components/ui/MediaGrid";
import { EmptyState } from "@/components/ui/EmptyState";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/Toast";
import { Skeleton, MediaCardSkeleton } from "@/components/Skeleton";
import { Collection, UserMediaItem } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";
import { downloadCollectionCardPng, type ShareCardFormat } from "@/lib/share-cards";
import {
  exportCollectionHtml,
  exportCollectionJson,
  exportCollectionMarkdown,
  slugifyCollectionName,
} from "@/lib/domain/collection-export";
import { getMediaTypeLabel } from "@/lib/media-display";

export default function CollectionsPage() {
  const { showToast } = useToast();
  const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
  const [selectedEditItem, setSelectedEditItem] = useState<UserMediaItem | null>(null);

  // Create / Edit Collection Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<Collection | null>(null);
  const [colName, setColName] = useState("");
  const [colDesc, setColDesc] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Delete Confirm Dialog
  const [collectionToDelete, setCollectionToDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Ranked reorder & exports
  const [rankMode, setRankMode] = useState(false);
  const [draggedMediaId, setDraggedMediaId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [exportingCard, setExportingCard] = useState<string | null>(null);

  const {
    data: collectionsData,
    loading,
    error,
    errorMessage,
    refetch: fetchCollections,
  } = useApi<Collection[]>(
    async (signal) => {
      const data = await apiFetch<{ collections: Collection[] }>("/api/collections", {
        signal,
      });
      return data.collections || [];
    },
    [],
    {
      initialData: [],
      onSuccess: (colls) => {
        if (colls.length > 0) {
          setSelectedCollection((prev) => {
            if (prev) {
              const matched = colls.find((c) => c.id === prev.id);
              if (matched) return matched;
            }
            return colls[0];
          });
        } else {
          setSelectedCollection(null);
        }
      },
      onError: (err) => {
        console.error("Fetch collections error:", err);
        showToast(getErrorMessage(err, "Failed to load collections"), "error");
      },
    }
  );

  const collections = collectionsData || [];

  const openCreateModal = () => {
    setEditingCollection(null);
    setColName("");
    setColDesc("");
    setIsFormOpen(true);
  };

  const openEditModal = (col: Collection) => {
    setEditingCollection(col);
    setColName(col.name);
    setColDesc(col.description || "");
    setIsFormOpen(true);
  };

  const handleSaveCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colName.trim()) return;
    setSubmitting(true);
    try {
      if (editingCollection) {
        await apiFetch(`/api/collections/${editingCollection.id}`, {
          method: "PATCH",
          body: {
            name: colName.trim(),
            description: colDesc.trim() || null,
          },
        });
        showToast(`Updated "${colName.trim()}"`, "success");
      } else {
        await apiFetch("/api/collections", {
          method: "POST",
          body: {
            name: colName.trim(),
            description: colDesc.trim() || null,
          },
        });
        showToast(`Created collection "${colName.trim()}"`, "success");
      }
      setIsFormOpen(false);
      fetchCollections();
    } catch (err) {
      console.error("Save collection error:", err);
      showToast(getErrorMessage(err, "Failed to save collection"), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const executeDeleteCollection = async () => {
    if (!collectionToDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/collections/${collectionToDelete.id}`, {
        method: "DELETE",
      });
      showToast(`Deleted collection "${collectionToDelete.name}"`, "info");
      setCollectionToDelete(null);
      fetchCollections();
    } catch (err) {
      console.error("Delete collection error:", err);
      showToast(getErrorMessage(err, "Failed to delete collection"), "error");
    } finally {
      setDeleting(false);
    }
  };

  const persistReorder = async (col: Collection, nextItems: NonNullable<Collection["items"]>) => {
    setSelectedCollection({ ...col, items: nextItems });
    setSavingOrder(true);
    try {
      await apiFetch(`/api/collections/${col.id}/reorder`, {
        method: "POST",
        body: { orderedMediaIds: nextItems.map((ci) => ci.userMedia.id) },
      });
      showToast("Saved collection order", "success");
      fetchCollections();
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to save order"), "error");
      fetchCollections();
    } finally {
      setSavingOrder(false);
    }
  };

  const moveItem = (idx: number, delta: number) => {
    if (!selectedCollection?.items) return;
    const target = idx + delta;
    if (target < 0 || target >= selectedCollection.items.length) return;
    const copy = [...selectedCollection.items];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    void persistReorder(selectedCollection, copy);
  };

  const handleDropOn = (targetMediaId: string) => {
    if (!selectedCollection?.items || !draggedMediaId || draggedMediaId === targetMediaId) {
      setDraggedMediaId(null);
      return;
    }
    const items = [...selectedCollection.items];
    const fromIdx = items.findIndex((ci) => ci.userMedia.id === draggedMediaId);
    const toIdx = items.findIndex((ci) => ci.userMedia.id === targetMediaId);
    setDraggedMediaId(null);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = items.splice(fromIdx, 1);
    items.splice(toIdx, 0, moved);
    void persistReorder(selectedCollection, items);
  };

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportMarkdown = () => {
    if (!selectedCollection) return;
    const items = (selectedCollection.items ?? []).map((ci, idx) => ({
      order: idx + 1,
      title: ci.userMedia.title,
      mediaType: ci.userMedia.mediaType,
      year: ci.userMedia.year,
      rating: ci.userMedia.rating,
      status: ci.userMedia.status,
      overview: ci.userMedia.overview,
    }));
    const md = exportCollectionMarkdown({
      name: selectedCollection.name,
      description: selectedCollection.description,
      items,
    });
    downloadBlob(md, `${slugifyCollectionName(selectedCollection.name)}.md`, "text/markdown;charset=utf-8");
    showToast("Exported Markdown list", "success");
  };

  const handleExportHtml = () => {
    if (!selectedCollection) return;
    const items = (selectedCollection.items ?? []).map((ci, idx) => ({
      order: idx + 1,
      title: ci.userMedia.title,
      mediaType: ci.userMedia.mediaType,
      year: ci.userMedia.year,
      rating: ci.userMedia.rating,
      status: ci.userMedia.status,
      overview: ci.userMedia.overview,
    }));
    const html = exportCollectionHtml({
      name: selectedCollection.name,
      description: selectedCollection.description,
      items,
    });
    downloadBlob(html, `${slugifyCollectionName(selectedCollection.name)}.html`, "text/html;charset=utf-8");
    showToast("Exported HTML list", "success");
  };

  const handleExportJson = () => {
    if (!selectedCollection) return;
    const items = (selectedCollection.items ?? []).map((ci, idx) => ({
      order: idx + 1,
      title: ci.userMedia.title,
      mediaType: ci.userMedia.mediaType,
      year: ci.userMedia.year,
      rating: ci.userMedia.rating,
      status: ci.userMedia.status,
      overview: ci.userMedia.overview,
    }));
    const raw = exportCollectionJson({
      name: selectedCollection.name,
      description: selectedCollection.description,
      items,
    });
    downloadBlob(raw, `${slugifyCollectionName(selectedCollection.name)}.mlcollection.json`, "application/json;charset=utf-8");
    showToast("Exported portable .mlcollection.json", "success");
  };

  const handleExportPng = async (format: ShareCardFormat) => {
    if (!selectedCollection) return;
    setExportingCard(format);
    try {
      await downloadCollectionCardPng(
        {
          name: selectedCollection.name,
          description: selectedCollection.description,
          items: (selectedCollection.items ?? []).map((ci) => ({
            title: ci.userMedia.title,
            mediaType: ci.userMedia.mediaType,
            rating: ci.userMedia.rating,
            posterUrl: ci.userMedia.posterUrl,
          })),
        },
        format
      );
      showToast(`Saved ${format} collection PNG`, "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Failed to render collection PNG"), "error");
    } finally {
      setExportingCard(null);
    }
  };

  return (
    <div className="page-shell">
      <PageHeader
        title="Collections"
        subtitle="Curated shelves for series, marathons, and reading lists."
        actions={
          <button type="button" onClick={openCreateModal} className="btn-primary">
            <Plus size={16} /> New Collection
          </button>
        }
      />

      {loading && collections.length === 0 ? (
        <div className="collections-layout">
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <Skeleton height="64px" />
            <Skeleton height="64px" />
            <Skeleton height="64px" />
          </div>
          <div className="surface-card" style={{ padding: "24px" }}>
            <Skeleton height="28px" width="38%" style={{ marginBottom: "10px" }} />
            <Skeleton height="16px" width="56%" style={{ marginBottom: "24px" }} />
            <MediaGrid>
              <MediaCardSkeleton />
              <MediaCardSkeleton />
              <MediaCardSkeleton />
            </MediaGrid>
          </div>
        </div>
      ) : error && collections.length === 0 ? (
        <EmptyState
          icon={<AlertCircle size={20} style={{ color: "var(--status-dropped)" }} />}
          title="Could not load collections"
          description={errorMessage || "Unable to fetch your collections."}
          action={
            <button type="button" onClick={() => fetchCollections()} className="btn-secondary">
              Retry
            </button>
          }
        />
      ) : collections.length === 0 ? (
        <EmptyState
          icon={<FolderHeart size={20} />}
          title="No collections yet"
          description="Group related films, series, manga, games, or books into curated shelves."
          action={
            <button type="button" onClick={openCreateModal} className="btn-primary">
              <Plus size={15} /> Create Collection
            </button>
          }
        />
      ) : (
        <div className="collections-layout">
          {/* Curated Shelf List */}
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {collections.map((col) => {
              const isSelected = selectedCollection?.id === col.id;
              const items = col.items || [];
              const previewCovers = items
                .map((ci) => ci.userMedia?.posterUrl)
                .filter((u): u is string => Boolean(u))
                .slice(0, 3);

              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => setSelectedCollection(col)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "12px",
                    cursor: "pointer",
                    borderRadius: "var(--radius-card)",
                    background: isSelected ? "var(--bg-elevated)" : "var(--bg-subtle)",
                    border: isSelected
                      ? "1px solid var(--accent-border)"
                      : "1px solid var(--border-subtle)",
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    transition: "border-color 0.15s ease, background-color 0.15s ease",
                  }}
                >
                  {/* Representative Artwork Stack */}
                  <div
                    style={{
                      width: "44px",
                      height: "52px",
                      flexShrink: 0,
                      borderRadius: "4px",
                      overflow: "hidden",
                      background: "var(--bg-main)",
                      border: "1px solid var(--border-subtle)",
                      display: "grid",
                      gridTemplateColumns:
                        previewCovers.length > 1 ? "repeat(2, 1fr)" : "1fr",
                      gap: "1px",
                    }}
                  >
                    {previewCovers.length > 0 ? (
                      previewCovers.slice(0, 2).map((src, idx) => (
                        <div key={idx} style={{ position: "relative", width: "100%", height: "100%" }}>
                          <Image
                            src={src}
                            alt=""
                            fill
                            sizes="44px"
                            style={{ objectFit: "cover" }}
                          />
                        </div>
                      ))
                    ) : (
                      <div
                        style={{
                          width: "100%",
                          height: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--text-muted)",
                        }}
                      >
                        <FolderHeart size={16} />
                      </div>
                    )}
                  </div>

                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontFamily: "var(--font-heading)",
                        fontSize: "0.92rem",
                        fontWeight: 600,
                        color: "var(--text-main)",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {col.name}
                    </div>
                    <div
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.74rem",
                        color: isSelected ? "var(--accent)" : "var(--text-muted)",
                        marginTop: "2px",
                      }}
                    >
                      {items.length} {items.length === 1 ? "title" : "titles"}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Collection Shelf */}
          {selectedCollection && (
            <section className="surface-card" style={{ padding: "24px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  flexWrap: "wrap",
                  gap: "14px",
                  paddingBottom: "18px",
                  marginBottom: "22px",
                  borderBottom: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                    <h2
                      style={{
                        fontSize: "1.375rem",
                        fontWeight: 700,
                        color: "var(--text-main)",
                      }}
                    >
                      {selectedCollection.name}
                    </h2>
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "0.75rem",
                        color: "var(--text-muted)",
                      }}
                    >
                      {selectedCollection.items?.length || 0}{" "}
                      {(selectedCollection.items?.length || 0) === 1 ? "title" : "titles"}
                    </span>
                  </div>
                  {selectedCollection.description && (
                    <p
                      style={{
                        color: "var(--text-secondary)",
                        fontSize: "0.875rem",
                        marginTop: "6px",
                        maxWidth: "65ch",
                      }}
                    >
                      {selectedCollection.description}
                    </p>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  {(selectedCollection.items?.length ?? 0) > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setRankMode((v) => !v)}
                        className={rankMode ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
                        title="Drag-and-drop ranked ordering"
                      >
                        {rankMode ? <LayoutGrid size={13} /> : <ListOrdered size={13} />}
                        {rankMode ? "Grid View" : "Rank / Reorder"}
                      </button>
                      <button
                        type="button"
                        disabled={exportingCard !== null}
                        onClick={() => handleExportPng("square")}
                        className="btn-secondary btn-sm"
                        title="Shareable 1080×1080 PNG card"
                      >
                        <ImageDown size={13} /> {exportingCard === "square" ? "Rendering…" : "PNG"}
                      </button>
                      <button
                        type="button"
                        disabled={exportingCard !== null}
                        onClick={() => handleExportPng("story")}
                        className="btn-secondary btn-sm"
                        title="Shareable 1080×1920 Story PNG card"
                      >
                        <ImageDown size={13} /> Story
                      </button>
                      <button
                        type="button"
                        onClick={handleExportMarkdown}
                        className="btn-secondary btn-sm"
                        title="Export as Markdown list"
                      >
                        <FileText size={13} /> .md
                      </button>
                      <button
                        type="button"
                        onClick={handleExportHtml}
                        className="btn-secondary btn-sm"
                        title="Export as standalone HTML list"
                      >
                        <FileCode2 size={13} /> .html
                      </button>
                      <button
                        type="button"
                        onClick={handleExportJson}
                        className="btn-secondary btn-sm"
                        title="Export portable .mlcollection.json"
                      >
                        <FileCode2 size={13} /> .json
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedCollection)}
                    className="btn-secondary btn-sm"
                  >
                    <Edit2 size={13} /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCollectionToDelete({
                        id: selectedCollection.id,
                        name: selectedCollection.name,
                      })
                    }
                    className="btn-danger btn-sm"
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              </div>

              {selectedCollection.items && selectedCollection.items.length > 0 ? (
                rankMode ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "4px" }}>
                      Drag rows to reorder or use the arrows.{savingOrder ? " Saving…" : ""}
                    </div>
                    {selectedCollection.items.map((ci, idx) => (
                      <div
                        key={ci.id}
                        draggable
                        onDragStart={() => setDraggedMediaId(ci.userMedia.id)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handleDropOn(ci.userMedia.id)}
                        onDragEnd={() => setDraggedMediaId(null)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "12px",
                          padding: "10px 12px",
                          borderRadius: "var(--radius-control)",
                          background: draggedMediaId === ci.userMedia.id ? "var(--bg-elevated)" : "var(--bg-subtle)",
                          border:
                            draggedMediaId === ci.userMedia.id
                              ? "1px dashed var(--accent)"
                              : "1px solid var(--border-subtle)",
                          cursor: "grab",
                        }}
                      >
                        <GripVertical size={16} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                        <span
                          style={{
                            fontFamily: "var(--font-mono)",
                            fontSize: "0.85rem",
                            fontWeight: 700,
                            color: "var(--accent)",
                            width: "28px",
                            textAlign: "right",
                            flexShrink: 0,
                          }}
                        >
                          #{idx + 1}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {ci.userMedia.title}
                          </div>
                          <div style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>
                            {getMediaTypeLabel(ci.userMedia.mediaType)}
                            {ci.userMedia.year ? ` · ${ci.userMedia.year}` : ""}
                            {ci.userMedia.rating ? ` · ★ ${ci.userMedia.rating}` : ""}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "4px", flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn-icon"
                            disabled={idx === 0 || savingOrder}
                            aria-label={`Move ${ci.userMedia.title} up`}
                            onClick={() => moveItem(idx, -1)}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn-icon"
                            disabled={idx === (selectedCollection.items?.length ?? 1) - 1 || savingOrder}
                            aria-label={`Move ${ci.userMedia.title} down`}
                            onClick={() => moveItem(idx, 1)}
                          >
                            <ArrowDown size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <MediaGrid>
                    {selectedCollection.items.map((ci) => (
                      <MediaCard
                        key={ci.id}
                        item={ci.userMedia}
                        showTypeTag
                        onEdit={(it) => setSelectedEditItem(it)}
                      />
                    ))}
                  </MediaGrid>
                )
              ) : (
                <EmptyState
                  compact
                  icon={<FolderHeart size={18} />}
                  title="This collection is empty"
                  description="Open any title from your Library and add it to this collection from its detail page."
                />
              )}
            </section>
          )}
        </div>
      )}

      <SmartCollectionsPanel />

      {/* Create / Rename Collection Dialog */}
      <Dialog
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingCollection ? "Edit Collection" : "New Collection"}
        subtitle={
          editingCollection
            ? "Update collection name or description."
            : "Create a shelf to group titles in your library."
        }
        maxWidth="460px"
        disableClose={submitting}
      >
        <form
          onSubmit={handleSaveCollection}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <div>
            <label className="field-label">Collection Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Studio Ghibli, Weekend Reads, Co-op Games"
              value={colName}
              onChange={(e) => setColName(e.target.value)}
              className="input-control"
            />
          </div>

          <div>
            <label className="field-label">Description (Optional)</label>
            <textarea
              rows={3}
              placeholder="Brief note about what belongs on this shelf..."
              value={colDesc}
              onChange={(e) => setColDesc(e.target.value)}
              className="input-control"
              style={{ resize: "vertical" }}
            />
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "10px",
              paddingTop: "14px",
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="btn-secondary btn-sm"
              disabled={submitting}
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary btn-sm">
              {submitting && <Loader2 size={14} className="spinner" />}
              {submitting
                ? "Saving..."
                : editingCollection
                ? "Save Changes"
                : "Create Collection"}
            </button>
          </div>
        </form>
      </Dialog>

      <EditMediaModal
        key={selectedEditItem ? `edit-${selectedEditItem.id}` : "edit-closed"}
        item={selectedEditItem}
        isOpen={Boolean(selectedEditItem)}
        onClose={() => setSelectedEditItem(null)}
        onUpdated={() => fetchCollections()}
        onDeleted={() => fetchCollections()}
      />

      <ConfirmDialog
        isOpen={Boolean(collectionToDelete)}
        title="Delete Collection"
        message={`Are you sure you want to delete "${collectionToDelete?.name}"? The media titles inside it will remain in your library.`}
        confirmText="Delete Collection"
        confirmVariant="danger"
        loading={deleting}
        onConfirm={executeDeleteCollection}
        onCancel={() => setCollectionToDelete(null)}
      />
      <FranchisesPanel />
    </div>
  );
}
