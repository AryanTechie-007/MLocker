"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileArchive, Upload } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

/** Mirrors ImportSummary in src/lib/db/data-transfer.ts (the API response shape). */
export interface ImportSummary {
  dryRun: boolean;
  mediaAdded: number;
  mediaAlreadyPresent: number;
  sourcesAdded: number;
  collectionsAdded: number;
  collectionItemsAdded: number;
  sessionsAdded: number;
  sessionsAlreadyPresent: number;
  preferencesApplied: boolean;
  skippedRecords: number;
  problems: string[];
  sampleTitles: string[];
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
  lines.push(
    `${plural(s.mediaAdded, "library item")} ${s.dryRun ? "will be" : "were"} added` +
      (s.mediaAlreadyPresent > 0
        ? ` (${s.mediaAlreadyPresent} already in your library, left unchanged)`
        : "")
  );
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

const sendImport = (file: File, dryRun: boolean) =>
  apiFetch<{ summary: ImportSummary; format?: ImportSourceFormat }>(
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

  const confirm = async () => {
    if (!file || !preview) return;
    setPhase("importing");
    setError("");
    try {
      const data = await sendImport(file, false);
      setResult(data.summary);
      setPhase("done");
      showToast(`Imported ${plural(data.summary.mediaAdded, "item")}`, "success");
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

  return { phase, file, preview, result, error, format, enrich, openPicker, confirm, reset, fileInput };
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

      {(phase === "preview" || phase === "importing") && preview && (
        <>
          <ul style={listStyle}>
            {summaryLines(preview).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {preview.sampleTitles.length > 0 && (
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
              Includes: {preview.sampleTitles.join(", ")}
              {preview.mediaAdded > preview.sampleTitles.length ? "…" : ""}
            </div>
          )}
          {!hasAnythingToImport(preview) && (
            <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: 0 }}>
              Everything in this file is already in your library.
            </p>
          )}
        </>
      )}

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
                disabled={busy || !hasAnythingToImport(preview)}
                className="btn-primary btn-sm"
              >
                {phase === "importing" ? "Importing…" : "Import"}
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
      title="Import a backup (.zip) or a Letterboxd, Goodreads or MyAnimeList export"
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
            : "Nothing you already have is changed or deleted, and nothing is saved until you click Import."
        }
        maxWidth="460px"
      >
        <LibraryImportBody state={state} />
      </Dialog>
    </>
  );
}
