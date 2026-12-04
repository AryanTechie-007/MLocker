/**
 * Builds a direct search/watch link on a streaming service's own website for a title.
 * Provider-agnostic: works with provider names from any metadata source.
 */
export function getDirectStreamingUrl(providerName: string, title: string): string {
  const cleanTitle = encodeURIComponent(title.trim());
  const lower = (providerName || "").toLowerCase();

  // Anime / Asian streaming
  if (lower.includes("crunchyroll")) {
    return `https://www.crunchyroll.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("hidive")) {
    return `https://www.hidive.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("viki")) {
    return `https://www.viki.com/search?q=${cleanTitle}`;
  }

  // Major global streaming
  if (lower.includes("netflix")) {
    return `https://www.netflix.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("prime") || lower.includes("amazon")) {
    return `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${cleanTitle}`;
  }
  if (lower.includes("hotstar")) {
    return `https://www.hotstar.com/in/explore?search_query=${cleanTitle}`;
  }
  if (lower.includes("disney")) {
    return `https://www.disneyplus.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("max") || lower.includes("hbo")) {
    return `https://play.max.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("apple") || lower.includes("itunes")) {
    return `https://tv.apple.com/search?term=${cleanTitle}`;
  }
  if (lower.includes("hulu")) {
    return `https://www.hulu.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("paramount")) {
    return `https://www.paramountplus.com/search/?q=${cleanTitle}`;
  }
  if (lower.includes("peacock")) {
    return `https://www.peacocktv.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("youtube")) {
    return `https://www.youtube.com/results?search_query=${cleanTitle}+full+movie`;
  }
  if (lower.includes("google play") || lower.includes("google tv")) {
    return `https://play.google.com/store/search?q=${cleanTitle}&c=movies`;
  }
  if (lower.includes("tubi")) {
    return `https://tubitv.com/search/${cleanTitle}`;
  }
  if (lower.includes("pluto")) {
    return `https://pluto.tv/search/details?q=${cleanTitle}`;
  }
  if (lower.includes("jiocinema")) {
    return `https://www.jiocinema.com/search/${cleanTitle}`;
  }
  if (lower.includes("sony") || lower.includes("liv")) {
    return `https://www.sonyliv.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("zee5")) {
    return `https://www.zee5.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("discovery")) {
    return `https://www.discoveryplus.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("starz")) {
    return `https://www.starz.com/us/en/search?q=${cleanTitle}`;
  }
  if (lower.includes("mubi")) {
    return `https://mubi.com/search/films?query=${cleanTitle}`;
  }
  if (lower.includes("criterion")) {
    return `https://www.criterionchannel.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("iplayer") || lower.includes("bbc")) {
    return `https://www.bbc.co.uk/iplayer/search?q=${cleanTitle}`;
  }
  if (lower.includes("itvx")) {
    return `https://www.itv.com/watch/search?q=${cleanTitle}`;
  }
  if (lower.includes("channel 4")) {
    return `https://www.channel4.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("shudder")) {
    return `https://www.shudder.com/search?q=${cleanTitle}`;
  }
  if (lower.includes("vudu") || lower.includes("fandango")) {
    return `https://www.vudu.com/content/movies/search?minYear=0&searchString=${cleanTitle}`;
  }

  // Fallback to Google direct watch query
  return `https://www.google.com/search?q=watch+${cleanTitle}+on+${encodeURIComponent(providerName)}`;
}

