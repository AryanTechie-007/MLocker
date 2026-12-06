/**
 * Which of the user's registered sources (if any) a tab URL belongs to.
 * Pure functions: no Chrome APIs, so they are unit-tested from the main repo.
 *
 * Privacy: only the URL's host and path are compared, in the extension. A
 * URL that matches nothing is never stored or sent anywhere.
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

/**
 * Picks the title a tab is on.
 *
 * @param {string} url the tab's URL
 * @param {{ sourceId: string, userMediaId: string, title: string, url: string, domain: string }[]} sources
 * @param {Record<string, string>} choices userMediaId the user picked per domain
 * @returns {null | { kind: "match", source: object } | { kind: "ambiguous", domain: string, options: object[] }}
 */
export function pickSource(url, sources, choices = {}) {
  const host = hostOf(url);
  if (!host) return null;
  const candidates = sources.filter((s) => domainMatches(host, s.domain));
  if (candidates.length === 0) return null;

  const titles = new Map();
  for (const s of candidates) if (!titles.has(s.userMediaId)) titles.set(s.userMediaId, s);
  if (titles.size === 1) return { kind: "match", source: candidates[0] };

  // A saved link deeper than the home page ("/title/80057281") that the tab is under.
  const tabPath = pathOf(url);
  const byPath = candidates.filter((s) => {
    const p = pathOf(s.url);
    return p !== "/" && (tabPath === p || tabPath.startsWith(`${p}/`));
  });
  const pathTitles = new Set(byPath.map((s) => s.userMediaId));
  if (pathTitles.size === 1) return { kind: "match", source: byPath[0] };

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
