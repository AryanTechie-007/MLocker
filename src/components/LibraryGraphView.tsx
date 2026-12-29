"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Network,
  RotateCcw,
  Search,
  ZoomIn,
  ZoomOut,
  ArrowUpRight,
  Sparkles,
} from "lucide-react";
import {
  computeGraphLayout,
  type GraphEdge,
  type GraphNode,
  type GraphNodeType,
  type GraphStats,
} from "@/lib/domain/library-graph";
import { apiFetch, getErrorMessage } from "@/lib/api-client";
import { useApi } from "@/lib/use-api";

interface GraphApiResponse {
  graph: { nodes: GraphNode[]; edges: GraphEdge[] };
  stats: GraphStats;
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

const CANVAS_W = 1200;
const CANVAS_H = 760;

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

function safeClipId(nodeId: string): string {
  return `clip-${nodeId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
}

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [brokenPosters, setBrokenPosters] = useState<Record<string, "direct" | "hidden">>({});
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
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

  const positions = useMemo(
    () => computeGraphLayout(nodes, edges, CANVAS_W, CANVAS_H, 60),
    [nodes, edges]
  );

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;
  const focusId = selectedId ?? hoveredId;
  const focusNode = focusId ? nodeById.get(focusId) ?? null : null;

  const buildEgo = (center: GraphNode | null) => {
    if (!center) return null;
    const neighborIds = new Set<string>([center.id]);
    const linked: { node: GraphNode; edge: GraphEdge }[] = [];
    for (const edge of edges) {
      if (edge.source === center.id) {
        const nb = nodeById.get(edge.target);
        if (nb) {
          neighborIds.add(nb.id);
          linked.push({ node: nb, edge });
        }
      } else if (edge.target === center.id) {
        const nb = nodeById.get(edge.source);
        if (nb) {
          neighborIds.add(nb.id);
          linked.push({ node: nb, edge });
        }
      }
    }
    return { neighborIds, linked };
  };

  const ego = useMemo(() => buildEgo(focusNode), [focusNode, edges, nodeById]); // eslint-disable-line react-hooks/exhaustive-deps
  const selectedEgo = useMemo(() => buildEgo(selectedNode), [selectedNode, edges, nodeById]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolvePosterSrc = (node: GraphNode): string | null => {
    const raw = node.posterUrl;
    if (!raw) return null;
    const failState = brokenPosters[node.id];
    if (failState === "hidden") return null;
    if (failState === "direct") return /^https?:\/\//.test(raw) ? raw : null;
    return toCachedPosterSrc(raw);
  };

  const handlePosterError = (node: GraphNode) => {
    setBrokenPosters((prev) => {
      const cur = prev[node.id];
      if (!cur && node.posterUrl && /^https?:\/\//.test(node.posterUrl)) {
        return { ...prev, [node.id]: "direct" };
      }
      if (cur === "hidden") return prev;
      return { ...prev, [node.id]: "hidden" };
    });
  };

  const toggleLayer = (layer: GraphNodeType) => {
    setEnabledLayers((prev) => {
      if (prev.includes(layer)) {
        if (prev.length === 1) return prev;
        return prev.filter((l) => l !== layer);
      }
      return [...prev, layer];
    });
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSelectedId(null);
    setHoveredId(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {/* Summary Metrics */}
      {stats && (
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

      {/* Filter Toolbar */}
      <div className="surface-card" style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
          <div style={{ position: "relative", flex: "1 1 220px", minWidth: "180px" }}>
            <Search
              size={14}
              style={{
                position: "absolute",
                left: "10px",
                top: "50%",
                transform: "translateY(-50%)",
                color: "var(--text-muted)",
                pointerEvents: "none",
              }}
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, franchises, collections, notes..."
              className="input-control"
              style={{ width: "100%", paddingLeft: "30px", fontSize: "0.82rem" }}
            />
          </div>

          <select
            value={mediaType}
            onChange={(e) => setMediaType(e.target.value)}
            className="input-control"
            style={{ fontSize: "0.82rem", width: "150px" }}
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
            style={{ fontSize: "0.82rem", width: "136px" }}
            aria-label="Maximum visible nodes"
          >
            <option value={30}>Up to 30 nodes</option>
            <option value={60}>Up to 60 nodes</option>
            <option value={100}>Up to 100 nodes</option>
            <option value={160}>Up to 160 nodes</option>
          </select>

          <div style={{ display: "flex", gap: "4px", marginLeft: "auto" }}>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.min(2.8, Math.round((z + 0.25) * 100) / 100))}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn size={14} />
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.max(0.45, Math.round((z - 0.25) * 100) / 100))}
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut size={14} />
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
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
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
                  fontSize: "0.74rem",
                  padding: "4px 10px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <span
                  style={{
                    width: "8px",
                    height: "8px",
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
            style={{ marginLeft: "auto", fontSize: "0.74rem", display: "inline-flex", alignItems: "center", gap: "4px", color: "var(--accent)" }}
          >
            <Sparkles size={13} /> Ask AI Librarian
          </Link>
        </div>
      </div>

      {/* Main Black Observatory Canvas + Inspector */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) 310px",
          gap: "12px",
          alignItems: "stretch",
        }}
        className="graph-workspace-grid"
      >
        <div
          style={{
            position: "relative",
            overflow: "hidden",
            minHeight: "520px",
            height: "620px",
            borderRadius: "12px",
            backgroundColor: "#050608",
            backgroundImage:
              "radial-gradient(circle at 50% 45%, rgba(99, 102, 241, 0.08), transparent 62%), radial-gradient(rgba(255, 255, 255, 0.07) 1px, transparent 1px)",
            backgroundSize: "100% 100%, 28px 28px",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "inset 0 0 60px rgba(0, 0, 0, 0.85)",
            cursor: "grab",
            userSelect: "none",
          }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("[data-node-id]")) return;
            dragRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              origX: pan.x,
              origY: pan.y,
            };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.active) return;
            setPan({
              x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
              y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
            });
          }}
          onPointerUp={() => {
            dragRef.current.active = false;
          }}
          onPointerLeave={() => {
            dragRef.current.active = false;
            setHoveredId(null);
          }}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.12 : -0.12;
            setZoom((z) => Math.max(0.45, Math.min(2.8, Math.round((z + delta) * 100) / 100)));
          }}
        >
          {loading && !data ? (
            <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#9ca3af", fontSize: "0.88rem" }}>
              Building library knowledge graph…
            </div>
          ) : error ? (
            <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#f87171", fontSize: "0.88rem" }}>
              {getErrorMessage(error, "Failed to load library graph")}
            </div>
          ) : nodes.length === 0 ? (
            <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", color: "#9ca3af", fontSize: "0.88rem" }}>
              <Network size={30} />
              <span>No nodes match your current filters.</span>
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
              style={{ width: "100%", height: "100%", display: "block" }}
              role="img"
              aria-label="Interactive library knowledge graph"
            >
              <defs>
                {nodes
                  .filter((n) => n.type === "media")
                  .map((n) => {
                    const isFocused = focusId === n.id;
                    const pw = isFocused ? 46 : 38;
                    const ph = isFocused ? 64 : 52;
                    return (
                      <clipPath key={n.id} id={safeClipId(n.id)}>
                        <rect x={-pw / 2} y={-ph / 2} width={pw} height={ph} rx={7} ry={7} />
                      </clipPath>
                    );
                  })}
              </defs>

              <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
                {/* Edges */}
                {edges.map((edge) => {
                  const p1 = positions[edge.source];
                  const p2 = positions[edge.target];
                  if (!p1 || !p2) return null;
                  const targetNode = nodeById.get(edge.target);
                  const edgeColor = targetNode ? NODE_META[targetNode.type].color : "#94a3b8";
                  const highlighted =
                    !ego ||
                    (ego.neighborIds.has(edge.source) && ego.neighborIds.has(edge.target));
                  return (
                    <line
                      key={edge.id}
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={highlighted && ego ? edgeColor : "#cbd5e1"}
                      strokeOpacity={ego ? (highlighted ? 0.85 : 0.06) : 0.28}
                      strokeWidth={highlighted && ego ? 2.2 : 1.15}
                    />
                  );
                })}

                {/* Non-media hub pills first (so media posters layer neatly above thin stems) */}
                {nodes
                  .filter((n) => n.type !== "media")
                  .map((node) => {
                    const p = positions[node.id];
                    if (!p) return null;
                    const meta = NODE_META[node.type];
                    const isSelected = selectedId === node.id;
                    const isNeighbor = !ego || ego.neighborIds.has(node.id);
                    const text = node.label.length > 16 ? `${node.label.slice(0, 15)}…` : node.label;
                    const pillW = Math.max(66, Math.min(138, text.length * 6.8 + 20));
                    const pillH = node.type === "franchise" || node.type === "collection" ? 26 : 22;

                    return (
                      <g
                        key={node.id}
                        data-node-id={node.id}
                        transform={`translate(${p.x} ${p.y})`}
                        style={{ cursor: "pointer", opacity: isNeighbor ? 1 : 0.16, transition: "opacity 140ms ease" }}
                        onMouseEnter={() => setHoveredId(node.id)}
                        onMouseLeave={() => setHoveredId((cur) => (cur === node.id ? null : cur))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId((prev) => (prev === node.id ? null : node.id));
                        }}
                      >
                        <rect
                          x={-pillW / 2}
                          y={-pillH / 2}
                          width={pillW}
                          height={pillH}
                          rx={pillH / 2}
                          fill={meta.bg}
                          stroke={meta.color}
                          strokeWidth={isSelected ? 2.4 : 1.4}
                        />
                        <circle
                          cx={-pillW / 2 + 10}
                          cy={0}
                          r={3.5}
                          fill={meta.color}
                        />
                        <text
                          x={5}
                          y={3.8}
                          textAnchor="middle"
                          fontSize={10}
                          fontWeight={600}
                          fill="#f8fafc"
                          style={{ pointerEvents: "none" }}
                        >
                          {text}
                        </text>
                      </g>
                    );
                  })}

                {/* Media nodes with Title Posters */}
                {nodes
                  .filter((n) => n.type === "media")
                  .map((node) => {
                    const p = positions[node.id];
                    if (!p) return null;
                    const isSelected = selectedId === node.id;
                    const isFocused = focusId === node.id;
                    const isNeighbor = !ego || ego.neighborIds.has(node.id);
                    const pw = isFocused ? 46 : 38;
                    const ph = isFocused ? 64 : 52;
                    const ringColor = isSelected
                      ? "#fbbf24"
                      : (node.status && STATUS_RING[node.status]) || NODE_META.media.color;
                    const posterSrc = resolvePosterSrc(node);
                    const maxChars = nodes.length > 35 ? 14 : 18;
                    const shortLabel =
                      node.label.length > maxChars ? `${node.label.slice(0, maxChars - 1)}…` : node.label;
                    const pillW = Math.max(54, Math.min(132, shortLabel.length * 6.0 + 12));
                    const showLabel = isFocused || (ego && isNeighbor) || nodes.length <= 48 || zoom >= 0.9;

                    return (
                      <g
                        key={node.id}
                        data-node-id={node.id}
                        transform={`translate(${p.x} ${p.y})`}
                        style={{ cursor: "pointer", opacity: isNeighbor ? 1 : 0.16, transition: "opacity 140ms ease" }}
                        onMouseEnter={() => setHoveredId(node.id)}
                        onMouseLeave={() => setHoveredId((cur) => (cur === node.id ? null : cur))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId((prev) => (prev === node.id ? null : node.id));
                        }}
                      >
                        {isFocused && (
                          <rect
                            x={-pw / 2 - 4}
                            y={-ph / 2 - 4}
                            width={pw + 8}
                            height={ph + 8}
                            rx={10}
                            fill="none"
                            stroke={ringColor}
                            strokeWidth={2.2}
                            strokeOpacity={0.75}
                          />
                        )}
                        <rect
                          x={-pw / 2}
                          y={-ph / 2}
                          width={pw}
                          height={ph}
                          rx={7}
                          fill="#131620"
                          stroke={ringColor}
                          strokeWidth={isFocused ? 2.4 : 1.5}
                        />
                        {posterSrc ? (
                          <image
                            href={posterSrc}
                            x={-pw / 2}
                            y={-ph / 2}
                            width={pw}
                            height={ph}
                            preserveAspectRatio="xMidYMid slice"
                            clipPath={`url(#${safeClipId(node.id)})`}
                            onError={() => handlePosterError(node)}
                          />
                        ) : (
                          <text
                            y={4}
                            textAnchor="middle"
                            fontSize={12}
                            fontWeight={700}
                            fill="#e2e8f0"
                            style={{ pointerEvents: "none" }}
                          >
                            {getInitials(node.label)}
                          </text>
                        )}
                        {showLabel && (
                          <g transform={`translate(0 ${ph / 2 + 11})`}>
                            <rect
                              x={-pillW / 2}
                              y={-8.5}
                              width={pillW}
                              height={16}
                              rx={8}
                              fill="rgba(5, 6, 8, 0.9)"
                              stroke="rgba(255, 255, 255, 0.14)"
                              strokeWidth={0.8}
                            />
                            <text
                              y={3.2}
                              textAnchor="middle"
                              fontSize={9.2}
                              fontWeight={isFocused ? 700 : 500}
                              fill="#f8fafc"
                              style={{ pointerEvents: "none" }}
                            >
                              {shortLabel}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
              </g>
            </svg>
          )}
          <div
            style={{
              position: "absolute",
              bottom: "10px",
              left: "12px",
              fontSize: "0.7rem",
              color: "#cbd5e1",
              pointerEvents: "none",
              background: "rgba(5, 6, 8, 0.88)",
              padding: "4px 10px",
              borderRadius: "999px",
              border: "1px solid rgba(255, 255, 255, 0.14)",
            }}
          >
            {nodes.length} nodes · {edges.length} links · Drag to pan · Scroll to zoom · Hover or click any poster
          </div>
        </div>

