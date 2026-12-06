"use client";

import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { useToast } from "@/components/Toast";
import { getErrorMessage } from "@/lib/api-client";
import { LibraryImportBody, useLibraryImport } from "@/components/LibraryImport";

const boxStyle: React.CSSProperties = {
  padding: "12px",
  borderRadius: "var(--radius-control)",
  background: "var(--bg-subtle)",
  border: "1px solid var(--border-subtle)",
};

function filenameFromDisposition(header: string | null): string | null {
  const match = header?.match(/filename="?([^";]+)"?/i);
  return match ? match[1] : null;
}

export default function DataBackupPanel() {
  const { showToast } = useToast();
  const [exporting, setExporting] = useState(false);
  const importState = useLibraryImport();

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
          Add items from an MLocker backup, or bring your history over from Letterboxd (export
          .zip or .csv), Goodreads (library .csv) or MyAnimeList (list .xml or .xml.gz). Nothing you
          already have is changed or deleted, and importing the same file twice won&apos;t create
          duplicates. You can also do this from My Library.
        </div>

        {importState.fileInput}

        {importState.phase === "idle" ? (
          <button type="button" onClick={importState.openPicker} className="btn-secondary btn-sm">
            <Upload size={13} />
            Choose file
          </button>
        ) : (
          <LibraryImportBody
            state={importState}
            doneActions={
              <>
                {(importState.result?.mediaAdded ?? 0) > 0 && (
                  <button
                    type="button"
                    // Full reload on purpose so every page re-fetches the newly imported items.
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                    onClick={() => window.location.assign("/library")}
                    className="btn-primary btn-sm"
                  >
                    Open library
                  </button>
                )}
                <button type="button" onClick={importState.reset} className="btn-secondary btn-sm">
                  Done
                </button>
              </>
            }
          />
        )}
      </div>
    </div>
  );
}
