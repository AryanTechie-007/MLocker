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
  Pause,
  Play,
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
type MaxNodesOption = "all" | number;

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

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 2.4;
// Exact desktop Library poster card size (minmax(175px, 1fr) at 2:3 ratio ≈ 180×270px).
const MEDIA_CARD_W = 180;
const MEDIA_CARD_H = 270;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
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
    const hw = node.type === "media" ? MEDIA_CARD_W * 0.65 : 160;
    const hh = node.type === "media" ? MEDIA_CARD_H * 0.72 : 52;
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
  const spanW = Math.max(160, maxX - minX);
  const spanH = Math.max(160, maxY - minY);
  const zoom = clampZoom(Math.min(1.15, availW / spanW, availH / spanH));
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const centerY = padTop + availH / 2;
  return {
    x: viewW / 2 - midX * zoom,
    y: centerY - midY * zoom,
    zoom,
  };
}

function computeInitialCamera(
  positions: Record<string, GraphPoint>,
  nodes: readonly GraphNode[],
  viewW: number,
  viewH: number,
  topInset = 24
): CameraState {
  if (nodes.length === 0 || viewW <= 0 || viewH <= 0) {
    return { x: 0, y: 0, zoom: 1 };
  }
  // Open at 100% zoom so every media poster matches the Library card size (180×270px) directly,
  // centered on the highest-degree hub or densest constellation center.
  let anchor = nodes[0];
  for (const node of nodes) {
    if (node.degree > anchor.degree) anchor = node;
  }
  const p = positions[anchor.id];
  if (!p) return computeFitCamera(positions, nodes, viewW, viewH, topInset);
  const availH = Math.max(180, viewH - topInset);
  const centerY = topInset + availH / 2;
  return {
    x: viewW / 2 - p.x,
    y: centerY - p.y,
    zoom: 1,
  };
}

interface HubNodeProps {
  node: GraphNode;
  isSelected: boolean;
  isFocused: boolean;
  isNeighbor: boolean;
  hasFocus: boolean;
  registerEl: (id: string, el: HTMLElement | null) => void;
  onEnter: (id: string) => void;
  onLeave: (id: string) => void;
  onSelect: (id: string) => void;
  onFocusZoom: (id: string) => void;
  onDragStart: (id: string, e: React.PointerEvent<HTMLElement>) => void;
}

