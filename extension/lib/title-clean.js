/**
 * Pure privacy-safe heuristics for guessing title and media category from
 * the active tab's title and URL (activeTab permission only — zero DOM scraping).
 */

const SITE_SUFFIX_RE =
  /\s*(?:[-|—–•·]\s*(?:watch(?:\s+on)?|read(?:\s+on)?|stream(?:\s+on)?|netflix|crunchyroll|hulu|disney\+?|max|prime video|amazon|hidive|funimation|mangadex|webtoon|royal road|goodreads|letterboxd|imdb|tmdb|anilist|myanimelist|steam|youtube|twitch|wikipedia|store|online|free|hd|4k).*)$/i;

const LEADING_VERB_RE = /^(?:watch|read|stream|play)\s+/i;
const TRAILING_EPISODE_RE = /\s*(?:[-–—:|]\s*)?(?:season\s*\d+|s\d+\s*e\d+|ep(?:isode)?\.?\s*\d+|ch(?:apter)?\.?\s*\d+(?:\.\d+)?|vol(?:ume)?\.?\s*\d+)\b.*$/i;
const ONLINE_NOISE_RE = /\s+(?:online\s+free|english\s+sub(?:bed)?|english\s+dub(?:bed)?|sub\s*\/\s*dub|hd\s+free)$/i;

export function guessTitleFromTab(tabTitle, domain = "") {
  let clean = String(tabTitle || "").trim();
  if (!clean) return "";

  clean = clean.replace(LEADING_VERB_RE, "");
  clean = clean.replace(SITE_SUFFIX_RE, "");
  clean = clean.replace(TRAILING_EPISODE_RE, "");
  clean = clean.replace(ONLINE_NOISE_RE, "");

  if (domain) {
    const bare = domain.replace(/^www\./i, "").split(".")[0];
    if (bare && bare.length >= 3) {
      const domRe = new RegExp(`\\s*[-|—–•·]\\s*${bare.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}.*$`, "i");
      clean = clean.replace(domRe, "");
    }
  }

  clean = clean.replace(/\(\d{4}\)\s*$/, "").trim();
  return clean.slice(0, 200);
}

export function guessMediaTypeFromTab(url, tabTitle = "") {
  const hay = `${String(url || "").toLowerCase()} ${String(tabTitle || "").toLowerCase()}`;
  if (/crunchyroll|hidive|anilist|myanimelist|hianime|aniwave|9anime|anime/.test(hay)) return "anime";
  if (/mangadex|webtoon|viz\.com\/shonenjump|mangaplus|manga/.test(hay)) return "manga";
  if (/goodreads|storygraph|royalroad|openlibrary|archiveofourown|wattpad|novel|book/.test(hay)) return "novel";
  if (/store\.steampowered|itch\.io|gog\.com|epicgames|backloggd|igdb/.test(hay)) return "game";
  if (/\b(?:season\s*\d+|s\d+\s*e\d+|ep(?:isode)?\.?\s*\d+|tv\s+series|show)\b/.test(hay)) return "tv";
  return "movie";
}
