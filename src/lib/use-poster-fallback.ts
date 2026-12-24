"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";

// One lookup per item per app session, shared by every card/page showing it.
const lookups = new Map<string, Promise<string | null>>();

// Simple concurrency cap so scrolling 50 missing posters doesn't flood APIs.
const MAX_CONCURRENT = 4;
let inFlight = 0;
const queue: Array<() => void> = [];

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      inFlight++;
      task()
        .then(resolve, reject)
        .finally(() => {
          inFlight--;
          const next = queue.shift();
          if (next) next();
        });
    };
    if (inFlight < MAX_CONCURRENT) run();
    else queue.push(run);
  });
}

function requestReplacementCover(itemId: string): Promise<string | null> {
  let pending = lookups.get(itemId);
  if (!pending) {
    pending = enqueue(() =>
      apiFetch<{ posterUrl: string | null; replaced: boolean }>(
        `/api/media/${encodeURIComponent(itemId)}/cover`,
        { method: "POST" }
      )
        .then((res) => (res.replaced ? res.posterUrl : null))
        .catch(() => null)
    );
    lookups.set(itemId, pending);
  }
  return pending;
}

function toCachedSrc(raw: string | null): string | null {
  if (!raw) return null;
  if (/^https?:\/\//.test(raw)) {
    return `/api/posters?url=${encodeURIComponent(raw)}`;
  }
  return raw;
}

interface PosterState {
  base: string | null;
  src: string | null;
  failed: boolean;
  triedReplacement: boolean;
  usedDirectFallback: boolean;
}

/**
 * Poster source with offline disk caching AND automatic self-healing:
 * 1. Remote http(s) URLs flow through `/api/posters?url=...` (disk cache in userData/posters).
 * 2. Items stored with `posterUrl: null` automatically ask the server for a cover once per session.
 * 3. If a poster fails to load, falls back once to direct URL (if proxy failed) and then asks the
 *    server for a replacement from another provider (Kitsu, AniList, Jikan, iTunes, TVMaze, Wikipedia, Steam, Open Library).
 */
export function usePosterFallback(itemId: string, posterUrl: string | null) {
  const [state, setState] = useState<PosterState>({
    base: posterUrl,
    src: toCachedSrc(posterUrl),
    failed: false,
    triedReplacement: false,
    usedDirectFallback: false,
  });

  if (state.base !== posterUrl) {
    setState({
      base: posterUrl,
      src: toCachedSrc(posterUrl),
      failed: false,
      triedReplacement: false,
      usedDirectFallback: false,
    });
  }

  // Automatically hunt for a poster once when an item has none saved yet
  useEffect(() => {
    if (posterUrl || !itemId || itemId === "none") return;
    let cancelled = false;
    void requestReplacementCover(itemId).then((url) => {
      if (cancelled || !url) return;
      setState((s) =>
        s.base === null ? { ...s, src: toCachedSrc(url), failed: false, triedReplacement: true } : s
      );
    });
    return () => {
      cancelled = true;
    };
  }, [itemId, posterUrl]);

  const onError = useCallback(() => {
    if (
      state.base &&
      /^https?:\/\//.test(state.base) &&
      !state.usedDirectFallback &&
      state.src?.startsWith("/api/posters")
    ) {
      setState((s) => ({ ...s, src: s.base, usedDirectFallback: true, failed: false }));
      return;
    }

    if (state.triedReplacement) {
      setState((s) => ({ ...s, failed: true }));
      return;
    }

    const base = state.base;
    setState((s) => ({ ...s, failed: true, triedReplacement: true }));
    void requestReplacementCover(itemId).then((url) => {
      if (!url) return;
      setState((s) =>
        s.base === base ? { ...s, src: toCachedSrc(url), failed: false, usedDirectFallback: false } : s
      );
    });
  }, [itemId, state.base, state.src, state.triedReplacement, state.usedDirectFallback]);

  return { src: state.failed ? null : state.src, onError };
}
