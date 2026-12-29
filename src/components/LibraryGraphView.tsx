"use client";

import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Maximize2,
  Minimize2,
  Network,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Scan,
  Search,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  computeGraphLayout,
  computeGraphWorldSize,
  type GraphEdge,
  type GraphNode,
  type GraphNodeType,
  type GraphPoint,
  type GraphStats,
} from "@/lib/domain/library-graph";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";

interface GraphApiResponse {
  graph: { nodes: GraphNode[]; edges: GraphEdge[] };
  stats: GraphStats;
}

type SpacingMode = "cozy" | "airy" | "vast";
type LabelMode = "auto" | "hover" | "all";

interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

const NODE_META: Record<
  GraphNodeType,
  { label: string; color: string; bg: string }
> = {
  media: { label: "Titles", color: "#fbbf24", bg: "#1a1f2e" },
  franchise: { label: "Franchises", color: "#a78bfa", bg: "#1f1533" },
  collection: { label: "Collections", color: "#34d399", bg: "#0f2722" },
  smart_collection: { label: "Smart Lists", color: "#2dd4bf", bg: "#0e2629" },
  genre: { label: "Genres", color: "#60a5fa", bg: "#101f36" },
  tag: { label: "Tags", color: "#f59e0b", bg: "#291e0c" },
  journal: { label: "Journal", color: "#f472b6", bg: "#2b1322" },
  release: { label: "Releases", color: "#fb923c", bg: "#2b190d" },
};

const STATUS_RING: Record<string, string> = {
  completed: "#34d399",
  in_progress: "#fbbf24",
  plan_to_consume: "#60a5fa",
  on_hold: "#a78bfa",
  dropped: "#f87171",
};

const ALL_LAYER_TYPES: GraphNodeType[] = [
  "media",
  "franchise",
  "collection",
  "genre",
  "tag",
  "journal",
  "release",
];

const MEDIA_FILTER_OPTIONS = [
  { value: "", label: "All Categories" },
  { value: "anime", label: "Anime" },
  { value: "movie", label: "Movies" },
  { value: "tv", label: "TV Shows" },
  { value: "manga", label: "Manga" },
  { value: "game", label: "Games" },
  { value: "novel", label: "Books / Novels" },
];

const SPACING_MULTIPLIER: Record<SpacingMode, number> = {
  cozy: 0.78,
  airy: 1.08,
  vast: 1.42,
};

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 2.6;
const MEDIA_CARD_W = 52;
const MEDIA_CARD_H = 74;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

function toCachedPosterSrc(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (/^https?:\/\//.test(raw)) return `/api/posters?url=${encodeURIComponent(raw)}`;
  if (raw.startsWith("/")) return raw;
  return null;
}

function getInitials(label: string): string {
  const words = label
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(the|a|an)$/i.test(w));
  const picks = (words.length > 0 ? words : label.trim().split(/\s+/)).slice(0, 2);
  return picks.map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
}

function computeFitCamera(
  positions: Record<string, GraphPoint>,
  nodes: readonly GraphNode[],
  viewW: number,
  viewH: number,
  topInset = 24
): CameraState {
  if (nodes.length === 0 || viewW <= 0 || viewH <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const p = positions[node.id];
    if (!p) continue;
    const hw = node.type === "media" ? 48 : 88;
    const hh = node.type === "media" ? 64 : 28;
    if (p.x - hw < minX) minX = p.x - hw;
    if (p.x + hw > maxX) maxX = p.x + hw;
    if (p.y - hh < minY) minY = p.y - hh;
    if (p.y + hh > maxY) maxY = p.y + hh;
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, zoom: 1 };

  const padX = Math.max(28, Math.min(72, viewW * 0.06));
  const padBottom = Math.max(46, Math.min(72, viewH * 0.07));
  const padTop = Math.max(topInset, Math.min(132, topInset + 16));
  const availW = Math.max(120, viewW - padX * 2);
  const availH = Math.max(120, viewH - padTop - padBottom);
  const spanW = Math.max(120, maxX - minX);
  const spanH = Math.max(120, maxY - minY);
  const zoom = clampZoom(Math.min(1.25, availW / spanW, availH / spanH));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const centerY = padTop + availH / 2;
  return {
    x: viewW / 2 - midX * zoom,
    y: centerY - midY * zoom,
    zoom,
  };
}

interface HubNodeProps {
  node: GraphNode;
  x: number;
  y: number;
  isSelected: boolean;
  isFocused: boolean;
  isNeighbor: boolean;
  hasFocus: boolean;
  onEnter: (id: string) => void;
  onLeave: (id: string) => void;
  onSelect: (id: string) => void;
  onFocusZoom: (id: string) => void;
}

