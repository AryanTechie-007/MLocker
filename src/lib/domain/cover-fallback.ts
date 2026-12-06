/**
 * Choosing a replacement poster when an item's saved poster can't be loaded
 * (for example, the cover host is down). Pure: no framework or network imports.
 *
 * The match is deliberately strict: a wrong cover is worse than no cover, so a
 * candidate must have the same title (ignoring case and punctuation, optionally
 * followed by a subtitle) and, when both sides have a year, a year within one.
 */

export interface CoverTarget {
  title: string;
  year: number | null;
  mediaType: string;
  posterUrl: string | null;
}

export interface CoverCandidate {
  title: string;
  year: number | null;
  mediaType: string;
  posterUrl: string | null;
}

export function normalizeTitle(title: string): string {
  return (title || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Lower-cased hostname of an http(s) URL, or null if it isn't one. */
export function posterHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
}

function sameType(a: string, b: string): boolean {
  const norm = (t: string) => (t === "book" ? "novel" : t);
  return norm(a) === norm(b);
}

/** 0 = exact title, 1 = item title followed by a subtitle, null = not the same work. */
function titleMatchRank(target: string, candidate: string): number | null {
  const t = normalizeTitle(target);
  const c = normalizeTitle(candidate);
  if (!t || !c) return null;
  if (t === c) return 0;
  // "Red Rising" vs "Red Rising: Book 1 of the Red Rising Saga"
  if (c.startsWith(`${t} `) && t.length >= 4) return 1;
  return null;
}

/**
 * The search result that is clearly the same work as `target` and has a usable
 * poster, or null. Candidates whose poster is on the same host as the target's
 * (failing) poster are skipped, since that host is the problem.
 */
export function pickMatchingCandidate<C extends CoverCandidate>(
  target: CoverTarget,
  candidates: C[]
): C | null {
  const failingHost = posterHost(target.posterUrl);
  let best: { candidate: C; score: number } | null = null;

  for (const candidate of candidates) {
    if (!sameType(target.mediaType, candidate.mediaType)) continue;
    const host = posterHost(candidate.posterUrl);
    if (!host || candidate.posterUrl === target.posterUrl) continue;
    if (failingHost && host === failingHost) continue;

    const rank = titleMatchRank(target.title, candidate.title);
    if (rank === null) continue;

    let yearPenalty: number;
    if (target.year && candidate.year) {
      const diff = Math.abs(target.year - candidate.year);
      if (diff > 1) continue;
      yearPenalty = diff;
    } else if (target.year || candidate.year) {
      // Only one side has a year: accept exact titles only.
      if (rank !== 0) continue;
      yearPenalty = 2;
    } else {
      yearPenalty = 1;
    }

    const score = rank * 10 + yearPenalty;
    if (!best || score < best.score) best = { candidate, score };
  }

  return best?.candidate ?? null;
}

/** Best replacement poster URL from search results, or null when nothing clearly matches. */
export function pickReplacementCover(target: CoverTarget, candidates: CoverCandidate[]): string | null {
  return pickMatchingCandidate(target, candidates)?.posterUrl ?? null;
}
