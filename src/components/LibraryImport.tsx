"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileArchive, Upload } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import type {
  ImportConflictItem,
  ImportConflictStrategy,
  ImportItemAction,
  ImportNewItemPreview,
} from "@/lib/domain/import-conflicts";

/** Mirrors ImportSummary in src/lib/db/data-transfer.ts (the API response shape). */
export interface ImportSummary {
  dryRun: boolean;
  mediaAdded: number;
  mediaUpdated?: number;
  mediaAlreadyPresent: number;
  mediaSkippedByUser?: number;
  sourcesAdded: number;
  collectionsAdded: number;
  collectionItemsAdded: number;
  sessionsAdded: number;
  sessionsAlreadyPresent: number;
  preferencesApplied: boolean;
  skippedRecords: number;
  problems: string[];
  sampleTitles: string[];
  conflicts?: ImportConflictItem[];
  conflictsTruncated?: number;
  newItems?: ImportNewItemPreview[];
  newItemsTruncated?: number;
}

export const MAX_IMPORT_MB = 25;

type Phase = "idle" | "reading" | "preview" | "importing" | "done";

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function hasAnythingToImport(s: ImportSummary) {
  return (
    s.mediaAdded > 0 ||
    s.sessionsAdded > 0 ||
    s.collectionItemsAdded > 0 ||
    s.collectionsAdded > 0 ||
    s.sourcesAdded > 0 ||
    s.preferencesApplied
  );
}

function summaryLines(s: ImportSummary): string[] {
  const lines: string[] = [];
  const updated = s.mediaUpdated ?? 0;
  const skippedByUser = s.mediaSkippedByUser ?? 0;
  lines.push(
    `${plural(s.mediaAdded, "library item")} ${s.dryRun ? "will be" : "were"} added` +
      (updated > 0 ? `, ${plural(updated, "existing item")} updated` : "") +
      (s.mediaAlreadyPresent > 0
        ? ` (${s.mediaAlreadyPresent} matched existing)`
        : "")
  );
  if (skippedByUser > 0) lines.push(`${plural(skippedByUser, "item")} skipped by your selection`);
  if (s.sourcesAdded) lines.push(plural(s.sourcesAdded, "link"));
  if (s.collectionsAdded || s.collectionItemsAdded) {
    lines.push(
      `${plural(s.collectionsAdded, "new collection")}, ${plural(s.collectionItemsAdded, "collection entry")}`
    );
  }
  if (s.sessionsAdded || s.sessionsAlreadyPresent) {
    lines.push(
      plural(s.sessionsAdded, "session") +
        (s.sessionsAlreadyPresent ? ` (${s.sessionsAlreadyPresent} already present)` : "")
    );
  }
  if (s.preferencesApplied) lines.push("Tracking preferences");
  if (s.skippedRecords) lines.push(`${plural(s.skippedRecords, "record")} skipped as invalid`);
  return lines;
}

export type ImportSourceFormat =
  | "mlocker"
  | "letterboxd"
  | "goodreads"
  | "myanimelist"
  | "anilist"
  | "trakt"
  | "steam"
  | "storygraph"
  | "hardcover"
  | "backloggd"
  | "simkl"
  | "netflix"
  | "kindle"
  | "generic_csv"
  | "generic_json";

export const FORMAT_LABELS: Record<ImportSourceFormat, string> = {
  mlocker: "MLocker backup",
  letterboxd: "Letterboxd export",
  goodreads: "Goodreads library",
  myanimelist: "MyAnimeList list",
  anilist: "AniList export",
  trakt: "Trakt history",
  steam: "Steam library",
  storygraph: "StoryGraph CSV",
  hardcover: "Hardcover CSV",
  backloggd: "Backloggd CSV",
  simkl: "Simkl export",
  netflix: "Netflix history",
  kindle: "Kindle clippings",
  generic_csv: "Generic CSV",
  generic_json: "Generic JSON",
};

/** File types the importer understands (see src/lib/import-file.ts). */
export const IMPORT_ACCEPT = ".zip,.csv,.xml,.gz,.json,.txt,application/zip,text/csv,text/xml,application/xml,application/gzip,application/json,text/plain";