const GraphHubNode = memo(function GraphHubNode({
  node,
  x,
  y,
  isSelected,
  isFocused,
  isNeighbor,
  hasFocus,
  onEnter,
  onLeave,
  onSelect,
  onFocusZoom,
}: HubNodeProps) {
  const meta = NODE_META[node.type];
  const dimmed = hasFocus && !isNeighbor;
  const label = node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label;
  const major = node.type === "franchise" || node.type === "collection";

  return (
    <button
      type="button"
      data-node-id={node.id}
      data-focused={isFocused ? "true" : "false"}
      data-neighbor={isNeighbor && hasFocus ? "true" : "false"}
      className={`mlg-node mlg-hub${major ? " mlg-hub-major" : ""}${isSelected ? " mlg-selected" : ""}${dimmed ? " mlg-dimmed" : ""}`}
      style={{
        transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`,
        backgroundColor: meta.bg,
        borderColor: meta.color,
        zIndex: isFocused ? 40 : isNeighbor && hasFocus ? 25 : 12,
      }}
      onPointerEnter={() => onEnter(node.id)}
      onPointerLeave={() => onLeave(node.id)}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(node.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onFocusZoom(node.id);
      }}
      title={node.label}
    >
      <span className="mlg-hub-dot" style={{ backgroundColor: meta.color }} />
      <span className="mlg-hub-text">{label}</span>
    </button>
  );
});

interface MediaNodeProps {
  node: GraphNode;
  x: number;
  y: number;
  posterSrc: string | null;
  isSelected: boolean;
  isFocused: boolean;
  isNeighbor: boolean;
  hasFocus: boolean;
  onPosterError: (node: GraphNode) => void;
  onEnter: (id: string) => void;
  onLeave: (id: string) => void;
  onSelect: (id: string) => void;
  onFocusZoom: (id: string) => void;
}

const GraphMediaNode = memo(function GraphMediaNode({
  node,
  x,
  y,
  posterSrc,
  isSelected,
  isFocused,
  isNeighbor,
  hasFocus,
  onPosterError,
  onEnter,
  onLeave,
  onSelect,
  onFocusZoom,
}: MediaNodeProps) {
  const dimmed = hasFocus && !isNeighbor;
  const ringColor = isSelected
    ? "#fbbf24"
    : (node.status && STATUS_RING[node.status]) || NODE_META.media.color;
  const shortLabel = node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label;

  return (
    <button
      type="button"
      data-node-id={node.id}
      data-focused={isFocused ? "true" : "false"}
      data-neighbor={isNeighbor && hasFocus ? "true" : "false"}
      className={`mlg-node mlg-media${isSelected ? " mlg-selected" : ""}${isFocused ? " mlg-focused" : ""}${dimmed ? " mlg-dimmed" : ""}`}
      style={{
        transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`,
        zIndex: isFocused ? 50 : isNeighbor && hasFocus ? 28 : 10,
      }}
      onPointerEnter={() => onEnter(node.id)}
      onPointerLeave={() => onLeave(node.id)}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(node.id);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onFocusZoom(node.id);
      }}
      title={node.label}
    >
      <span
        className="mlg-poster-frame"
        style={{
          width: `${MEDIA_CARD_W}px`,
          height: `${MEDIA_CARD_H}px`,
          borderColor: ringColor,
          boxShadow: isFocused ? `0 0 0 3px ${ringColor}55, 0 12px 26px rgba(0,0,0,0.75)` : "0 6px 16px rgba(0,0,0,0.55)",
        }}
      >
        {posterSrc ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={posterSrc}
            alt={node.label}
            width={MEDIA_CARD_W}
            height={MEDIA_CARD_H}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="mlg-poster-img"
            onError={() => onPosterError(node)}
          />
        ) : (
          <span className="mlg-poster-fallback">{getInitials(node.label)}</span>
        )}
      </span>
      <span className="mlg-media-label">{shortLabel}</span>
    </button>
  );
});