const GraphHubNode = memo(function GraphHubNode({
  node,
  isSelected,
  isFocused,
  isNeighbor,
  hasFocus,
  registerEl,
  onEnter,
  onLeave,
  onSelect,
  onFocusZoom,
  onDragStart,
}: HubNodeProps) {
  const meta = NODE_META[node.type];
  const dimmed = hasFocus && !isNeighbor;
  const label = node.label.length > 24 ? `${node.label.slice(0, 23)}…` : node.label;
  const major = node.type === "franchise" || node.type === "collection";
  const bindRef = useCallback(
    (el: HTMLButtonElement | null) => registerEl(node.id, el),
    [node.id, registerEl]
  );

  return (
    <button
      ref={bindRef}
      type="button"
      data-node-id={node.id}
      data-focused={isFocused ? "true" : "false"}
      data-neighbor={isNeighbor && hasFocus ? "true" : "false"}
      className={`mlg-node mlg-hub${major ? " mlg-hub-major" : ""}${isSelected ? " mlg-selected" : ""}${dimmed ? " mlg-dimmed" : ""}`}
      style={{
        backgroundColor: meta.bg,
        borderColor: meta.color,
        zIndex: isFocused ? 40 : isNeighbor && hasFocus ? 25 : 12,
      }}
      onPointerDown={(e) => onDragStart(node.id, e)}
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
  posterSrc: string | null;
  isSelected: boolean;
  isFocused: boolean;
  isNeighbor: boolean;
  hasFocus: boolean;
  registerEl: (id: string, el: HTMLElement | null) => void;
  onPosterError: (node: GraphNode) => void;
  onEnter: (id: string) => void;
  onLeave: (id: string) => void;
  onSelect: (id: string) => void;
  onFocusZoom: (id: string) => void;
  onDragStart: (id: string, e: React.PointerEvent<HTMLElement>) => void;
}

const GraphMediaNode = memo(function GraphMediaNode({
  node,
  posterSrc,
  isSelected,
  isFocused,
  isNeighbor,
  hasFocus,
  registerEl,
  onPosterError,
  onEnter,
  onLeave,
  onSelect,
  onFocusZoom,
  onDragStart,
}: MediaNodeProps) {
  const dimmed = hasFocus && !isNeighbor;
  const ringColor = isSelected
    ? "#fbbf24"
    : (node.status && STATUS_RING[node.status]) || NODE_META.media.color;
  const shortLabel = node.label.length > 26 ? `${node.label.slice(0, 25)}…` : node.label;
  const bindRef = useCallback(
    (el: HTMLButtonElement | null) => registerEl(node.id, el),
    [node.id, registerEl]
  );

  return (
    <button
      ref={bindRef}
      type="button"
      data-node-id={node.id}
      data-focused={isFocused ? "true" : "false"}
      data-neighbor={isNeighbor && hasFocus ? "true" : "false"}
      className={`mlg-node mlg-media${isSelected ? " mlg-selected" : ""}${isFocused ? " mlg-focused" : ""}${dimmed ? " mlg-dimmed" : ""}`}
      style={{
        zIndex: isFocused ? 50 : isNeighbor && hasFocus ? 28 : 10,
      }}
      onPointerDown={(e) => onDragStart(node.id, e)}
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
          boxShadow: isFocused
            ? `0 0 0 4px ${ringColor}66, 0 18px 38px rgba(0,0,0,0.82)`
            : `0 10px 24px rgba(0,0,0,0.62), 0 0 18px ${ringColor}1a`,
        }}
      >
        {posterSrc ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={posterSrc}
            alt={node.label}
            width={MEDIA_CARD_W}
            height={MEDIA_CARD_H}
            loading="eager"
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

interface PhysicsBuffers {
  nodes: readonly GraphNode[];
  idxById: Map<string, number>;
  baseX: Float64Array;
  baseY: Float64Array;
  curX: Float64Array;
  curY: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  phase: Float64Array;
  freqX: Float64Array;
  freqY: Float64Array;
  amp: Float64Array;
  edgeSrc: Int32Array;
  edgeDst: Int32Array;
  edgePathParts: string[];
}

export default function LibraryGraphView() {
  const [enabledLayers, setEnabledLayers] = useState<GraphNodeType[]>([
    "media",
    "franchise",
    "collection",
    "genre",
    "tag",
    "journal",
    "release",
  ]);
  const [mediaType, setMediaType] = useState("");
  const [query, setQuery] = useState("");
  const [maxNodes, setMaxNodes] = useState<MaxNodesOption>("all");
  const [spacingMode, setSpacingMode] = useState<SpacingMode>("airy");
  const [labelMode, setLabelMode] = useState<LabelMode>("all");
  const [motionEnabled, setMotionEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [hudHeight, setHudHeight] = useState(104);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [brokenPosters, setBrokenPosters] = useState<Record<string, "direct" | "hidden">>({});

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const basePathRef = useRef<SVGPathElement | null>(null);
  const egoLineElsRef = useRef<Map<string, { el: SVGLineElement; src: string; dst: string }>>(new Map());
  const nodeElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const physicsRef = useRef<PhysicsBuffers | null>(null);
  const zoomTextRef = useRef<HTMLSpanElement | null>(null);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<CameraState>({ x: 0, y: 0, zoom: 1 });
  const rafRef = useRef<number | null>(null);
  const animRafRef = useRef<number | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const motionRef = useRef(motionEnabled);
  const focusIdRef = useRef<string | null>(null);
  const neighborIdsRef = useRef<Set<string> | null>(null);
  const mouseWorldRef = useRef<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    sx: number;
    sy: number;
    active: boolean;
  }>({ x: 0, y: 0, vx: 0, vy: 0, sx: 0, sy: 0, active: false });
  const nodeDragRef = useRef<{
    active: boolean;
    moved: boolean;
    id: string;
    idx: number;
    pointerId: number;
    startClientX: number;
    startClientY: number;
  } | null>(null);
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
    if (maxNodes !== "all") params.set("maxNodes", String(maxNodes));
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

  // Keep live refs synced for the zero-re-render physics loop
  useEffect(() => {
    motionRef.current = motionEnabled;
  }, [motionEnabled]);

  useEffect(() => {
    focusIdRef.current = focusId;
    neighborIdsRef.current = focusEgo?.neighborIds ?? null;
  }, [focusId, focusEgo]);

  const registerNodeEl = useCallback((id: string, el: HTMLElement | null) => {
    if (!el) {
      nodeElsRef.current.delete(id);
      return;
    }
    nodeElsRef.current.set(id, el);
    const phys = physicsRef.current;
    const idx = phys?.idxById.get(id);
    if (phys && idx !== undefined) {
      el.style.transform = `translate3d(${phys.curX[idx].toFixed(1)}px, ${phys.curY[idx].toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }, []);

  // Build physics buffers & run continuous 60fps ambient drift + mouse-reactive spring loop
  useEffect(() => {
    const n = nodes.length;
    if (n === 0) {
      physicsRef.current = null;
      return;
    }

    const idxById = new Map<string, number>();
    const baseX = new Float64Array(n);
    const baseY = new Float64Array(n);
    const curX = new Float64Array(n);
    const curY = new Float64Array(n);
    const vx = new Float64Array(n);
    const vy = new Float64Array(n);
    const phase = new Float64Array(n);
    const freqX = new Float64Array(n);
    const freqY = new Float64Array(n);
    const amp = new Float64Array(n);

    for (let i = 0; i < n; i += 1) {
      const node = nodes[i];
      idxById.set(node.id, i);
      const p = positions[node.id] ?? { x: worldSize.width / 2, y: worldSize.height / 2 };
      baseX[i] = p.x;
      baseY[i] = p.y;
      curX[i] = p.x;
      curY[i] = p.y;
      const seedA = hashSeed(node.id);
      const seedB = hashSeed(`${node.id}:f`);
      const seedC = hashSeed(`${node.id}:a`);
      const isHub = node.type !== "media";
      phase[i] = seedA * Math.PI * 2;
      freqX[i] = 0.28 + seedB * 0.34;
      freqY[i] = 0.22 + ((seedB * 1.618) % 1) * 0.3;
      const baseAmp = isHub ? 18 + seedC * 16 : 30 + seedC * 28;
      amp[i] = baseAmp * Math.max(0.8, Math.min(1.35, spacingMultiplier));
      const el = nodeElsRef.current.get(node.id);
      if (el) {
        el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }

    const validSrc: number[] = [];
    const validDst: number[] = [];
    for (const edge of edges) {
      const u = idxById.get(edge.source);
      const v = idxById.get(edge.target);
      if (u === undefined || v === undefined || u === v) continue;
      validSrc.push(u);
      validDst.push(v);
    }
    const edgeSrc = Int32Array.from(validSrc);
    const edgeDst = Int32Array.from(validDst);
    const edgePathParts = new Array<string>(edgeSrc.length);

    const phys: PhysicsBuffers = {
      nodes,
      idxById,
      baseX,
      baseY,
      curX,
      curY,
      vx,
      vy,
      phase,
      freqX,
      freqY,
      amp,
      edgeSrc,
      edgeDst,
      edgePathParts,
    };
    physicsRef.current = phys;

    let rafId = 0;
    let lastMs = performance.now();
    let elapsed = 0;
    let running = true;

    const step = (now: number) => {
      if (!running) return;
      rafId = window.requestAnimationFrame(step);
      if (document.hidden) {
        lastMs = now;
        return;
      }

      const dt = Math.min(0.04, Math.max(0.008, (now - lastMs) / 1000));
      lastMs = now;
      const live = motionRef.current;
      if (live) elapsed += dt;

      const mouse = mouseWorldRef.current;
      const activeFocus = focusIdRef.current;
      const activeNeighbors = neighborIdsRef.current;
      const dragged = nodeDragRef.current;
      const dragIdx = dragged?.active && dragged.moved ? dragged.idx : -1;
      const hoverIdx = activeFocus ? idxById.get(activeFocus) ?? -1 : -1;

      const camZoom = cameraRef.current.zoom;
      const cursorRadius = Math.max(380, Math.min(980, 360 / Math.max(0.26, Math.min(1.2, camZoom))));
      const cursorRadiusSq = cursorRadius * cursorRadius;
      const damp = Math.exp(-5.2 * dt);

      // Update soft cursor-following nebula glow on GPU compositor
      const glow = glowRef.current;
      if (glow) {
        if (mouse.active) {
          glow.style.opacity = "1";
          glow.style.transform = `translate3d(${mouse.sx.toFixed(1)}px, ${mouse.sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        } else {
          glow.style.opacity = "0";
        }
      }

      // 1. Target orbital home + spring force + cursor magnetic wake
      for (let i = 0; i < n; i += 1) {
        if (i === dragIdx) {
          curX[i] = mouse.x;
          curY[i] = mouse.y;
          vx[i] = mouse.vx * 0.45;
          vy[i] = mouse.vy * 0.45;
          continue;
        }

        let focusScale = 1;
        if (activeFocus) {
          if (i === hoverIdx) focusScale = 0.14;
          else if (activeNeighbors?.has(nodes[i].id)) focusScale = 0.42;
        }

        const tx = live
          ? baseX[i] + Math.sin(elapsed * freqX[i] + phase[i]) * amp[i] * focusScale
          : baseX[i];
        const ty = live
          ? baseY[i] + Math.cos(elapsed * freqY[i] + phase[i] * 1.37) * amp[i] * 0.88 * focusScale
          : baseY[i];

        const springK = live ? 8.5 : 14.0;
        vx[i] += (tx - curX[i]) * springK * dt;
        vy[i] += (ty - curY[i]) * springK * dt;

        if (mouse.active && !dragRef.current.active) {
          const mdx = curX[i] - mouse.x;
          const mdy = curY[i] - mouse.y;
          const distSq = mdx * mdx + mdy * mdy;
          if (distSq < cursorRadiusSq && distSq > 1) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / cursorRadius;
            const push = falloff * falloff * (i === hoverIdx ? 14 : 210);
            vx[i] += ((mdx / dist) * push + mouse.vx * falloff * 0.28) * dt * 7.5;
            vy[i] += ((mdy / dist) * push + mouse.vy * falloff * 0.28) * dt * 7.5;
          }
        }
      }

      // 2. Elastic edge tether coupling so pulling/sweeping one node gently sways its cluster
      const eLen = edgeSrc.length;
      const tension = 1.9 * dt;
      for (let eIdx = 0; eIdx < eLen; eIdx += 1) {
        const u = edgeSrc[eIdx];
        const v = edgeDst[eIdx];
        const duX = curX[u] - baseX[u];
        const duY = curY[u] - baseY[u];
        const dvX = curX[v] - baseX[v];
        const dvY = curY[v] - baseY[v];
        if (u !== dragIdx) {
          vx[u] += (dvX - duX) * tension;
          vy[u] += (dvY - duY) * tension;
        }
        if (v !== dragIdx) {
          vx[v] += (duX - dvX) * tension;
          vy[v] += (duY - dvY) * tension;
        }
      }

      // 3. Decay cursor velocity + integrate & apply pure GPU transforms
      mouse.vx *= 0.84;
      mouse.vy *= 0.84;

      const els = nodeElsRef.current;
      for (let i = 0; i < n; i += 1) {
        if (i !== dragIdx) {
          vx[i] *= damp;
          vy[i] *= damp;
          curX[i] += vx[i] * dt;
          curY[i] += vy[i] * dt;
        }
        const el = els.get(nodes[i].id);
        if (el) {
          el.style.transform = `translate3d(${curX[i].toFixed(1)}px, ${curY[i].toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
      }

      // 4. Sync single batched SVG base edge path with moving nodes
      const pathEl = basePathRef.current;
      if (pathEl) {
        for (let eIdx = 0; eIdx < eLen; eIdx += 1) {
          const u = edgeSrc[eIdx];
          const v = edgeDst[eIdx];
          edgePathParts[eIdx] = `M${Math.round(curX[u])} ${Math.round(curY[u])}L${Math.round(curX[v])} ${Math.round(curY[v])}`;
        }
        pathEl.setAttribute("d", edgePathParts.join(""));
      }

      // 5. Sync highlighted 1-hop ego edges
      if (egoLineElsRef.current.size > 0) {
        for (const entry of egoLineElsRef.current.values()) {
          const u = idxById.get(entry.src);
          const v = idxById.get(entry.dst);
          if (u === undefined || v === undefined) continue;
          entry.el.setAttribute("x1", curX[u].toFixed(1));
          entry.el.setAttribute("y1", curY[u].toFixed(1));
          entry.el.setAttribute("x2", curX[v].toFixed(1));
          entry.el.setAttribute("y2", curY[v].toFixed(1));
        }
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      running = false;
      window.cancelAnimationFrame(rafId);
    };
  }, [nodes, edges, positions, worldSize.width, worldSize.height, spacingMultiplier]);

  const flushTransform = useCallback(() => {
    rafRef.current = null;
    const world = worldRef.current;
    if (!world) return;
    const { x, y, zoom } = cameraRef.current;
    world.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${zoom.toFixed(4)})`;
    world.dataset.zoomTier = zoom < 0.42 ? "far" : zoom < 0.78 ? "mid" : "near";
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
    (target: CameraState, durationMs = 280) => {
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
      const vp = viewportRef.current;
      if (!vp) return;
      const phys = physicsRef.current;
      const idx = phys?.idxById.get(nodeId);
      const px = phys && idx !== undefined ? phys.curX[idx] : positions[nodeId]?.x;
      const py = phys && idx !== undefined ? phys.curY[idx] : positions[nodeId]?.y;
      if (px === undefined || py === undefined) return;
      const rect = vp.getBoundingClientRect();
      const targetZoom = clampZoom(Math.max(cameraRef.current.zoom, 0.92));
      const topInset = getTopInset();
      const availH = Math.max(120, rect.height - topInset);
      const centerY = topInset + availH / 2;
      animateCameraTo({
        x: rect.width / 2 - px * targetZoom,
        y: centerY - py * targetZoom,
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

  const openAtLibraryScale = useCallback(
    (animate = false) => {
      const vp = viewportRef.current;
      if (!vp || nodes.length === 0) return;
      const rect = vp.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const next = computeInitialCamera(positions, nodes, rect.width, rect.height, getTopInset());
      if (animate) animateCameraTo(next);
      else setCameraImmediate(next);
    },
    [nodes, positions, getTopInset, animateCameraTo, setCameraImmediate]
  );

  // Open at exact 100% Library poster scale when graph data or spacing loads/changes
  const initViewKey = `${apiUrl}|${spacingMode}|${nodes.length}|${worldSize.width}x${worldSize.height}`;
  useEffect(() => {
    if (nodes.length === 0) return;
    const id = window.requestAnimationFrame(() => openAtLibraryScale(false));
    return () => window.cancelAnimationFrame(id);
  }, [initViewKey, nodes.length, openAtLibraryScale]);

  // Keep current camera center anchored smoothly across fullscreen/window resizes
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
        const cur = cameraRef.current;
        const centerWX = (prevW / 2 - cur.x) / cur.zoom;
        const centerWY = (prevH / 2 - cur.y) / cur.zoom;
        prevW = width;
        prevH = height;
        setCameraImmediate({
          x: width / 2 - centerWX * cur.zoom,
          y: height / 2 - centerWY * cur.zoom,
          zoom: cur.zoom,
        });
      }
    });
    ro.observe(vp);
    return () => ro.disconnect();
  }, [setCameraImmediate]);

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
      } else if (!typing && e.key === " ") {
        e.preventDefault();
        setMotionEnabled((m) => !m);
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

  // Cleanup pending timers / animations on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current != null) window.cancelAnimationFrame(rafRef.current);
      if (animRafRef.current != null) window.cancelAnimationFrame(animRafRef.current);
      if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current);
    };
  }, []);

  const handleNodeEnter = useCallback((id: string) => {
    if (dragRef.current.active || nodeDragRef.current?.active) return;
    if (hoverTimerRef.current != null) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => {
      setHoveredId(id);
    }, 30);
  }, []);

  const handleNodeLeave = useCallback((id: string) => {
    if (hoverTimerRef.current != null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredId((cur) => (cur === id ? null : cur));
  }, []);

  const handleNodeSelect = useCallback((id: string) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setSelectedId((prev) => {
      const next = prev === id ? null : id;
      if (next) setInspectorOpen(true);
      return next;
    });
  }, []);

  const handleNodeFocusZoom = useCallback(
    (id: string) => {
      setSelectedId(id);
      setInspectorOpen(true);
      focusNodeById(id);
    },
    [focusNodeById]
  );

  const handleNodeDragStart = useCallback((id: string, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const idx = physicsRef.current?.idxById.get(id);
    if (idx === undefined) return;
    e.stopPropagation();
    suppressClickRef.current = false;
    nodeDragRef.current = {
      active: true,
      moved: false,
      id,
      idx,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
    };
  }, []);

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
    openAtLibraryScale(true);
  }, [openAtLibraryScale]);

  const updateMouseWorld = useCallback((clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = cameraRef.current;
    const wx = (sx - cam.x) / cam.zoom;
    const wy = (sy - cam.y) / cam.zoom;
    const m = mouseWorldRef.current;
    if (m.active) {
      m.vx = Math.max(-900, Math.min(900, (wx - m.x) * 28));
      m.vy = Math.max(-900, Math.min(900, (wy - m.y) * 28));
    } else {
      m.vx = 0;
      m.vy = 0;
    }
    m.sx = sx;
    m.sy = sy;
    m.x = wx;
    m.y = wy;
    m.active = true;
  }, []);

  const handleViewportPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      updateMouseWorld(e.clientX, e.clientY);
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
        nodeDragRef.current = null;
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
    },
    [cancelAnimation, updateMouseWorld]
  );

  const handleViewportPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      updateMouseWorld(e.clientX, e.clientY);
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

      const nd = nodeDragRef.current;
      if (nd?.active && nd.pointerId === e.pointerId) {
        const ddx = e.clientX - nd.startClientX;
        const ddy = e.clientY - nd.startClientY;
        if (!nd.moved && Math.hypot(ddx, ddy) > 4) {
          nd.moved = true;
          suppressClickRef.current = true;
          if (viewportRef.current) {
            viewportRef.current.dataset.dragging = "true";
            try {
              viewportRef.current.setPointerCapture?.(e.pointerId);
            } catch {
              // Ignore capture failures if pointer already ended.
            }
          }
        }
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
    },
    [scheduleTransform, updateMouseWorld]
  );

  const endPointer = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    if (nodeDragRef.current?.active && nodeDragRef.current.pointerId === e.pointerId) {
      nodeDragRef.current = null;
      if (viewportRef.current) viewportRef.current.dataset.dragging = "false";
      return;
    }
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
          value={String(maxNodes)}
          onChange={(e) =>
            setMaxNodes(e.target.value === "all" ? "all" : Number(e.target.value))
          }
          className="input-control"
          style={{ fontSize: "0.78rem", minWidth: "120px" }}
          aria-label="Visible node limit"
        >
          <option value="all">All nodes</option>
          <option value="60">Up to 60</option>
          <option value="100">Up to 100</option>
          <option value="160">Up to 160</option>
          <option value="250">Up to 250</option>
          <option value="400">Up to 400</option>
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
            className={motionEnabled ? "btn-primary btn-sm" : "btn-secondary btn-sm"}
            onClick={() => setMotionEnabled((m) => !m)}
            title={motionEnabled ? "Pause ambient motion (Space)" : "Resume ambient motion (Space)"}
            aria-label={motionEnabled ? "Pause ambient motion" : "Resume ambient motion"}
            style={{ gap: "4px", display: "inline-flex", alignItems: "center" }}
          >
            {motionEnabled ? <Pause size={13} /> : <Play size={13} />}
            <span>{motionEnabled ? "Live" : "Paused"}</span>
          </button>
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
            Move your cursor to ripple the constellation, drag any poster to tug its links, click to inspect, or double-click to fly in.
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
                  width: "68px",
                  height: "96px",
                  objectFit: "cover",
                  borderRadius: "7px",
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
              {(selectedEgo ?? []).slice(0, 48).map(({ node: nb, edge }) => (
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
            mouseWorldRef.current.active = false;
            if (hoverTimerRef.current != null) {
              window.clearTimeout(hoverTimerRef.current);
              hoverTimerRef.current = null;
            }
            setHoveredId(null);
          }}
        >
          {/* Ambient cursor-tracking nebula glow (GPU compositor only) */}
          <div ref={glowRef} className="mlg-cursor-glow" aria-hidden="true" />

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
              {/* Single batched SVG (1x1 overflow-visible avoids massive bitmap allocation on 10k+ world canvases) */}
              <svg
                width={1}
                height={1}
                className="mlg-edges-svg"
                aria-hidden="true"
              >
                <path
                  ref={basePathRef}
                  d=""
                  fill="none"
                  stroke="#a5b4fc"
                  strokeOpacity={focusEgo ? 0.06 : 0.28}
                  strokeWidth={1.15}
                  vectorEffect="non-scaling-stroke"
                />
                {focusId &&
                  focusEgo &&
                  focusEgo.linked.map(({ node: nb, edge }) => {
                    const color = NODE_META[nb.type === "media" ? nodeById.get(focusId)?.type ?? "media" : nb.type].color;
                    return (
                      <line
                        key={edge.id}
                        ref={(el) => {
                          if (el) {
                            egoLineElsRef.current.set(edge.id, { el, src: edge.source, dst: edge.target });
                          } else {
                            egoLineElsRef.current.delete(edge.id);
                          }
                        }}
                        x1={positions[edge.source]?.x ?? 0}
                        y1={positions[edge.source]?.y ?? 0}
                        x2={positions[edge.target]?.x ?? 0}
                        y2={positions[edge.target]?.y ?? 0}
                        stroke={color}
                        strokeOpacity={0.94}
                        strokeWidth={2.2}
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  })}
              </svg>

              {/* Moving Hub pills & large poster cards */}
              <div className="mlg-nodes-layer">
                {hubNodes.map((node) => {
                  const isNeighbor = !focusEgo || focusEgo.neighborIds.has(node.id);
                  return (
                    <GraphHubNode
                      key={node.id}
                      node={node}
                      isSelected={activeSelectedId === node.id}
                      isFocused={focusId === node.id}
                      isNeighbor={isNeighbor}
                      hasFocus={Boolean(focusEgo)}
                      registerEl={registerNodeEl}
                      onEnter={handleNodeEnter}
                      onLeave={handleNodeLeave}
                      onSelect={handleNodeSelect}
                      onFocusZoom={handleNodeFocusZoom}
                      onDragStart={handleNodeDragStart}
                    />
                  );
                })}

                {mediaNodes.map((node) => {
                  const isNeighbor = !focusEgo || focusEgo.neighborIds.has(node.id);
                  return (
                    <GraphMediaNode
                      key={node.id}
                      node={node}
                      posterSrc={resolvePosterSrc(node)}
                      isSelected={activeSelectedId === node.id}
                      isFocused={focusId === node.id}
                      isNeighbor={isNeighbor}
                      hasFocus={Boolean(focusEgo)}
                      registerEl={registerNodeEl}
                      onPosterError={handlePosterError}
                      onEnter={handleNodeEnter}
                      onLeave={handleNodeLeave}
                      onSelect={handleNodeSelect}
                      onFocusZoom={handleNodeFocusZoom}
                      onDragStart={handleNodeDragStart}
                    />
                  );
                })}
              </div>
            </div>
          )}

          <div className="mlg-hint-pill">
            {nodes.length} nodes · {edges.length} links · Move cursor to ripple · Drag poster to pull · Space pause · F full screen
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
          min-height: 540px;
          height: clamp(560px, 72vh, 860px);
          border-radius: 12px;
          background-color: #050608;
          background-image:
            radial-gradient(circle at 22% 30%, rgba(99, 102, 241, 0.11), transparent 46%),
            radial-gradient(circle at 78% 72%, rgba(251, 191, 36, 0.06), transparent 48%),
            radial-gradient(rgba(255, 255, 255, 0.065) 1px, transparent 1px);
          background-size: 100% 100%, 100% 100%, 30px 30px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: inset 0 0 80px rgba(0, 0, 0, 0.85);
          cursor: grab;
          user-select: none;
          touch-action: none;
          contain: strict;
        }
        .mlg-cursor-glow {
          position: absolute;
          top: 0;
          left: 0;
          width: 560px;
          height: 560px;
          border-radius: 50%;
          pointer-events: none;
          opacity: 0;
          background: radial-gradient(circle, rgba(129, 140, 248, 0.14) 0%, rgba(251, 191, 36, 0.05) 38%, transparent 70%);
          transition: opacity 280ms ease;
          will-change: transform, opacity;
          z-index: 1;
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
          position: relative;
          z-index: 5;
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
          z-index: 4;
          transform-origin: 0 0;
          will-change: transform;
          contain: layout style;
        }
        .mlg-edges-svg {
          position: absolute;
          top: 0;
          left: 0;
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
          will-change: transform;
          contain: layout style;
        }
        .mlg-nodes-layer :global(.mlg-dimmed) {
          opacity: 0.14;
        }
        .mlg-nodes-layer :global(.mlg-hub) {
          display: inline-flex;
          align-items: center;
          gap: 11px;
          padding: 12px 24px;
          border-radius: 999px;
          border-width: 2.5px;
          border-style: solid;
          color: #f8fafc;
          font-size: 20px;
          font-weight: 600;
          white-space: nowrap;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.65);
        }
        .mlg-nodes-layer :global(.mlg-hub-major) {
          padding: 14px 28px;
          font-size: 24px;
          font-weight: 700;
        }
        .mlg-nodes-layer :global(.mlg-hub.mlg-selected) {
          border-width: 3.5px;
          box-shadow: 0 0 0 6px rgba(251, 191, 36, 0.28), 0 16px 38px rgba(0, 0, 0, 0.8);
        }
        .mlg-nodes-layer :global(.mlg-hub-dot) {
          width: 12px;
          height: 12px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .mlg-nodes-layer :global(.mlg-media) {
          display: flex;
          flex-direction: column;
          align-items: center;
        }
        .mlg-nodes-layer :global(.mlg-poster-frame) {
          border-radius: 12px;
          border-width: 2.5px;
          border-style: solid;
          background: #131620;
          overflow: hidden;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: transform 140ms ease;
        }
        .mlg-nodes-layer :global(.mlg-media.mlg-focused .mlg-poster-frame),
        .mlg-nodes-layer :global(.mlg-media:hover .mlg-poster-frame) {
          transform: scale(1.08);
        }
        .mlg-nodes-layer :global(.mlg-poster-img) {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
          pointer-events: none;
        }
        .mlg-nodes-layer :global(.mlg-poster-fallback) {
          font-size: 42px;
          font-weight: 800;
          color: #e2e8f0;
          letter-spacing: 0.04em;
        }
        .mlg-nodes-layer :global(.mlg-media-label) {
          position: absolute;
          top: calc(100% + 9px);
          left: 50%;
          transform: translateX(-50%);
          padding: 4px 12px;
          border-radius: 999px;
          background: rgba(5, 6, 8, 0.92);
          border: 1px solid rgba(255, 255, 255, 0.18);
          color: #f8fafc;
          font-size: 15px;
          font-weight: 600;
          max-width: 220px;
          overflow: hidden;
          text-overflow: ellipsis;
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
          padding: 11px 22px;
          font-size: 21px;
        }
        .mlg-world[data-label-mode="auto"][data-zoom-tier="far"][data-has-focus="false"] :global(.mlg-hub-dot) {
          width: 12px;
          height: 12px;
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
          max-height: clamp(560px, 72vh, 860px);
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