const sendImport = (
  file: File,
  dryRun: boolean,
  options?: {
    defaultConflict?: ImportConflictStrategy;
    resolutions?: Record<string, ImportItemAction>;
  }
) => {
  if (!dryRun && options && (options.defaultConflict !== "skip" || (options.resolutions && Object.keys(options.resolutions).length > 0))) {
    const form = new FormData();
    form.set("file", file);
    form.set("defaultConflict", options.defaultConflict ?? "skip");
    if (options.resolutions && Object.keys(options.resolutions).length > 0) {
      form.set("resolutions", JSON.stringify(options.resolutions));
    }
    return apiFetch<{ summary: ImportSummary; format?: ImportSourceFormat }>(
      `/api/data/import`,
      {
        method: "POST",
        body: form,
      }
    );
  }
  return apiFetch<{ summary: ImportSummary; format?: ImportSourceFormat }>(
    `/api/data/import${dryRun ? "?dryRun=1" : ""}`,
    {
      method: "POST",
      body: file,
      headers: {
        "Content-Type": file.type || "application/octet-stream",
        // Format hint only (e.g. "watchlist.csv"); header values must be ASCII.
        "X-Import-Filename": encodeURIComponent(file.name).slice(0, 200),
      },
    }
  );
};

/**
 * State machine for importing an MLocker export: pick file → dry-run preview →
 * confirm → result. Nothing is written until confirm() runs.
 */
export function useLibraryImport(options: { onImported?: (summary: ImportSummary) => void } = {}) {
  const { onImported } = options;
  const { showToast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [phase, setPhase] = useState<Phase>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportSummary | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [error, setError] = useState("");
  const [format, setFormat] = useState<ImportSourceFormat | null>(null);
  const [defaultConflict, setDefaultConflict] = useState<ImportConflictStrategy>("skip");
  const [resolutions, setResolutions] = useState<Record<string, ImportItemAction>>({});
  const [enrich, setEnrich] = useState<{ running: boolean; found: number } | null>(null);
  const enrichingRef = useRef(false);
  const onImportedRef = useRef(onImported);
  useEffect(() => {
    onImportedRef.current = onImported;
  }, [onImported]);

  /**
   * Titles from Letterboxd, Goodreads and MyAnimeList arrive without covers.
   * Look them up a few at a time in the background; this keeps going if the
   * dialog is closed, and refreshes the library when it finishes.
   */
  const findCovers = useCallback(async (summary: ImportSummary) => {
    if (enrichingRef.current) return;
    enrichingRef.current = true;
    setEnrich({ running: true, found: 0 });
    let cursor: string | null = null;
    let found = 0;
    try {
      for (let round = 0; round < 2000; round++) {
        const res: { updated: number; nextCursor: string | null; done: boolean } = await apiFetch(
          "/api/media/enrich",
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cursor }) }
        );
        found += res.updated;
        cursor = res.nextCursor;
        setEnrich({ running: true, found });
        if (res.done || !cursor) break;
      }
    } catch {
      // Covers are a nicety; the import itself already succeeded.
    } finally {
      enrichingRef.current = false;
      setEnrich({ running: false, found });
      if (found > 0) {
        showToast(`Found covers for ${plural(found, "imported title")}`, "success");
        onImportedRef.current?.(summary);
      }
    }
  }, [showToast]);

  const reset = useCallback(() => {
    setPhase("idle");
    setFile(null);
    setPreview(null);
    setResult(null);
    setError("");
    setFormat(null);
    setDefaultConflict("skip");
    setResolutions({});
    setEnrich((prev) => (prev?.running ? prev : null));
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const openPicker = useCallback(() => {
    if (inputRef.current) {
      inputRef.current.value = "";
      inputRef.current.click();
    }
  }, []);

  const onFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    if (!chosen) return;
    setResult(null);
    setPreview(null);
    setError("");
    setDefaultConflict("skip");
    setResolutions({});
    setFile(chosen);

    if (chosen.size > MAX_IMPORT_MB * 1024 * 1024) {
      setError(`That file is larger than ${MAX_IMPORT_MB} MB.`);
      setPhase("preview");
      return;
    }

    setPhase("reading");
    try {
      const data = await sendImport(chosen, true);
      setPreview(data.summary);
      setFormat(data.format ?? null);
    } catch (err) {
      setError(getErrorMessage(err, "That file could not be read"));
    }
    setPhase("preview");
  };

  const setItemResolution = useCallback((ref: string, action: ImportItemAction) => {
    setResolutions((prev) => ({ ...prev, [ref]: action }));
  }, []);

  const applyConflictStrategyToAll = useCallback((strategy: ImportConflictStrategy) => {
    setDefaultConflict(strategy);
    setResolutions((prev) => {
      const next: Record<string, ImportItemAction> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (v === "add" || v === "skip") {
          next[k] = v;
        }
      }
      return next;
    });
  }, []);

  const confirm = async () => {
    if (!file || !preview) return;
    setPhase("importing");
    setError("");
    try {
      const data = await sendImport(file, false, { defaultConflict, resolutions });
      setResult(data.summary);
      setPhase("done");
      const updatedCount = data.summary.mediaUpdated ?? 0;
      const parts = [
        data.summary.mediaAdded > 0 ? `${plural(data.summary.mediaAdded, "item")} added` : null,
        updatedCount > 0 ? `${plural(updatedCount, "item")} updated` : null,
      ].filter(Boolean);
      showToast(parts.length > 0 ? `Import complete: ${parts.join(", ")}` : "Import complete", "success");
      onImported?.(data.summary);
      if (data.format && data.format !== "mlocker" && data.summary.mediaAdded > 0) {
        void findCovers(data.summary);
      }
    } catch (err) {
      setError(getErrorMessage(err, "Import failed. Nothing was changed."));
      setPhase("preview");
    }
  };

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept={IMPORT_ACCEPT}
      onChange={onFileChosen}
      style={{ display: "none" }}
      aria-label="Choose a file to import"
    />
  );

  return {
    phase,
    file,
    preview,
    result,
    error,
    format,
    enrich,
    defaultConflict,
    resolutions,
    setItemResolution,
    applyConflictStrategyToAll,
    openPicker,
    confirm,
    reset,
    fileInput,
  };
}

