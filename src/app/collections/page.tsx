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
} from "lucide-react";
import MediaCard from "@/components/MediaCard";
import EditMediaModal from "@/components/EditMediaModal";
import ConfirmDialog from "@/components/ConfirmDialog";
import SmartCollectionsPanel from "@/components/SmartCollectionsPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { MediaGrid } from "@/components/ui/MediaGrid";
import { EmptyState } from "@/components/ui/EmptyState";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/Toast";
import { Skeleton, MediaCardSkeleton } from "@/components/Skeleton";
import { Collection, UserMediaItem } from "@/lib/types";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";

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

                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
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
    </div>
  );
}
