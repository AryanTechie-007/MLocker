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
  { label: string; color: string; radius: number }
> = {
  media: { label: "Titles", color: "var(--accent)", radius: 11 },
  franchise: { label: "Franchises", color: "#a78bfa", radius: 14 },
  collection: { label: "Collections", color: "#34d399", radius: 13 },
  smart_collection: { label: "Smart Lists", color: "#2dd4bf", radius: 11 },
  genre: { label: "Genres", color: "#60a5fa", radius: 9 },
  tag: { label: "Tags", color: "#fbbf24", radius: 8 },
  journal: { label: "Journal", color: "#f472b6", radius: 8 },
  release: { label: "Releases", color: "#fb923c", radius: 9 },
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

const CANVAS_W = 920;
const CANVAS_H = 560;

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
  const [maxNodes, setMaxNodes] = useState(90);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
    () => computeGraphLayout(nodes, edges, CANVAS_W, CANVAS_H, 85),
    [nodes, edges]
  );

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;

  const ego = useMemo(() => {
    if (!selectedNode) return null;
    const neighborIds = new Set<string>([selectedNode.id]);
    const linked: { node: GraphNode; edge: GraphEdge }[] = [];
    for (const edge of edges) {
      if (edge.source === selectedNode.id) {
        const nb = nodeById.get(edge.target);
        if (nb) {
          neighborIds.add(nb.id);
          linked.push({ node: nb, edge });
        }
      } else if (edge.target === selectedNode.id) {
        const nb = nodeById.get(edge.source);
        if (nb) {
          neighborIds.add(nb.id);
          linked.push({ node: nb, edge });
        }
      }
    }
    return { neighborIds, linked };
  }, [selectedNode, edges, nodeById]);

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
            <div
              key={stat.label}
              className="surface-card"
              style={{ padding: "10px 12px" }}
            >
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
      <div
        className="surface-card"
        style={{
          padding: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
        }}
      >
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
            style={{ fontSize: "0.82rem", width: "130px" }}
            aria-label="Maximum visible nodes"
          >
            <option value={50}>Up to 50 nodes</option>
            <option value={90}>Up to 90 nodes</option>
            <option value={150}>Up to 150 nodes</option>
            <option value={220}>Up to 220 nodes</option>
          </select>

          <div style={{ display: "flex", gap: "4px", marginLeft: "auto" }}>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.min(2.6, Math.round((z + 0.25) * 100) / 100))}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn size={14} />
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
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

        {/* Layer pills */}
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
                    background: active ? "#fff" : meta.color,
                    opacity: active ? 0.92 : 0.75,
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

      {/* Main Canvas + Inspector Grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr) 300px",
          gap: "12px",
          alignItems: "stretch",
        }}
        className="graph-workspace-grid"
      >
        <div
          className="surface-card"
          style={{
            position: "relative",
            overflow: "hidden",
            minHeight: "480px",
            height: "560px",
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
          }}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.12 : -0.12;
            setZoom((z) => Math.max(0.5, Math.min(2.6, Math.round((z + delta) * 100) / 100)));
          }}
        >
          {loading && !data ? (
            <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: "0.86rem" }}>
              Building library knowledge graph…
            </div>
          ) : error ? (
            <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--status-dropped)", fontSize: "0.86rem" }}>
              {getErrorMessage(error, "Failed to load library graph")}
            </div>
          ) : nodes.length === 0 ? (
            <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", color: "var(--text-muted)", fontSize: "0.86rem" }}>
              <Network size={28} />
              <span>No nodes match your current filters.</span>
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
              style={{ width: "100%", height: "100%", display: "block" }}
              role="img"
              aria-label="Interactive library knowledge graph"
            >
              <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
                {/* Edges */}
                {edges.map((edge) => {
                  const p1 = positions[edge.source];
                  const p2 = positions[edge.target];
                  if (!p1 || !p2) return null;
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
                      stroke={highlighted && ego ? "var(--accent)" : "var(--text-muted)"}
                      strokeOpacity={ego ? (highlighted ? 0.85 : 0.08) : 0.28}
                      strokeWidth={highlighted && ego ? 1.8 : 1}
                    />
                  );
                })}

                {/* Nodes */}
                {nodes.map((node) => {
                  const p = positions[node.id];
                  if (!p) return null;
                  const meta = NODE_META[node.type];
                  const isSelected = selectedNode?.id === node.id;
                  const isNeighbor = !ego || ego.neighborIds.has(node.id);
                  const r = meta.radius + Math.min(6, Math.floor(node.degree / 3));
                  const shortLabel =
                    node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label;
                  const showLabel = isSelected || (ego && isNeighbor) || nodes.length <= 55 || node.degree >= 4;

                  return (
                    <g
                      key={node.id}
                      data-node-id={node.id}
                      transform={`translate(${p.x} ${p.y})`}
                      style={{ cursor: "pointer", opacity: isNeighbor ? 1 : 0.18 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId((prev) => (prev === node.id ? null : node.id));
                      }}
                    >
                      {isSelected && (
                        <circle
                          r={r + 6}
                          fill="none"
                          stroke="var(--accent)"
                          strokeWidth={2}
                          strokeOpacity={0.9}
                        />
                      )}
                      <circle
                        r={r}
                        fill={meta.color}
                        stroke="var(--bg-main)"
                        strokeWidth={1.6}
                      />
                      {showLabel && (
                        <text
                          y={r + 12}
                          textAnchor="middle"
                          fontSize={isSelected ? 11.5 : 9.5}
                          fontWeight={isSelected ? 700 : 500}
                          fill="var(--text-main)"
                          style={{ pointerEvents: "none" }}
                        >
                          {shortLabel}
                        </text>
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
              bottom: "8px",
              left: "10px",
              fontSize: "0.7rem",
              color: "var(--text-muted)",
              pointerEvents: "none",
              background: "var(--bg-elevated)",
              padding: "3px 8px",
              borderRadius: "999px",
              border: "1px solid var(--border-subtle)",
            }}
          >
            Showing {nodes.length} nodes · {edges.length} links · Drag to pan · Scroll to zoom · Click a node to inspect
          </div>
        </div>

        {/* Inspector Sidebar */}
        <aside
          className="surface-card"
          style={{
            padding: "14px",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            maxHeight: "560px",
            overflowY: "auto",
          }}
        >
          {!selectedNode ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", color: "var(--text-secondary)", fontSize: "0.82rem" }}>
              <div style={{ fontWeight: 700, color: "var(--text-main)", fontSize: "0.92rem", display: "flex", alignItems: "center", gap: "6px" }}>
                <Network size={16} style={{ color: "var(--accent)" }} /> Node Inspector
              </div>
              <p style={{ margin: 0 }}>
                Click any node in the graph to highlight its direct 1-hop neighborhood across titles, franchises, collections, genres, tags, journal notes, and release reminders.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "4px" }}>
                {ALL_LAYER_TYPES.map((t) => (
                  <div key={t} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.76rem" }}>
                    <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: NODE_META[t].color, flexShrink: 0 }} />
                    <span style={{ color: "var(--text-main)" }}>{NODE_META[t].label}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "8px" }}>
                <div>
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
                  <h3 style={{ margin: "2px 0 0", fontSize: "1rem", fontWeight: 700, color: "var(--text-main)" }}>
                    {selectedNode.label}
                  </h3>
                </div>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  onClick={() => setSelectedId(null)}
                  style={{ padding: "4px", fontSize: "0.72rem" }}
                >
                  Clear
                </button>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", fontSize: "0.74rem", color: "var(--text-secondary)" }}>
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
                <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>
                  {selectedNode.subtitle}
                </div>
              )}

              {selectedNode.snippet && (
                <div
                  style={{
                    fontSize: "0.78rem",
                    color: "var(--text-secondary)",
                    background: "var(--bg-subtle)",
                    padding: "8px 10px",
                    borderRadius: "6px",
                    border: "1px solid var(--border-subtle)",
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

              <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "8px" }}>
                <div style={{ fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)", marginBottom: "6px" }}>
                  Connected Nodes ({ego?.linked.length ?? 0})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
                  {(ego?.linked ?? []).slice(0, 30).map(({ node: nb, edge }) => (
                    <button
                      key={edge.id}
                      type="button"
                      className="btn-ghost"
                      onClick={() => setSelectedId(nb.id)}
                      style={{
                        justifyContent: "space-between",
                        padding: "5px 8px",
                        fontSize: "0.78rem",
                        textAlign: "left",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: "6px",
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                        <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: NODE_META[nb.type].color, flexShrink: 0 }} />
                        <span style={{ color: "var(--text-main)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {nb.label}
                        </span>
                      </span>
                      <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", flexShrink: 0 }}>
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
