"use client";

import { useRef, useState } from "react";
import { Download, Upload, FileArchive } from "lucide-react";
import { useToast } from "@/components/Toast";
import { apiFetch, getErrorMessage } from "@/lib/api-client";

interface ImportSummary {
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

const MAX_IMPORT_MB = 25;

const boxStyle: React.CSSProperties = {
  padding: "12px",
  borderRadius: "var(--radius-control)",
  background: "var(--bg-subtle)",
  border: "1px solid var(--border-subtle)",
};

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function filenameFromDisposition(header: string | null): string | null {
  const match = header?.match(/filename="?([^";]+)"?/i);
  return match ? match[1] : null;
}

export default function DataBackupPanel() {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportSummary | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [importError, setImportError] = useState<string>("");

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await fetch("/api/data/export", { headers: { Accept: "application/zip" } });
      if (!res.ok) {
        let message = `Export failed (${res.status})`;
        try {
          const body = (await res.json()) as { error?: string };
          if (body?.error) message = body.error;
        } catch {
          // non-JSON error body
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const filename =
        filenameFromDisposition(res.headers.get("Content-Disposition")) ?? "mlocker-export.zip";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast("Library exported", "success");
    } catch (err) {
      showToast(getErrorMessage(err, "Export failed"), "error");
    } finally {
      setExporting(false);
    }
  };

  const sendImport = (file: File, dryRun: boolean) =>
    apiFetch<{ summary: ImportSummary }>(`/api/data/import${dryRun ? "?dryRun=1" : ""}`, {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/zip" },
    });

  const resetImport = () => {
    setPendingFile(null);
    setPreview(null);
    setImportError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setResult(null);
    setImportError("");
    setPreview(null);
    if (!file) return;

    if (file.size > MAX_IMPORT_MB * 1024 * 1024) {
      setImportError(`That file is larger than ${MAX_IMPORT_MB} MB.`);
      return;
    }

    setPendingFile(file);
    setImporting(true);
    try {
      const data = await sendImport(file, true);
      setPreview(data.summary);
    } catch (err) {
      setImportError(getErrorMessage(err, "That file could not be read"));
      setPendingFile(null);
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingFile) return;
    setImporting(true);
    try {
      const data = await sendImport(pendingFile, false);
      setResult(data.summary);
      showToast(`Imported ${plural(data.summary.mediaAdded, "item")}`, "success");
      resetImport();
    } catch (err) {
      setImportError(getErrorMessage(err, "Import failed. Nothing was changed."));
    } finally {
      setImporting(false);
    }
  };

  const summaryLines = (s: ImportSummary) => {
    const lines: string[] = [];
    lines.push(
      `${plural(s.mediaAdded, "library item")} ${s.dryRun ? "will be" : "were"} added` +
        (s.mediaAlreadyPresent > 0 ? ` (${s.mediaAlreadyPresent} already in your library, left unchanged)` : "")
    );
    if (s.sourcesAdded) lines.push(`${plural(s.sourcesAdded, "link")}`);
    if (s.collectionsAdded || s.collectionItemsAdded) {
      lines.push(
        `${plural(s.collectionsAdded, "new collection")}, ${plural(s.collectionItemsAdded, "collection entry")}`
      );
    }
    if (s.sessionsAdded || s.sessionsAlreadyPresent) {
      lines.push(
        `${plural(s.sessionsAdded, "session")}` +
          (s.sessionsAlreadyPresent ? ` (${s.sessionsAlreadyPresent} already present)` : "")
      );
    }
    if (s.preferencesApplied) lines.push("Tracking preferences");
    if (s.skippedRecords) lines.push(`${plural(s.skippedRecords, "record")} skipped as invalid`);
    return lines;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={boxStyle}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
          Export library
        </div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "2px 0 10px" }}>
          Download everything (items, links, collections, sessions) as a .zip. It includes a
          spreadsheet you can open without MLocker. Keep it somewhere private; it isn&apos;t encrypted.
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className="btn-secondary btn-sm"
        >
          <Download size={13} />
          {exporting ? "Preparing…" : "Export as .zip"}
        </button>
      </div>

      <div style={boxStyle}>
        <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--text-main)" }}>
          Import library
        </div>
        <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "2px 0 10px" }}>
          Add items from an MLocker export to this account. Nothing you already have is changed or
          deleted, and importing the same file twice won&apos;t create duplicates.
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip"
          onChange={handleFileChosen}
          style={{ display: "none" }}
          aria-label="Choose an MLocker export .zip file"
        />

        {!preview && (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="btn-secondary btn-sm"
          >
            <Upload size={13} />
            {importing ? "Reading file…" : "Choose .zip file"}
          </button>
        )}

        {preview && pendingFile && (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "0.8rem",
                color: "var(--text-main)",
              }}
            >
              <FileArchive size={14} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {pendingFile.name}
              </span>
            </div>
            <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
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
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={importing || (preview.mediaAdded === 0 && preview.sessionsAdded === 0 && preview.collectionItemsAdded === 0 && preview.sourcesAdded === 0)}
                className="btn-primary btn-sm"
              >
                {importing ? "Importing…" : "Import"}
              </button>
              <button
                type="button"
                onClick={resetImport}
                disabled={importing}
                className="btn-secondary btn-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {importError && (
          <p role="alert" style={{ fontSize: "0.78rem", color: "var(--status-dropped)", marginTop: "8px" }}>
            {importError}
          </p>
        )}

        {result && (
          <div style={{ marginTop: "8px", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            <div style={{ color: "var(--status-completed)", fontWeight: 600 }}>Import complete</div>
            <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
              {summaryLines(result).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {result.mediaAdded > 0 && (
              <button
                type="button"
                // Full reload on purpose so every page re-fetches the newly imported items.
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                onClick={() => window.location.assign("/library")}
                className="btn-secondary btn-sm"
                style={{ marginTop: "8px" }}
              >
                Open library
              </button>
            )}
            {result.problems.length > 0 && (
              <details style={{ marginTop: "4px" }}>
                <summary style={{ cursor: "pointer" }}>Details of skipped records</summary>
                <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
                  {result.problems.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
