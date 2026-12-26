/**
 * Which of the user's registered sources (if any) a tab URL belongs to.
 * Pure functions: no Chrome APIs, so they are unit-tested from the main repo.
 *
 * Privacy: only the URL's host/path and (for already-approved domains) tab
 * title are compared, in the extension. A URL that matches nothing is never
 * stored or sent anywhere.
 */

/** Lower-case host without a leading "www.", for http(s) URLs only. */
export function hostOf(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const parts = parsed.hostname.toLowerCase().replace(/\.+$/, "").split(".");
  while (parts.length > 2 && parts[0] === "www") parts.shift();
  return parts.join(".") || null;
}

/** True when `host` is `domain` or one of its subdomains. */
export function domainMatches(host, domain) {
  if (!host || !domain) return false;
  return host === domain || host.endsWith(`.${domain}`);
}

function pathOf(url) {
  try {
    return new URL(url).pathname.replace(/\/+$/, "") || "/";
  } catch {
    return "/";
  }
}

const CHAPTER_TAIL_RE =
  /^(?:(?:ch(?:apter)?|ep(?:isode)?|vol(?:ume)?|part|issue)[-_.\s]*\d+(?:[._-]\d+)*|\d+(?:[._-]\d+)*)$/i;

/**
 * If a URL ends in a chapter/episode segment under a multi-segment series
 * path (e.g. "/manga/sora-no-otoshimono/chapter-1"), returns the series parent
 * path ("/manga/sora-no-otoshimono"). Single-segment parents like "/title"
 * are intentionally ignored so distinct items ("/title/1", "/title/2") don't collide.
 */
function seriesParentPath(pathname) {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 3) return null;
  const tail = segments[segments.length - 1];
  if (!CHAPTER_TAIL_RE.test(tail)) return null;
  return `/${segments.slice(0, -1).join("/")}`;
}

/** Normalizes text for boundary-safe title matching (supports Unicode letters/digits). */
export function normalizeTitleText(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function titleMatchesTab(candidateTitle, normalizedTabTitle) {
  if (!normalizedTabTitle) return 0;
  const norm = normalizeTitleText(candidateTitle);
  if (!norm) return 0;
  // Require at least 2 characters unless the tab title equals the title exactly,
  // and avoid matching pure short numbers like "1" inside unrelated titles.
  if (norm === normalizedTabTitle) return norm.length;
  if (norm.length < 2 || /^\d+$/.test(norm)) return 0;
  const paddedTab = ` ${normalizedTabTitle} `;
  if (!paddedTab.includes(` ${norm} `)) return 0;
  return norm.length;
}

/** True unless a title is explicitly completed or dropped. */
export function isTrackableItem(item) {
  if (!item || typeof item !== "object") return false;
  return item.status !== "completed" && item.status !== "dropped";
}

/**
 * Picks the best matching library title for an active tab's title (used both
 * to disambiguate multiple sources on one site and to pre-select a title when
 * linking a new tab).
 */
export function matchTitleInList(tabTitle, items) {
  const normalizedTab = normalizeTitleText(tabTitle);
  if (!normalizedTab) return null;

  let bestLength = 0;
  const winners = new Map();
  for (const item of items) {
    if (!isTrackableItem(item)) continue;
    const score = titleMatchesTab(item.title, normalizedTab);
    if (score <= 0) continue;
    if (score > bestLength) {
      bestLength = score;
      winners.clear();
      winners.set(item.userMediaId, item);
    } else if (score === bestLength) {
      winners.set(item.userMediaId, item);
    }
  }
  return winners.size === 1 ? [...winners.values()][0] : null;
}

/**
 * Picks the title a tab is on.
 *
 * @param {string} url the tab's URL
 * @param {{ sourceId: string, userMediaId: string, title: string, url: string, domain: string }[]} sources
 * @param {Record<string, string>} choices userMediaId the user picked per domain
 * @param {string} [tabTitle] browser tab title (available only on approved domains)
 * @returns {null | { kind: "match", source: object } | { kind: "ambiguous", domain: string, options: object[] }}
 */
export function pickSource(url, sources, choices = {}, tabTitle = "") {
  const host = hostOf(url);
  if (!host) return null;
  const candidates = sources.filter((s) => isTrackableItem(s) && domainMatches(host, s.domain));
  if (candidates.length === 0) return null;

  const titles = new Map();
  for (const s of candidates) if (!titles.has(s.userMediaId)) titles.set(s.userMediaId, s);
  if (titles.size === 1) return { kind: "match", source: candidates[0] };

  // 1. Exact saved link or deeper path under the saved link ("/title/80057281/...").
  const tabPath = pathOf(url);
  const byPath = candidates.filter((s) => {
    const p = pathOf(s.url);
    return p !== "/" && (tabPath === p || tabPath.startsWith(`${p}/`));
  });
  const pathTitles = new Set(byPath.map((s) => s.userMediaId));
  if (pathTitles.size === 1) return { kind: "match", source: byPath[0] };

  // 2. Sibling chapter/episode under the same multi-segment series path
  //    (e.g. saved "/manga/sora-no-otoshimono/chapter-1", now on ".../chapter-2").
  const tabSeriesParent = seriesParentPath(tabPath);
  if (tabSeriesParent) {
    const bySeries = candidates.filter((s) => seriesParentPath(pathOf(s.url)) === tabSeriesParent);
    const seriesTitles = new Set(bySeries.map((s) => s.userMediaId));
    if (seriesTitles.size === 1) return { kind: "match", source: bySeries[0] };
  }

  // 3. Browser tab title matches a saved title on this site (handles sites with
  //    opaque per-chapter/episode URLs like MangaDex "/chapter/<uuid>").
  const byTitle = matchTitleInList(tabTitle, candidates);
  if (byTitle) return { kind: "match", source: byTitle };

  // 4. Explicit user choice for this domain from the popup.
  const domain = candidates[0].domain;
  const chosen = choices[domain];
  if (chosen && titles.has(chosen)) return { kind: "match", source: titles.get(chosen) };

  return { kind: "ambiguous", domain, options: [...titles.values()] };
}

/**
 * Host permission patterns for the registered domains: the extension asks
 * for access to exactly these sites and nothing else.
 */
export function originPatterns(sources) {
  const out = new Set();
  for (const s of sources) {
    if (!isTrackableItem(s)) continue;
    const d = (s.domain || "").toLowerCase();
    if (!d || !/^[a-z0-9.-]+$/.test(d) || !d.includes(".")) continue;
    out.add(`*://${d}/*`);
    out.add(`*://*.${d}/*`);
  }
  return [...out].sort();
}

/** Normalises what the user typed as the Media Locker address. */
export function normalizeServerUrl(input) {
  let value = String(input || "").trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  // Plain http only for this computer; anything remote must be https.
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol === "http:" && !local) return null;
  return parsed.origin;
}
