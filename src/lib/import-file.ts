import {
  readArchive,
  extractZipEntries,
  decodeText,
  looksLikeZip,
  looksLikeGzip,
  gunzipLimited,
  ArchiveError,
} from "@/lib/data-archive";
import { ARCHIVE_FILES, parseImportDocuments, type ParsedImport } from "@/lib/domain/data-export";
import {
  ExternalImportError,
  detectTextFormat,
  isLetterboxdZipEntry,
  parseGoodreads,
  parseLetterboxd,
  parseMyAnimeList,
  type ExternalFormat,
  type ExternalImportResult,
} from "@/lib/domain/external-import";
import {
  detectExtendedFormat,
  parseExtendedImport,
  type ExtendedImportFormat,
} from "@/lib/domain/extended-import";

export type ImportSourceFormat = "mlocker" | ExternalFormat | ExtendedImportFormat;

export const UNRECOGNIZED_FILE_MESSAGE =
  "MLocker doesn't recognise this file. Use an MLocker backup (.zip), Letterboxd (.zip/.csv), Goodreads (.csv), MyAnimeList (.xml/.xml.gz), AniList (.json), Trakt (.json), Simkl (.json), Steam (.json/.csv), StoryGraph (.csv), Hardcover (.csv), Backloggd (.csv), Netflix (.csv), Kindle My Clippings (.txt), or generic CSV/JSON.";

function fromExternal(result: ExternalImportResult | ReturnType<typeof parseExtendedImport>): { format: ImportSourceFormat; parsed: ParsedImport } {
  return { format: result.format, parsed: parseImportDocuments(result.docs) };
}

function fromText(text: string, fileName: string) {
  switch (detectTextFormat(text, fileName)) {
    case "goodreads":
      return fromExternal(parseGoodreads(text));
    case "myanimelist":
      return fromExternal(parseMyAnimeList(text));
    case "letterboxd":
      return fromExternal(parseLetterboxd({ [fileName || "watched.csv"]: text }));
    default: {
      const ext = detectExtendedFormat(text, fileName);
      if (ext) return fromExternal(parseExtendedImport(ext, text, fileName));
      throw new ExternalImportError(UNRECOGNIZED_FILE_MESSAGE);
    }
  }
}

/**
 * Works out what kind of export `bytes` is and validates it into the common
 * import shape. Throws ArchiveError / ImportFormatError / ExternalImportError
 * with a user-facing message for anything it can't read.
 */
export function readImportFile(bytes: Uint8Array, fileName = ""): { format: ImportSourceFormat; parsed: ParsedImport } {
  if (bytes.length === 0) throw new ArchiveError("The file is empty.");

  if (looksLikeZip(bytes)) {
    const docs = readArchive(bytes);
    if (docs[ARCHIVE_FILES.manifest] !== undefined) {
      return {
        format: "mlocker",
        parsed: parseImportDocuments({
          manifest: docs[ARCHIVE_FILES.manifest],
          library: docs[ARCHIVE_FILES.library],
          collections: docs[ARCHIVE_FILES.collections],
          sessions: docs[ARCHIVE_FILES.sessions],
          preferences: docs[ARCHIVE_FILES.preferences],
          history: docs[ARCHIVE_FILES.history],
        }),
      };
    }
    const csvs = extractZipEntries(bytes, (path) => (isLetterboxdZipEntry(path) ? path.replace(/\\/g, "/") : null));
    if (csvs.size > 0) {
      const files: Record<string, string> = {};
      for (const [path, data] of csvs) files[path] = decodeText(data);
      return fromExternal(parseLetterboxd(files));
    }
    throw new ExternalImportError(UNRECOGNIZED_FILE_MESSAGE);
  }

  if (looksLikeGzip(bytes)) {
    return fromText(decodeText(gunzipLimited(bytes)), fileName.replace(/\.gz$/i, ""));
  }

  return fromText(decodeText(bytes), fileName);
}