export default function LibraryGraphView() {
  const [enabledLayers, setEnabledLayers] = useState<GraphNodeType[]>([
    "media",
    "franchise",
    "collection",
    "genre",
    "journal",
    "release",
  ]);
  const [mediaType, setMediaType] = useState("");
  const [query, setQuery] = useState("");
  const [maxNodes, setMaxNodes] = useState(60);
  const [spacingMode, setSpacingMode] = useState<SpacingMode>("airy");
  const [labelMode, setLabelMode] = useState<LabelMode>("auto");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [hudHeight, setHudHeight] = useState(104);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [brokenPosters, setBrokenPosters] = useState<Record<string, "direct" | "hidden">>({});

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const zoomTextRef = useRef<HTMLSpanElement | null>(null);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<CameraState>({ x: 0, y: 0, zoom: 1 });
  const rafRef = useRef<number | null>(null);
  const animRafRef = useRef<number | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number; midX: number; midY: number; camX: number; camY: number } | null>(null);
  const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const apiUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set("nodeTypes", enabledLayers.join(","));
    params.set("maxNodes", String(maxNodes));
    if (mediaType) params.set("mediaType", mediaType);
    if (query.trim()) params.set("q", query.trim());
    return `/api/graph?${params.toString()}`;
  }, [enabledLayers, mediaType, query, maxNodes]);

  const { data, loading, error } = useApi<GraphApiResponse>(
    (signal) => apiFetch(apiUrl, { signal }),
    [apiUrl]
  );

  const nodes = useMemo(() => data?.graph.nodes ?? [], [data]);
  const edges = useMemo(() => data?.graph.edges ?? [], [data]);
  const stats = data?.stats;

  const spacingMultiplier = SPACING_MULTIPLIER[spacingMode];

  const worldSize = useMemo(
    () => computeGraphWorldSize(nodes.length, spacingMultiplier),
    [nodes.length, spacingMultiplier]
  );

  const positions = useMemo(
    () => computeGraphLayout(nodes, edges, worldSize.width, worldSize.height, 48, spacingMultiplier),
    [nodes, edges, worldSize.width, worldSize.height, spacingMultiplier]
  );

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Single batched SVG path for all resting edges (1 DOM element instead of 250+)
  const baseEdgePath = useMemo(() => {
    const parts: string[] = [];
    for (const edge of edges) {
      const p1 = positions[edge.source];
      const p2 = positions[edge.target];
      if (!p1 || !p2) continue;
      parts.push(`M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}L${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`);
    }
    return parts.join("");
  }, [edges, positions]);

  const hubNodes = useMemo(() => nodes.filter((n) => n.type !== "media"), [nodes]);
  const mediaNodes = useMemo(() => nodes.filter((n) => n.type === "media"), [nodes]);

  // Precompute adjacency lookup once per graph change
  const adjacency = useMemo(() => {
    const map = new Map<string, { node: GraphNode; edge: GraphEdge }[]>();
    for (const edge of edges) {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (!src || !dst) continue;
      let sList = map.get(src.id);
      if (!sList) {
        sList = [];
        map.set(src.id, sList);
      }
      sList.push({ node: dst, edge });
      let dList = map.get(dst.id);
      if (!dList) {
        dList = [];
        map.set(dst.id, dList);
      }
      dList.push({ node: src, edge });
    }
    return map;
  }, [edges, nodeById]);

  const activeSelectedId = selectedId && nodeById.has(selectedId) ? selectedId : null;
  const activeHoveredId = hoveredId && nodeById.has(hoveredId) ? hoveredId : null;
  const selectedNode = activeSelectedId ? nodeById.get(activeSelectedId) ?? null : null;
  const focusId = activeSelectedId ?? activeHoveredId;

  const focusEgo = useMemo(() => {
    if (!focusId) return null;
    const linked = adjacency.get(focusId) ?? [];
    const neighborIds = new Set<string>([focusId]);
    for (const item of linked) neighborIds.add(item.node.id);
    return { neighborIds, linked };
  }, [focusId, adjacency]);

  const selectedEgo = useMemo(() => {
    if (!activeSelectedId) return null;
    return adjacency.get(activeSelectedId) ?? [];
  }, [activeSelectedId, adjacency]);

  const flushTransform = useCallback(() => {
    rafRef.current = null;
    const world = worldRef.current;
    if (!world) return;
    const { x, y, zoom } = cameraRef.current;
    world.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${zoom.toFixed(4)})`;
    world.dataset.zoomTier = zoom < 0.48 ? "far" : zoom < 0.85 ? "mid" : "near";
    if (zoomTextRef.current) {
      zoomTextRef.current.textContent = `${Math.round(zoom * 100)}%`;
    }
  }, []);

  const scheduleTransform = useCallback(() => {
    if (rafRef.current != null) return;
    rafRef.current = window.requestAnimationFrame(flushTransform);
  }, [flushTransform]);

  const cancelAnimation = useCallback(() => {
    if (animRafRef.current != null) {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  }, []);

  const setCameraImmediate = useCallback(
    (next: CameraState) => {
      cancelAnimation();
      cameraRef.current = { x: next.x, y: next.y, zoom: clampZoom(next.zoom) };
      scheduleTransform();
    },
    [cancelAnimation, scheduleTransform]
  );

  const animateCameraTo = useCallback(
    (target: CameraState, durationMs = 260) => {
      cancelAnimation();
      const start = { ...cameraRef.current };
      const end = { x: target.x, y: target.y, zoom: clampZoom(target.zoom) };
      const startTime = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const ease = 1 - Math.pow(1 - t, 3);
        cameraRef.current = {
          x: start.x + (end.x - start.x) * ease,
          y: start.y + (end.y - start.y) * ease,
          zoom: start.zoom + (end.zoom - start.zoom) * ease,
        };
        flushTransform();
        if (t < 1) {
          animRafRef.current = window.requestAnimationFrame(tick);
        } else {
          animRafRef.current = null;
        }
      };
      animRafRef.current = window.requestAnimationFrame(tick);
    },
    [cancelAnimation, flushTransform]
  );

  // Track full-screen floating HUD height so inspector & auto-fit never hide behind it
  useEffect(() => {
    if (!isFullscreen) return;
    const hud = hudRef.current;
    if (!hud) return;
    const update = () => {
      const h = Math.ceil(hud.getBoundingClientRect().height);
      if (h > 0) setHudHeight(h);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(hud);
    return () => ro.disconnect();
  }, [isFullscreen]);

  const getTopInset = useCallback(() => {
    if (!isFullscreen) return 24;
    const h = hudRef.current?.getBoundingClientRect().height ?? hudHeight;
    return Math.round(h + 20);
  }, [isFullscreen, hudHeight]);

  const fitToViewport = useCallback(
    (animate = false) => {
      const vp = viewportRef.current;
      if (!vp || nodes.length === 0) return;
      const rect = vp.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const next = computeFitCamera(positions, nodes, rect.width, rect.height, getTopInset());
      if (animate) animateCameraTo(next);
      else setCameraImmediate(next);
    },
    [nodes, positions, getTopInset, animateCameraTo, setCameraImmediate]
  );

  const focusNodeById = useCallback(
    (nodeId: string) => {
      const p = positions[nodeId];
      const vp = viewportRef.current;
      if (!p || !vp) return;
      const rect = vp.getBoundingClientRect();
      const targetZoom = clampZoom(Math.max(cameraRef.current.zoom, 0.98));
      const topInset = getTopInset();
      const availH = Math.max(120, rect.height - topInset);
      const centerY = topInset + availH / 2;
      animateCameraTo({
        x: rect.width / 2 - p.x * targetZoom,
        y: centerY - p.y * targetZoom,
        zoom: targetZoom,
      });
    },
    [positions, getTopInset, animateCameraTo]
  );

  const zoomAroundPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const vp = viewportRef.current;
      if (!vp) return;
      cancelAnimation();
      const rect = vp.getBoundingClientRect();
      const anchorX = clientX != null ? clientX - rect.left : rect.width / 2;
      const anchorY = clientY != null ? clientY - rect.top : rect.height / 2;
      const cur = cameraRef.current;
      const nextZoom = clampZoom(nextZoomRaw);
      const wx = (anchorX - cur.x) / cur.zoom;
      const wy = (anchorY - cur.y) / cur.zoom;
      cameraRef.current = {
        zoom: nextZoom,
        x: anchorX - wx * nextZoom,
        y: anchorY - wy * nextZoom,
      };
      scheduleTransform();
    },
    [cancelAnimation, scheduleTransform]
  );

  // Auto-fit when graph data, layout, spacing, or fullscreen state changes
  const autoFitKey = `${apiUrl}|${spacingMode}|${nodes.length}|${worldSize.width}x${worldSize.height}|${isFullscreen}`;
  useEffect(() => {
    if (nodes.length === 0) return;
    const id = window.requestAnimationFrame(() => fitToViewport(false));
    return () => window.cancelAnimationFrame(id);
  }, [autoFitKey, nodes.length, fitToViewport]);

  // Keep camera synced when container resizes (window resize, sidebar toggle, inspector collapse)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || typeof ResizeObserver === "undefined") return;
    let prevW = vp.clientWidth;
    let prevH = vp.clientHeight;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      if (Math.abs(width - prevW) > 12 || Math.abs(height - prevH) > 12) {
        prevW = width;
        prevH = height;
        fitToViewport(false);
      }
    });
    ro.observe(vp);
    return () => ro.disconnect();
  }, [fitToViewport]);

  // Fullscreen exit & keyboard shortcuts + scroll lock
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    if (next) {
      setInspectorOpen(false);
      try {
        if (workspaceRef.current?.requestFullscreen && !document.fullscreenElement) {
          await workspaceRef.current.requestFullscreen();
        }
      } catch {
        // Fixed viewport overlay fallback stays active automatically.
      }
    } else {
      setInspectorOpen(typeof window === "undefined" || window.innerWidth > 960);
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore fullscreen exit rejection.
      }
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (e.key === "Escape") {
        if (isFullscreen) {
          e.preventDefault();
          void toggleFullscreen();
        } else if (selectedId) {
          setSelectedId(null);
        }
      } else if (!typing && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        void toggleFullscreen();
      } else if (!typing && e.key === "0") {
        e.preventDefault();
        fitToViewport(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen, selectedId, toggleFullscreen, fitToViewport]);

  // Collapse inspector automatically on narrow viewports via media-query subscription
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 960px)");
    const sync = (matches: boolean) => {
      if (matches) setInspectorOpen(false);
    };
    const id = window.requestAnimationFrame(() => sync(mq.matches));
    const onChange = (e: MediaQueryListEvent) => sync(e.matches);
    mq.addEventListener("change", onChange);
    return () => {
      window.cancelAnimationFrame(id);
      mq.removeEventListener("change", onChange);
    };
  }, []);

  // Native non-passive wheel listener for silky cursor-centered zoom
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      zoomAroundPoint(cameraRef.current.zoom * factor, e.clientX, e.clientY);
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, [zoomAroundPoint]);

  // Cleanup pending animation frames / timers on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current != null) window.cancelAnimationFrame(rafRef.current);
      if (animRafRef.current != null) window.cancelAnimationFrame(animRafRef.current);
      if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const handleNodeEnter = useCallback((id: string) => {
    if (dragRef.current.active) return;
    if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      setHoveredId(id);
    }, 35);
  }, []);

  const handleNodeLeave = useCallback((id: string) => {
    if (hoverTimerRef.current != null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredId((cur) => (cur === id ? null : cur));
  }, []);

  const handleNodeSelect = useCallback(
    (id: string) => {
      setSelectedId((prev) => {
        const next = prev === id ? null : id;
        if (next) setInspectorOpen(true);
        return next;
      });
    },
    []
  );

  const handleNodeFocusZoom = useCallback(
    (id: string) => {
      setSelectedId(id);
      setInspectorOpen(true);
      focusNodeById(id);
    },
    [focusNodeById]
  );

  const handlePosterError = useCallback((node: GraphNode) => {
    setBrokenPosters((prev) => {
      const cur = prev[node.id];
      if (!cur && node.posterUrl && /^https?:\/\//.test(node.posterUrl)) {
        return { ...prev, [node.id]: "direct" };
      }
      if (cur === "hidden") return prev;
      return { ...prev, [node.id]: "hidden" };
    });
  }, []);

  const resolvePosterSrc = useCallback(
    (node: GraphNode): string | null => {
      const raw = node.posterUrl;
      if (!raw) return null;
      const failState = brokenPosters[node.id];
      if (failState === "hidden") return null;
      if (failState === "direct") return /^https?:\/\//.test(raw) ? raw : null;
      return toCachedPosterSrc(raw);
    },
    [brokenPosters]
  );

  const toggleLayer = useCallback((layer: GraphNodeType) => {
    setEnabledLayers((prev) => {
      if (prev.includes(layer)) {
        if (prev.length === 1) return prev;
        return prev.filter((l) => l !== layer);
      }
      return [...prev, layer];
    });
  }, []);

  const resetView = useCallback(() => {
    setSelectedId(null);
    setHoveredId(null);
    fitToViewport(true);
  }, [fitToViewport]);

  const handleViewportPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      pinchStartRef.current = {
        dist,
        zoom: cameraRef.current.zoom,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
        camX: cameraRef.current.x,
        camY: cameraRef.current.y,
      };
      dragRef.current.active = false;
      return;
    }
    if ((e.target as HTMLElement).closest("[data-node-id]")) return;
    cancelAnimation();
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: cameraRef.current.x,
      origY: cameraRef.current.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [cancelAnimation]);

  const handleViewportPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const ps = pinchStartRef.current;
      const nextZoom = clampZoom(ps.zoom * (dist / ps.dist));
      const anchorX = ps.midX - rect.left;
      const anchorY = ps.midY - rect.top;
      const wx = (anchorX - ps.camX) / ps.zoom;
      const wy = (anchorY - ps.camY) / ps.zoom;
      cameraRef.current = {
        zoom: nextZoom,
        x: anchorX - wx * nextZoom,
        y: anchorY - wy * nextZoom,
      };
      scheduleTransform();
      return;
    }
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (!dragRef.current.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
      dragRef.current.moved = true;
      if (viewportRef.current) viewportRef.current.dataset.dragging = "true";
      if (hoverTimerRef.current != null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
    }
    if (dragRef.current.moved) {
      cameraRef.current = {
        ...cameraRef.current,
        x: dragRef.current.origX + dx,
        y: dragRef.current.origY + dy,
      };
      scheduleTransform();
    }
  }, [scheduleTransform]);

  const endPointer = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    if (dragRef.current.active && !dragRef.current.moved && !(e.target as HTMLElement).closest("[data-node-id]")) {
      setSelectedId(null);
    }
    dragRef.current.active = false;
    dragRef.current.moved = false;
    if (viewportRef.current) viewportRef.current.dataset.dragging = "false";
  }, []);

  const toolbarControls = (
    <>
      <div className="mlg-toolbar-row">
        <div className="mlg-search-wrap">
          <Search size={14} className="mlg-search-icon" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, franchises, collections, notes..."
            className="input-control"
            style={{ width: "100%", paddingLeft: "30px", fontSize: "0.8rem" }}
          />
        </div>

        <select
          value={mediaType}
          onChange={(e) => setMediaType(e.target.value)}
          className="input-control"
          style={{ fontSize: "0.78rem", minWidth: "130px" }}
          aria-label="Filter media category"
        >
          {MEDIA_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          value={maxNodes}
          onChange={(e) => setMaxNodes(Number(e.target.value))}
          className="input-control"
          style={{ fontSize: "0.78rem", minWidth: "126px" }}
          aria-label="Maximum visible nodes"
        >
          <option value={30}>Up to 30 nodes</option>
          <option value={60}>Up to 60 nodes</option>
          <option value={100}>Up to 100 nodes</option>
          <option value={160}>Up to 160 nodes</option>
          <option value={250}>Up to 250 nodes</option>
        </select>

        <select
          value={spacingMode}
          onChange={(e) => setSpacingMode(e.target.value as SpacingMode)}
          className="input-control"
          style={{ fontSize: "0.78rem", minWidth: "118px" }}
          aria-label="Graph spacing"
          title="Node spacing"
        >
          <option value="cozy">Spacing: Cozy</option>
          <option value="airy">Spacing: Airy</option>
          <option value="vast">Spacing: Vast</option>
        </select>

        <select
          value={labelMode}
          onChange={(e) => setLabelMode(e.target.value as LabelMode)}
          className="input-control"
          style={{ fontSize: "0.78rem", minWidth: "114px" }}
          aria-label="Title label visibility"
          title="Poster title labels"
        >
          <option value="auto">Labels: Auto</option>
          <option value="hover">Labels: Hover</option>
          <option value="all">Labels: All</option>
        </select>

        <div className="mlg-action-group">
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => zoomAroundPoint(cameraRef.current.zoom * 0.8)}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut size={14} />
          </button>
          <span
            ref={zoomTextRef}
            className="mlg-zoom-readout"
            title="Current zoom level"
          >
            100%
          </span>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => zoomAroundPoint(cameraRef.current.zoom * 1.25)}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => fitToViewport(true)}
            title="Fit graph to view (0)"
            aria-label="Fit graph to view"
          >
            <Scan size={14} />
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={resetView}
            title="Reset view"
            aria-label="Reset view"
          >
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => setInspectorOpen((open) => !open)}
            title={inspectorOpen ? "Hide Node Inspector" : "Show Node Inspector"}
            aria-label={inspectorOpen ? "Hide Node Inspector" : "Show Node Inspector"}
          >
            {inspectorOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
          </button>
          <button
            type="button"
            className={isFullscreen ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? "Exit Full Screen (Esc)" : "View in Full Screen (F)"}
            aria-label={isFullscreen ? "Exit Full Screen" : "View in Full Screen"}
            style={{ gap: "5px", display: "inline-flex", alignItems: "center" }}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            <span>{isFullscreen ? "Exit" : "Full Screen"}</span>
          </button>
        </div>
      </div>

      <div className="mlg-layers-row">
        {ALL_LAYER_TYPES.map((layer) => {
          const active = enabledLayers.includes(layer);
          const meta = NODE_META[layer];
          return (
            <button
              key={layer}
              type="button"
              onClick={() => toggleLayer(layer)}
              className={active ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
              style={{
                fontSize: "0.72rem",
                padding: "3px 9px",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              <span
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "50%",
                  background: meta.color,
                  border: active ? "1px solid rgba(0,0,0,0.35)" : "none",
                }}
              />
              {meta.label}
            </button>
          );
        })}
        <Link
          href="/discover"
          className="btn-ghost btn-sm"
          style={{
            marginLeft: "auto",
            fontSize: "0.72rem",
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            color: "var(--accent)",
          }}
        >
          <Sparkles size={13} /> Ask AI Librarian
        </Link>
      </div>
    </>
  );

  const inspectorPanel = (
    <aside
      className={isFullscreen ? "mlg-inspector mlg-inspector-floating" : "mlg-inspector"}
      style={isFullscreen ? { top: `${hudHeight + 22}px` } : undefined}
      aria-label="Node Inspector"
    >
      {!selectedNode ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", color: "#cbd5e1", fontSize: "0.82rem" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <div style={{ fontWeight: 700, color: "#ffffff", fontSize: "0.94rem", display: "flex", alignItems: "center", gap: "6px" }}>
              <Network size={16} style={{ color: "#fbbf24" }} /> Node Inspector
            </div>
            {isFullscreen && (
              <button
                type="button"
                className="mlg-close-btn"
                onClick={() => setInspectorOpen(false)}
              >
                Hide
              </button>
            )}
          </div>
          <p style={{ margin: 0, lineHeight: 1.45 }}>
            Hover any poster or hub pill to preview its links. Click to pin its 1-hop neighborhood, or double-click to zoom right in.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "2px" }}>
            {ALL_LAYER_TYPES.map((t) => (
              <div key={t} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.76rem" }}>
                <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: NODE_META[t].color, flexShrink: 0 }} />
                <span style={{ color: "#f1f5f9" }}>{NODE_META[t].label}</span>
              </div>
            ))}
          </div>
          <div style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: "8px", fontSize: "0.74rem", color: "#94a3b8" }}>
            Poster ring colors: Completed (green) · In Progress (amber) · Backlog (blue) · On Hold (violet) · Dropped (red)
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
            {selectedNode.type === "media" && resolvePosterSrc(selectedNode) && (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={resolvePosterSrc(selectedNode)!}
                alt={selectedNode.label}
                onError={() => handlePosterError(selectedNode)}
                style={{
                  width: "54px",
                  height: "76px",
                  objectFit: "cover",
                  borderRadius: "6px",
                  border: `1.5px solid ${(selectedNode.status && STATUS_RING[selectedNode.status]) || NODE_META.media.color}`,
                  flexShrink: 0,
                }}
              />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <span
                style={{
                  display: "inline-block",
                  fontSize: "0.66rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: NODE_META[selectedNode.type].color,
                  fontWeight: 700,
                }}
              >
                {NODE_META[selectedNode.type].label.replace(/s$/, "")}
              </span>
              <h3 style={{ margin: "2px 0 0", fontSize: "0.98rem", fontWeight: 700, color: "#ffffff" }}>
                {selectedNode.label}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="mlg-close-btn"
            >
              Clear
            </button>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", fontSize: "0.72rem" }}>
            {selectedNode.mediaType && <span className="badge badge-plan">{selectedNode.mediaType}</span>}
            {selectedNode.status && <span className="badge badge-watching">{selectedNode.status.replace(/_/g, " ")}</span>}
            {selectedNode.progressLabel && <span className="badge badge-plan">{selectedNode.progressLabel}</span>}
            {selectedNode.rating != null && <span className="badge badge-completed">{selectedNode.rating}/10</span>}
            {selectedNode.repeatCount != null && selectedNode.repeatCount > 0 && (
              <span className="badge badge-completed">×{selectedNode.repeatCount + 1} cycles</span>
            )}
            {selectedNode.sessionHours != null && selectedNode.sessionHours > 0 && (
              <span className="badge badge-plan">{selectedNode.sessionHours}h tracked</span>
            )}
            {selectedNode.date && <span className="badge badge-plan">{selectedNode.date}</span>}
          </div>

          {selectedNode.subtitle && (
            <div style={{ fontSize: "0.76rem", color: "#94a3b8" }}>{selectedNode.subtitle}</div>
          )}

          {selectedNode.snippet && (
            <div
              style={{
                fontSize: "0.78rem",
                color: "#e2e8f0",
                background: "rgba(255, 255, 255, 0.05)",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid rgba(255, 255, 255, 0.1)",
              }}
            >
              {selectedNode.snippet}
            </div>
          )}

          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => focusNodeById(selectedNode.id)}
              style={{ flex: 1, justifyContent: "center", gap: "5px", display: "inline-flex", alignItems: "center" }}
            >
              <Scan size={13} /> Center
            </button>
            {selectedNode.type === "media" && selectedNode.refId && (
              <Link
                href={`/media/${selectedNode.refId}`}
                className="btn-primary btn-sm"
                style={{ flex: 1, justifyContent: "center", gap: "5px", display: "inline-flex", alignItems: "center" }}
              >
                Open <ArrowUpRight size={14} />
              </Link>
            )}
          </div>

          <div style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: "8px" }}>
            <div style={{ fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "#94a3b8", marginBottom: "6px" }}>
              Connected Nodes ({selectedEgo?.length ?? 0})
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              {(selectedEgo ?? []).slice(0, 36).map(({ node: nb, edge }) => (
                <button
                  key={edge.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(nb.id);
                    focusNodeById(nb.id);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    padding: "6px 8px",
                    fontSize: "0.78rem",
                    textAlign: "left",
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "6px",
                    color: "#f8fafc",
                    cursor: "pointer",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                    <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: NODE_META[nb.type].color, flexShrink: 0 }} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {nb.label}
                    </span>
                  </span>
                  <span style={{ fontSize: "0.68rem", color: "#94a3b8", flexShrink: 0 }}>
                    {edge.label || nb.type}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </aside>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* Summary Metrics (hidden in full screen) */}
      {stats && !isFullscreen && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(125px, 1fr))",
            gap: "10px",
          }}
        >
          {[
            { label: "Nodes", value: stats.nodeCount },
            { label: "Connections", value: stats.edgeCount },
            { label: "Titles", value: stats.mediaCount },
            { label: "Franchises", value: stats.franchiseCount },
            { label: "Collections", value: stats.collectionCount },
            { label: "Journal Notes", value: stats.journalCount },
            { label: "Tracked Hours", value: `${stats.totalSessionHours}h` },
            { label: "Rewatches", value: stats.totalRewatches },
          ].map((stat) => (
            <div key={stat.label} className="surface-card" style={{ padding: "10px 12px" }}>
              <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                {stat.label}
              </div>
              <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--text-main)", fontFamily: "var(--font-mono)" }}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Inline Filter Toolbar */}
      {!isFullscreen && (
        <div className="surface-card" style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
          {toolbarControls}
        </div>
      )}

      {/* Main Graph Workspace (seamlessly expands to true Full Screen) */}
      <div
        ref={workspaceRef}
        className={`mlg-workspace${isFullscreen ? " mlg-workspace-fs" : inspectorOpen ? " mlg-workspace-split" : " mlg-workspace-full"}`}
      >
        <div
          ref={viewportRef}
          className="mlg-viewport"
          data-dragging="false"
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onPointerLeave={() => {
            if (hoverTimerRef.current != null) {
              window.clearTimeout(hoverTimerRef.current);
              hoverTimerRef.current = null;
            }
            setHoveredId(null);
          }}
        >
          {/* Floating HUD inside Full Screen */}
          {isFullscreen && (
            <div
              ref={hudRef}
              className="mlg-fs-hud"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {toolbarControls}
            </div>
          )}

          {/* Quick Full Screen pill in inline canvas top-right corner */}
          {!isFullscreen && (
            <button
              type="button"
              className="mlg-corner-fs-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => void toggleFullscreen()}
              title="View in Full Screen (F)"
              aria-label="View graph in full screen"
            >
              <Maximize2 size={13} /> Full Screen
            </button>
          )}

          {loading && !data ? (
            <div className="mlg-status-overlay">Building library knowledge graph…</div>
          ) : error ? (
            <div className="mlg-status-overlay" style={{ color: "#f87171" }}>
              {getErrorMessage(error, "Failed to load library graph")}
            </div>
          ) : nodes.length === 0 ? (
            <div className="mlg-status-overlay" style={{ flexDirection: "column", gap: "8px" }}>
              <Network size={30} />
              <span>No nodes match your current filters.</span>
            </div>
          ) : (
            <div
              ref={worldRef}
              className="mlg-world"
              data-zoom-tier="far"
              data-label-mode={labelMode}
              data-has-focus={focusEgo ? "true" : "false"}
              style={{
                width: `${worldSize.width}px`,
                height: `${worldSize.height}px`,
              }}
            >
              {/* Single batched SVG for all base edges + lightweight ego highlight overlay */}
              <svg
                width={worldSize.width}
                height={worldSize.height}
                viewBox={`0 0 ${worldSize.width} ${worldSize.height}`}
                className="mlg-edges-svg"
                aria-hidden="true"
              >
                <path
                  d={baseEdgePath}
                  fill="none"
                  stroke="#94a3b8"
                  strokeOpacity={focusEgo ? 0.055 : 0.22}
                  strokeWidth={1.1}
                  vectorEffect="non-scaling-stroke"
                />
                {focusId &&
                  focusEgo &&
                  focusEgo.linked.map(({ node: nb, edge }) => {
                    const p1 = positions[edge.source];
                    const p2 = positions[edge.target];
                    if (!p1 || !p2) return null;
                    const color = NODE_META[nb.type === "media" ? nodeById.get(focusId)?.type ?? "media" : nb.type].color;
                    return (
                      <line
                        key={edge.id}
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke={color}
                        strokeOpacity={0.92}
                        strokeWidth={2}
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  })}
              </svg>

              {/* Hub pills */}
              <div className="mlg-nodes-layer">
                {hubNodes.map((node) => {
                  const p = positions[node.id];
                  if (!p) return null;
                  const isNeighbor = !focusEgo || focusEgo.neighborIds.has(node.id);
                  return (
                    <GraphHubNode
                      key={node.id}
                      node={node}
                      x={p.x}
                      y={p.y}
                      isSelected={activeSelectedId === node.id}
                      isFocused={focusId === node.id}
                      isNeighbor={isNeighbor}
                      hasFocus={Boolean(focusEgo)}
                      onEnter={handleNodeEnter}
                      onLeave={handleNodeLeave}
                      onSelect={handleNodeSelect}
                      onFocusZoom={handleNodeFocusZoom}
                    />
                  );
                })}

                {/* Media poster cards */}
                {mediaNodes.map((node) => {
                  const p = positions[node.id];
                  if (!p) return null;
                  const isNeighbor = !focusEgo || focusEgo.neighborIds.has(node.id);
                  return (
                    <GraphMediaNode
                      key={node.id}
                      node={node}
                      x={p.x}
                      y={p.y}
                      posterSrc={resolvePosterSrc(node)}
                      isSelected={activeSelectedId === node.id}
                      isFocused={focusId === node.id}
                      isNeighbor={isNeighbor}
                      hasFocus={Boolean(focusEgo)}
                      onPosterError={handlePosterError}
                      onEnter={handleNodeEnter}
                      onLeave={handleNodeLeave}
                      onSelect={handleNodeSelect}
                      onFocusZoom={handleNodeFocusZoom}
                    />
                  );
                })}
              </div>
            </div>
          )}

          <div className="mlg-hint-pill">
            {nodes.length} nodes · {edges.length} links · Drag to pan · Scroll to zoom · Double-click to focus · F full screen
          </div>

          {isFullscreen && inspectorOpen && (
            <div onPointerDown={(e) => e.stopPropagation()}>{inspectorPanel}</div>
          )}
        </div>

        {!isFullscreen && inspectorOpen && inspectorPanel}
      </div>

      <style jsx>{`
        .mlg-toolbar-row {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          align-items: center;
        }
        .mlg-search-wrap {
          position: relative;
          flex: 1 1 200px;
          min-width: 170px;
        }
        .mlg-search-wrap :global(.mlg-search-icon) {
          position: absolute;
          left: 10px;
          top: 50%;
          transform: translateY(-50%);
          color: var(--text-muted);
          pointer-events: none;
        }
        .mlg-action-group {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          margin-left: auto;
          flex-wrap: wrap;
        }
        .mlg-zoom-readout {
          font-family: var(--font-mono);
          font-size: 0.72rem;
          color: var(--text-secondary);
          min-width: 38px;
          text-align: center;
          user-select: none;
        }
        .mlg-layers-row {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          align-items: center;
        }
        .mlg-workspace {
          display: grid;
          gap: 12px;
          align-items: stretch;
        }
        .mlg-workspace-split {
          grid-template-columns: minmax(0, 1fr) 310px;
        }
        .mlg-workspace-full {
          grid-template-columns: minmax(0, 1fr);
        }
        .mlg-workspace-fs {
          position: fixed;
          inset: 0;
          z-index: 1500;
          width: 100vw;
          height: 100dvh;
          display: block;
          background: #050608;
        }
        .mlg-viewport {
          position: relative;
          overflow: hidden;
          min-height: 520px;
          height: clamp(540px, 70vh, 840px);
          border-radius: 12px;
          background-color: #050608;
          background-image:
            radial-gradient(circle at 50% 45%, rgba(99, 102, 241, 0.09), transparent 64%),
            radial-gradient(rgba(255, 255, 255, 0.065) 1px, transparent 1px);
          background-size: 100% 100%, 30px 30px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: inset 0 0 80px rgba(0, 0, 0, 0.85);
          cursor: grab;
          user-select: none;
          touch-action: none;
          contain: strict;
        }
        .mlg-workspace-fs .mlg-viewport {
          width: 100%;
          height: 100%;
          min-height: 0;
          border-radius: 0;
          border: none;
        }
        .mlg-viewport[data-dragging="true"] {
          cursor: grabbing;
        }
        .mlg-viewport[data-dragging="true"] .mlg-nodes-layer {
          pointer-events: none;
        }
        .mlg-fs-hud {
          position: absolute;
          top: 12px;
          left: 12px;
          right: 12px;
          z-index: 80;
          display: flex;
          flex-direction: column;
          gap: 7px;
          padding: 10px 12px;
          border-radius: 12px;
          background: rgba(8, 10, 16, 0.82);
          border: 1px solid rgba(255, 255, 255, 0.14);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
          cursor: default;
        }
        .mlg-corner-fs-btn {
          position: absolute;
          top: 10px;
          right: 10px;
          z-index: 60;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 6px 11px;
          border-radius: 999px;
          font-size: 0.72rem;
          font-weight: 600;
          color: #f8fafc;
          background: rgba(8, 10, 16, 0.82);
          border: 1px solid rgba(255, 255, 255, 0.18);
          cursor: pointer;
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
        }
        .mlg-corner-fs-btn:hover {
          background: rgba(251, 191, 36, 0.16);
          border-color: rgba(251, 191, 36, 0.55);
        }
        .mlg-status-overlay {
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #9ca3af;
          font-size: 0.88rem;
          padding: 20px;
          text-align: center;
        }
        .mlg-world {
          position: absolute;
          top: 0;
          left: 0;
          transform-origin: 0 0;
          will-change: transform;
          contain: layout style;
        }
        .mlg-edges-svg {
          position: absolute;
          inset: 0;
          pointer-events: none;
          overflow: visible;
        }
        .mlg-nodes-layer {
          position: absolute;
          inset: 0;
        }
        .mlg-nodes-layer :global(.mlg-node) {
          position: absolute;
          top: 0;
          left: 0;
          background: transparent;
          border: none;
          padding: 0;
          margin: 0;
          cursor: pointer;
          user-select: none;
          contain: layout style;
        }
        .mlg-nodes-layer :global(.mlg-dimmed) {
          opacity: 0.14;
        }
        .mlg-nodes-layer :global(.mlg-hub) {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 6px 13px;
          border-radius: 999px;
          border-width: 1.8px;
          border-style: solid;
          color: #f8fafc;
          font-size: 13px;
          font-weight: 600;
          white-space: nowrap;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55);
        }
        .mlg-nodes-layer :global(.mlg-hub-major) {
          padding: 7px 15px;
          font-size: 14px;
          font-weight: 700;
        }
        .mlg-nodes-layer :global(.mlg-hub.mlg-selected) {
          border-width: 2.8px;
          box-shadow: 0 0 0 4px rgba(251, 191, 36, 0.25), 0 10px 26px rgba(0, 0, 0, 0.7);
        }
        .mlg-nodes-layer :global(.mlg-hub-dot) {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .mlg-nodes-layer :global(.mlg-media) {
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .mlg-nodes-layer :global(.mlg-poster-frame) {
          border-radius: 8px;
          border-width: 2px;
          border-style: solid;
          background: #131620;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: transform 120ms ease;
        }
        .mlg-nodes-layer :global(.mlg-media.mlg-focused .mlg-poster-frame),
        .mlg-nodes-layer :global(.mlg-media:hover .mlg-poster-frame) {
          transform: scale(1.16);
        }
        .mlg-nodes-layer :global(.mlg-poster-img) {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
          pointer-events: none;
        }
        .mlg-nodes-layer :global(.mlg-poster-fallback) {
          font-size: 14px;
          font-weight: 700;
          color: #e2e8f0;
          letter-spacing: 0.04em;
        }
        .mlg-nodes-layer :global(.mlg-media-label) {
          position: absolute;
          top: calc(100% + 5px);
          left: 50%;
          transform: translateX(-50%);
          padding: 2px 8px;
          border-radius: 999px;
          background: rgba(5, 6, 8, 0.92);
          border: 1px solid rgba(255, 255, 255, 0.16);
          color: #f8fafc;
          font-size: 11px;
          font-weight: 500;
          white-space: nowrap;
          pointer-events: none;
        }
        /* Zoom-adaptive anti-clutter label visibility (zero React re-renders!) */
        .mlg-world[data-label-mode="hover"] :global(.mlg-media-label) {
          display: none;
        }
        .mlg-world[data-label-mode="auto"][data-zoom-tier="far"] :global(.mlg-media-label),
        .mlg-world[data-label-mode="auto"][data-zoom-tier="mid"] :global(.mlg-media-label) {
          display: none;
        }
        .mlg-world[data-label-mode="auto"] :global(.mlg-media[data-focused="true"] .mlg-media-label),
        .mlg-world[data-label-mode="auto"] :global(.mlg-media[data-neighbor="true"] .mlg-media-label),
        .mlg-world[data-label-mode="hover"] :global(.mlg-media[data-focused="true"] .mlg-media-label),
        .mlg-world[data-label-mode="hover"] :global(.mlg-media[data-neighbor="true"] .mlg-media-label) {
          display: block;
          font-weight: 600;
          border-color: rgba(255, 255, 255, 0.34);
        }
        .mlg-world[data-label-mode="auto"][data-zoom-tier="far"][data-has-focus="false"] :global(.mlg-hub) {
          padding: 7px 15px;
          font-size: 16px;
        }
        .mlg-world[data-label-mode="auto"][data-zoom-tier="far"][data-has-focus="false"] :global(.mlg-hub-dot) {
          width: 10px;
          height: 10px;
        }
        .mlg-hint-pill {
          position: absolute;
          bottom: 10px;
          left: 12px;
          z-index: 60;
          font-size: 0.7rem;
          color: #cbd5e1;
          pointer-events: none;
          background: rgba(5, 6, 8, 0.86);
          padding: 4px 10px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          max-width: calc(100% - 24px);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .mlg-inspector {
          padding: 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          max-height: clamp(540px, 70vh, 840px);
          overflow-y: auto;
          border-radius: 12px;
          background-color: #0a0c12;
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #f8fafc;
        }
        .mlg-inspector-floating {
          position: absolute;
          top: 108px;
          right: 12px;
          bottom: 12px;
          width: min(320px, calc(100vw - 24px));
          max-height: none;
          z-index: 85;
          background: rgba(10, 12, 18, 0.9);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          box-shadow: 0 18px 40px rgba(0, 0, 0, 0.7);
        }
        .mlg-close-btn {
          background: rgba(255, 255, 255, 0.08);
          color: #e2e8f0;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 6px;
          padding: 4px 8px;
          font-size: 0.7rem;
          cursor: pointer;
          flex-shrink: 0;
        }
        @media (max-width: 960px) {
          .mlg-workspace-split {
            grid-template-columns: 1fr;
          }
          .mlg-inspector {
            max-height: 380px;
          }
          .mlg-inspector-floating {
            top: auto !important;
            left: 12px;
            right: 12px;
            bottom: 12px;
            width: auto;
            max-height: 44dvh;
          }
          .mlg-action-group {
            margin-left: 0;
          }
        }
      `}</style>
    </div>
  );
}
