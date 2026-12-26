"use client";

import React, { useState } from "react";
import {
  ExternalLink,
  Plus,
  Trash2,
  Edit2,
  Globe,
  Tv,
  BookOpen,
  Gamepad2,
  ShoppingBag,
  Loader2,
} from "lucide-react";
import { MediaSourceItem } from "@/lib/api/types";
import {
  SOURCE_TYPES,
  type SourceType,
  extractNormalizedDomain,
  detectSourceType,
} from "@/lib/domain/source-domain";
import {
  launchExternalUrl,
  launchInAppBrowser,
  isElectronApp,
} from "@/lib/launch-url";
import { useToast } from "@/components/Toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

interface Props {
  mediaId: string;
  mediaTitle: string;
  initialSources?: MediaSourceItem[];
}

export default function ExternalSourceManager({
  mediaId,
  mediaTitle,
  initialSources = [],
}: Props) {
  const { showToast } = useToast();
  const [sources, setSources] = useState<MediaSourceItem[]>(initialSources);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<MediaSourceItem | null>(null);
  const [sourceToDelete, setSourceToDelete] = useState<MediaSourceItem | null>(null);

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [sourceType, setSourceType] = useState<SourceType>("web");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleOpenAdd = () => {
    setEditingSource(null);
    setName("");
    setUrl("");
    setSourceType("web");
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (src: MediaSourceItem) => {
    setEditingSource(src);
    setName(src.name);
    setUrl(src.url);
    setSourceType((src.sourceType as SourceType) || "web");
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleUrlChange = (newUrl: string) => {
    setUrl(newUrl);
    setFormError(null);
    if (!editingSource) {
      const domain = extractNormalizedDomain(newUrl);
      if (domain) {
        const detected = detectSourceType(domain);
        setSourceType(detected as SourceType);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    const trimmedUrl = url.trim();

    if (!trimmedName) {
      setFormError("Source name is required.");
      return;
    }
    if (!trimmedUrl) {
      setFormError("Destination URL is required.");
      return;
    }

    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        setFormError("Only http:// and https:// URLs are permitted.");
        return;
      }
    } catch {
      setFormError("Please enter a valid, well-formed URL.");
      return;
    }

    setSubmitting(true);
    try {
      if (editingSource) {
        const data = await apiFetch<{ source: MediaSourceItem }>(
          `/api/sources/${editingSource.id}`,
          {
            method: "PATCH",
            body: {
              name: trimmedName,
              url: trimmedUrl,
              sourceType,
            },
          }
        );

        setSources((prev) =>
          prev.map((s) => (s.id === editingSource.id ? data.source : s))
        );
        showToast("Source updated", "success");
      } else {
        const data = await apiFetch<{ source: MediaSourceItem }>(
          `/api/media/${mediaId}/sources`,
          {
            method: "POST",
            body: {
              name: trimmedName,
              url: trimmedUrl,
              sourceType,
            },
          }
        );

        setSources((prev) => [...prev, data.source]);
        showToast("Source added", "success");
      }

      setIsModalOpen(false);
    } catch (err: unknown) {
      console.error("Source save error:", err);
      setFormError(getErrorMessage(err, "An unexpected error occurred"));
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!sourceToDelete) return;
    try {
      await apiFetch(`/api/sources/${sourceToDelete.id}`, {
        method: "DELETE",
      });
      setSources((prev) => prev.filter((s) => s.id !== sourceToDelete.id));
      showToast("Source removed", "success");
    } catch (err: unknown) {
      console.error("Delete source error:", err);
      showToast(getErrorMessage(err, "Failed to delete source"), "error");
    } finally {
      setSourceToDelete(null);
    }
  };

  const renderTypeIcon = (type: string) => {
    const iconStyle = { color: "var(--text-secondary)", flexShrink: 0 };
    switch (type) {
      case "stream":
        return <Tv size={14} style={iconStyle} />;
      case "reader":
        return <BookOpen size={14} style={iconStyle} />;
      case "game":
        return <Gamepad2 size={14} style={iconStyle} />;
      case "store":
        return <ShoppingBag size={14} style={iconStyle} />;
      default:
        return <Globe size={14} style={iconStyle} />;
    }
  };

  const previewDomain = extractNormalizedDomain(url);

  return (
    <section
      className="surface-card"
      style={{ padding: "22px", marginBottom: "28px" }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div>
          <h2 style={{ fontSize: "1.0625rem", fontWeight: 600, color: "var(--text-main)" }}>
            External Sources &amp; Links
          </h2>
          <p style={{ fontSize: "0.8125rem", color: "var(--text-secondary)", marginTop: "2px" }}>
            Saved watch, reading, or storefront links for this entry.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenAdd}
          className="btn-secondary btn-sm"
        >
          <Plus size={14} /> Add Source
        </button>
      </div>

      {sources.length === 0 ? (
        <div
          style={{
            padding: "28px 16px",
            textAlign: "center",
            border: "1px dashed var(--divider)",
            borderRadius: "var(--radius-control)",
            background: "var(--bg-main)",
          }}
        >
          <p style={{ fontSize: "0.875rem", color: "var(--text-secondary)", fontWeight: 500 }}>
            No external sources saved yet.
          </p>
          <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: "4px" }}>
            Attach your preferred streaming, reading, or storefront destination.
          </p>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
            gap: "12px",
          }}
        >
          {sources.map((src) => (
            <div
              key={src.id}
              className="surface-elevated"
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                padding: "14px",
                gap: "12px",
              }}
            >
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    marginBottom: "4px",
                  }}
                >
                  <span
                    style={{
                      fontWeight: 600,
                      fontSize: "0.875rem",
                      color: "var(--text-main)",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {renderTypeIcon(src.sourceType)}
                    {src.name}
                  </span>
                  <span
                    style={{
                      fontSize: "0.68rem",
                      textTransform: "uppercase",
                      fontFamily: "var(--font-mono)",
                      padding: "2px 6px",
                      borderRadius: "4px",
                      background: "var(--bg-subtle)",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    {src.sourceType}
                  </span>
                </div>
                <p
                  title={src.url}
                  style={{
                    fontSize: "0.75rem",
                    fontFamily: "var(--font-mono)",
                    color: "var(--text-muted)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {src.normalizedDomain || src.url}
                </p>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingTop: "10px",
                  borderTop: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  {isElectronApp() && (
                    <button
                      type="button"
                      onClick={() => launchInAppBrowser(src.url, mediaTitle)}
                      className="btn-primary btn-sm"
                      title={`Read ${src.name} inside MLocker`}
                    >
                      <BookOpen size={13} />
                      In App
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => launchExternalUrl(src.url)}
                    className="btn-secondary btn-sm"
                    style={{ color: "var(--accent)", borderColor: "var(--accent-border)" }}
                    title={`Launch ${src.name} in browser`}
                  >
                    <ExternalLink size={13} />
                    {isElectronApp() ? "Browser" : "Launch"}
                  </button>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(src)}
                    className="btn-icon"
                    style={{ width: "30px", height: "30px" }}
                    title="Edit source"
                    aria-label={`Edit ${src.name}`}
                  >
                    <Edit2 size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceToDelete(src)}
                    className="btn-icon"
                    style={{ width: "30px", height: "30px", color: "var(--status-dropped)" }}
                    title="Delete source"
                    aria-label={`Delete ${src.name}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Source Dialog */}
      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingSource ? "Edit External Source" : "Add External Source"}
        subtitle={`Destination for ${mediaTitle}`}
        maxWidth="460px"
        disableClose={submitting}
      >
        {formError && (
          <div
            style={{
              marginBottom: "14px",
              padding: "10px 12px",
              borderRadius: "var(--radius-control)",
              background: "var(--status-dropped-bg)",
              border: "1px solid var(--status-dropped-border)",
              color: "var(--status-dropped)",
              fontSize: "0.84rem",
            }}
          >
            {formError}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <div>
            <label className="field-label">Source Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Netflix, Steam, Open Library"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              className="input-control"
            />
          </div>

          <div>
            <label className="field-label">Destination URL *</label>
            <input
              type="url"
              required
              placeholder="https://..."
              value={url}
              onChange={(e) => handleUrlChange(e.target.value)}
              maxLength={2000}
              className="input-control"
              style={{ fontFamily: "var(--font-mono)", fontSize: "0.84rem" }}
            />
            {previewDomain && (
              <p
                style={{
                  fontSize: "0.74rem",
                  color: "var(--text-muted)",
                  marginTop: "5px",
                  fontFamily: "var(--font-mono)",
                }}
              >
                Domain: {previewDomain}
              </p>
            )}
          </div>

          <div>
            <label className="field-label">Source Type</label>
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as SourceType)}
              className="select-control"
              style={{ textTransform: "capitalize" }}
            >
              {SOURCE_TYPES.map((t) => (
                <option key={t} value={t} style={{ textTransform: "capitalize" }}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: "10px",
              paddingTop: "14px",
              borderTop: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              disabled={submitting}
              className="btn-secondary btn-sm"
            >
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary btn-sm">
              {submitting && <Loader2 size={14} className="spinner" />}
              {editingSource ? "Save Changes" : "Add Source"}
            </button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(sourceToDelete)}
        title="Remove External Source"
        message={`Are you sure you want to remove "${sourceToDelete?.name}"? You can re-add it at any time.`}
        confirmText="Remove"
        onConfirm={confirmDelete}
        onCancel={() => setSourceToDelete(null)}
      />
    </section>
  );
}