        {/* Inspector Sidebar */}
        <aside
          style={{
            padding: "14px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            maxHeight: "620px",
            overflowY: "auto",
            borderRadius: "12px",
            backgroundColor: "#0a0c12",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            color: "#f8fafc",
          }}
        >
          {!selectedNode ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", color: "#cbd5e1", fontSize: "0.82rem" }}>
              <div style={{ fontWeight: 700, color: "#ffffff", fontSize: "0.94rem", display: "flex", alignItems: "center", gap: "6px" }}>
                <Network size={16} style={{ color: "#fbbf24" }} /> Node Inspector
              </div>
              <p style={{ margin: 0, lineHeight: 1.45 }}>
                Hover any poster or hub pill to preview its links. Click to pin its 1-hop neighborhood and inspect details.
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
                  style={{
                    background: "rgba(255,255,255,0.08)",
                    color: "#e2e8f0",
                    border: "1px solid rgba(255,255,255,0.14)",
                    borderRadius: "6px",
                    padding: "4px 8px",
                    fontSize: "0.7rem",
                    cursor: "pointer",
                  }}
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

              {selectedNode.type === "media" && selectedNode.refId && (
                <Link
                  href={`/media/${selectedNode.refId}`}
                  className="btn-primary btn-sm"
                  style={{ justifyContent: "center", gap: "6px" }}
                >
                  Open Title <ArrowUpRight size={14} />
                </Link>
              )}

              <div style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: "8px" }}>
                <div style={{ fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "#94a3b8", marginBottom: "6px" }}>
                  Connected Nodes ({selectedEgo?.linked.length ?? 0})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                  {(selectedEgo?.linked ?? []).slice(0, 30).map(({ node: nb, edge }) => (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => setSelectedId(nb.id)}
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
      </div>

      <style jsx>{`
        @media (max-width: 900px) {
          .graph-workspace-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </div>
  );
}