export type LibraryImportState = ReturnType<typeof useLibraryImport>;

const listStyle: React.CSSProperties = {
  margin: 0,
  paddingLeft: "18px",
  fontSize: "0.8rem",
  color: "var(--text-secondary)",
  display: "flex",
  flexDirection: "column",
  gap: "2px",
};

/** Preview / progress / result body shared by the Settings panel and the Library dialog. */
export function LibraryImportBody({
  state,
  doneActions,
}: {
  state: LibraryImportState;
  doneActions?: React.ReactNode;
}) {
  const { phase, file, preview, result, error, format, confirm, reset } = state;

  if (phase === "idle") return null;

  const busy = phase === "reading" || phase === "importing";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {file && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "0.8rem",
            color: "var(--text-main)",
            minWidth: 0,
          }}
        >
          <FileArchive size={14} style={{ flexShrink: 0 }} />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {file.name}
          </span>
          {format && (
            <span style={{ fontSize: "0.72rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
              · {FORMAT_LABELS[format]}
            </span>
          )}
        </div>
      )}

      {phase === "reading" && (
        <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: 0 }}>
          Reading the file…
        </p>
      )}

      {(phase === "preview" || phase === "importing") && preview && (() => {
        const conflicts = preview.conflicts ?? [];
        const newItems = preview.newItems ?? [];
        const conflictUpdatesCount = conflicts.filter((c) => {
          const eff = state.resolutions[c.ref] ?? state.defaultConflict;
          return eff === "merge" || eff === "overwrite";
        }).length;
        const skippedNewCount = newItems.filter((n) => state.resolutions[n.ref] === "skip").length;
        const plannedAdds = Math.max(0, preview.mediaAdded - skippedNewCount);
        const canConfirm =
          hasAnythingToImport(preview) ||
          conflictUpdatesCount > 0 ||
          (state.defaultConflict !== "skip" && (preview.conflictsTruncated ?? 0) > 0);
        const strategyOptions: Array<{ id: ImportConflictStrategy; label: string }> = [
          { id: "skip", label: "Keep existing (Skip)" },
          { id: "merge", label: "Smart merge" },
          { id: "overwrite", label: "Overwrite existing" },
        ];
        const statusLabel = (s: string) => s.replace(/_/g, " ");

        return (
          <>
            <ul style={listStyle}>
              {summaryLines(preview).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "8px",
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid var(--border-subtle)",
                background: "var(--bg-elevated)",
                fontSize: "0.76rem",
                color: "var(--text-secondary)",
              }}
            >
              <strong style={{ color: "var(--status-completed)" }}>+{plannedAdds} new</strong>
              <span>·</span>
              <strong style={{ color: "var(--accent)" }}>~{conflictUpdatesCount} update/merge</strong>
              <span>·</span>
              <span>{skippedNewCount} new skipped</span>
            </div>

            {conflicts.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--text-main)" }}>
                    Conflicts ({conflicts.length}{(preview.conflictsTruncated ?? 0) > 0 ? `+${preview.conflictsTruncated}` : ""})
                  </span>
                  <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                    {strategyOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={busy}
                        onClick={() => state.applyConflictStrategyToAll(opt.id)}
                        className="btn-secondary btn-sm"
                        style={{
                          fontSize: "0.7rem",
                          padding: "3px 8px",
                          borderColor: state.defaultConflict === opt.id ? "var(--accent)" : undefined,
                          color: state.defaultConflict === opt.id ? "var(--accent)" : undefined,
                        }}
                      >
                        All: {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  style={{
                    maxHeight: "230px",
                    overflowY: "auto",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "8px",
                  }}
                >
                  {conflicts.map((c) => {
                    const currentAction =
                      state.resolutions[c.ref] === "skip" ||
                      state.resolutions[c.ref] === "merge" ||
                      state.resolutions[c.ref] === "overwrite"
                        ? state.resolutions[c.ref]
                        : state.defaultConflict;
                    return (
                      <div
                        key={c.ref}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr auto",
                          gap: "8px",
                          padding: "8px 10px",
                          borderBottom: "1px solid var(--border-subtle)",
                          alignItems: "center",
                          fontSize: "0.76rem",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, color: "var(--text-main)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {c.title} <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>({c.mediaType})</span>
                          </div>
                          <div style={{ color: "var(--text-secondary)", fontSize: "0.71rem" }}>
                            Now: {statusLabel(c.existingStatus)} · {c.existingRating ? `★${c.existingRating}` : "—"} · {c.existingProgress}
                          </div>
                          <div style={{ color: "var(--accent)", fontSize: "0.71rem" }}>
                            File: {statusLabel(c.incomingStatus)} · {c.incomingRating ? `★${c.incomingRating}` : "—"} · {c.incomingProgress}
                          </div>
                          <div style={{ color: "var(--text-muted)", fontSize: "0.68rem", marginTop: "2px" }}>
                            Differs: {c.diffFields.join(", ")}
                          </div>
                        </div>
                        <select
                          aria-label={`Conflict action for ${c.title}`}
                          value={currentAction}
                          disabled={busy}
                          onChange={(e) => state.setItemResolution(c.ref, e.target.value as ImportItemAction)}
                          style={{
                            fontSize: "0.74rem",
                            padding: "4px 6px",
                            borderRadius: "6px",
                            border: "1px solid var(--border-subtle)",
                            background: "var(--bg-card)",
                            color: "var(--text-main)",
                          }}
                        >
                          <option value="skip">Skip</option>
                          <option value="merge">Merge</option>
                          <option value="overwrite">Overwrite</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {newItems.length > 0 && (
              <details open={conflicts.length === 0 && newItems.length <= 12} style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--text-main)" }}>
                  New titles ({newItems.length}{(preview.newItemsTruncated ?? 0) > 0 ? `+${preview.newItemsTruncated}` : ""})
                </summary>
                <div
                  style={{
                    maxHeight: "170px",
                    overflowY: "auto",
                    marginTop: "6px",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "8px",
                    padding: "4px 8px",
                  }}
                >
                  {newItems.map((n) => {
                    const checked = state.resolutions[n.ref] !== "skip";
                    return (
                      <label
                        key={n.ref}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          padding: "4px 0",
                          fontSize: "0.75rem",
                          cursor: busy ? "default" : "pointer",
                          borderBottom: "1px solid color-mix(in srgb, var(--border-subtle) 50%, transparent)",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy}
                          onChange={(e) => state.setItemResolution(n.ref, e.target.checked ? "add" : "skip")}
                        />
                        <span style={{ color: "var(--text-main)", fontWeight: 500, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {n.title}
                        </span>
                        <span style={{ color: "var(--text-muted)", fontSize: "0.7rem", whiteSpace: "nowrap" }}>
                          {n.mediaType}{n.year ? ` · ${n.year}` : ""}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </details>
            )}

            {!canConfirm && (
              <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: 0 }}>
                Everything in this file is already in your library with no changes selected.
              </p>
            )}
          </>
        );
      })()}

      {error && (
        <p role="alert" style={{ fontSize: "0.8rem", color: "var(--status-dropped)", margin: 0 }}>
          {error}
        </p>
      )}

      {phase === "done" && result && (
        <>
          <div style={{ color: "var(--status-completed)", fontWeight: 600, fontSize: "0.85rem" }}>
            Import complete
          </div>
          <ul style={listStyle}>
            {summaryLines(result).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {result.problems.length > 0 && (
            <details style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              <summary style={{ cursor: "pointer" }}>Details of skipped records</summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
                {result.problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </details>
          )}
          {state.enrich && (
            <div role="status" style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              {state.enrich.running
                ? `Finding covers for imported titles… ${state.enrich.found > 0 ? `${state.enrich.found} so far. ` : ""}You can close this.`
                : state.enrich.found > 0
                  ? `Found covers for ${plural(state.enrich.found, "title")}.`
                  : "No more covers could be matched. You can add them from each title's page."}
            </div>
          )}
        </>
      )}

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {phase === "done" ? (
          doneActions ?? (
            <button type="button" onClick={reset} className="btn-secondary btn-sm">
              Done
            </button>
          )
        ) : (
          <>
            {preview && (
              <button
                type="button"
                onClick={confirm}
                disabled={
                  busy ||
                  (!hasAnythingToImport(preview) &&
                    !(preview.conflicts ?? []).some((c) => {
                      const eff = state.resolutions[c.ref] ?? state.defaultConflict;
                      return eff === "merge" || eff === "overwrite";
                    }) &&
                    !(state.defaultConflict !== "skip" && (preview.conflictsTruncated ?? 0) > 0))
                }
                className="btn-primary btn-sm"
              >
                {phase === "importing" ? "Importing…" : "Apply Import"}
              </button>
            )}
            {!preview && !busy && (
              <button type="button" onClick={state.openPicker} className="btn-secondary btn-sm">
                <Upload size={13} />
                Choose another file
              </button>
            )}
            <button type="button" onClick={reset} disabled={busy} className="btn-secondary btn-sm">
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Button that opens the file picker for a useLibraryImport() state. */
export function LibraryImportButton({
  state,
  className = "btn-secondary",
  label = "Import",
}: {
  state: LibraryImportState;
  className?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={state.openPicker}
      className={className}
      title="Import an MLocker backup (.zip) or Letterboxd, Goodreads, MyAnimeList, AniList, Trakt, Simkl, Steam, StoryGraph, Hardcover, Backloggd, Netflix, Kindle, CSV/JSON"
    >
      <Upload size={16} />
      {label}
    </button>
  );
}

/**
 * Hidden file input plus the preview/result dialog. Render once per page, outside
 * anything that unmounts when the library changes.
 */
export function LibraryImportDialog({ state }: { state: LibraryImportState }) {
  const busy = state.phase === "reading" || state.phase === "importing";

  return (
    <>
      {state.fileInput}
      <Dialog
        isOpen={state.phase !== "idle"}
        onClose={state.reset}
        disableClose={busy}
        title={state.phase === "done" ? "Library imported" : "Import library"}
        subtitle={
          state.phase === "done"
            ? undefined
            : "Preview new titles, resolve conflicts (Skip / Merge / Overwrite), and confirm before anything is saved."
        }
        maxWidth={state.phase === "preview" && ((state.preview?.conflicts?.length ?? 0) > 0 || (state.preview?.newItems?.length ?? 0) > 0) ? "680px" : "480px"}
      >
        <LibraryImportBody state={state} />
      </Dialog>
    </>
  );
}
