"use client";

import { useCallback, useState } from "react";
import { apiFetch } from "@/lib/api-client";

// One lookup per item per app session, shared by every card/page showing it.
const lookups = new Map<string, Promise<string | null>>();

function requestReplacementCover(itemId: string): Promise<string | null> {
  let pending = lookups.get(itemId);
  if (!pending) {
    pending = apiFetch<{ posterUrl: string | null; replaced: boolean }>(
      `/api/media/${encodeURIComponent(itemId)}/cover`,
      { method: "POST" }
    )
      .then((res) => (res.replaced ? res.posterUrl : null))
      .catch(() => null);
    lookups.set(itemId, pending);
  }
  return pending;
}

interface PosterState {
  base: string | null; // the posterUrl prop this state belongs to
  src: string | null; // what to show (base, or a replacement)
  failed: boolean; // the current src failed to load
  triedReplacement: boolean;
}

/**
 * Poster source with self-healing: if the saved poster fails to load (e.g. its
 * host is down), ask the server for the same title's cover from another source.
 * The server saves the replacement, so this only happens once per item.
 *
 * Returns `src` (null means show the placeholder) and an `onError` for <Image>.
 */
export function usePosterFallback(itemId: string, posterUrl: string | null) {
  const [state, setState] = useState<PosterState>({
    base: posterUrl,
    src: posterUrl,
    failed: false,
    triedReplacement: false,
  });

  // The item was re-fetched with a different poster: start over with it.
  if (state.base !== posterUrl) {
    setState({ base: posterUrl, src: posterUrl, failed: false, triedReplacement: false });
  }

  const onError = useCallback(() => {
    if (state.triedReplacement) {
      setState((s) => ({ ...s, failed: true }));
      return;
    }
    const base = state.base;
    setState((s) => ({ ...s, failed: true, triedReplacement: true }));
    void requestReplacementCover(itemId).then((url) => {
      if (!url) return;
      setState((s) => (s.base === base ? { ...s, src: url, failed: false } : s));
    });
  }, [itemId, state.base, state.triedReplacement]);

  return { src: state.failed ? null : state.src, onError };
}
