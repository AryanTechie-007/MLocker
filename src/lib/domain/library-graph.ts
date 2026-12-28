/**
 * Pure Domain: MLocker Personal Knowledge Graph & GraphRAG Retriever.
 *
 * Builds an interconnected node-and-edge graph across ALL MLocker entities
 * (UserMedia, Genres, Tags, Collections, SmartCollections, Franchises,
 * JournalEntries, RatingHistory, ProgressLog, PlannedEntries, ActivitySessions,
 * MediaUnits, MediaEvents, ProviderRefs, CustomAchievements).
 *
 * Zero Next.js / Electron / Prisma imports — pure, deterministic, unit-testable.
 */

import type { GroundedLibrarianItem } from "./assistant-grounding";

export type GraphNodeType =
  | "media"
  | "genre"
  | "tag"
  | "collection"
  | "smart_collection"
  | "franchise"
  | "journal"
  | "release";

export type GraphEdgeType =
  | "in_genre"
  | "has_tag"
  | "in_collection"
  | "part_of_franchise"
  | "has_journal"
  | "has_plan";

export interface GraphNode {
  id: string;
  type: GraphNodeType;
  label: string;
  /** Underlying database id when applicable (e.g. UserMedia.id). */
  refId?: string;
  mediaType?: string;
  status?: string;
  rating?: number | null;
  repeatCount?: number;
  isFavorite?: boolean;
  year?: number | null;
  progressLabel?: string;
  sessionHours?: number;
  unitCount?: number;
  eventCount?: number;
  lastActivityAt?: string | null;
  subtitle?: string;
  snippet?: string;
  date?: string | null;
  degree: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: GraphEdgeType;
  label?: string;
}

export interface GraphCollectionInput {
  id: string;
  name: string;
  description: string | null;
  itemIds: string[];
}

export interface GraphSmartCollectionInput {
  id: string;
  name: string;
  description: string | null;
}

export interface GraphFranchiseEntryInput {
  userMediaId: string | null;
  title: string;
  mediaType: string;
  relationType: string;
  chronologicalOrder: number;
  releaseOrder: number;
}

export interface GraphFranchiseInput {
  id: string;
  name: string;
  description: string | null;
  entries: GraphFranchiseEntryInput[];
}

export interface GraphJournalInput {
  id: string;
  userMediaId: string;
  entryType: string;
  unitLabel: string | null;
  title: string | null;
  body: string;
  isSpoiler: boolean;
  createdAt: string;
}

export interface GraphRatingEventInput {
  userMediaId: string;
  rating: number | null;
  isRewatch: boolean;
  note: string | null;
  recordedAt: string;
}

export interface GraphProgressLogInput {
  userMediaId: string;
  field: string;
  previousValue: string | null;
  newValue: string | null;
  recordedAt: string;
}

export interface GraphPlannedEntryInput {
  id: string;
  userMediaId: string | null;
  title: string;
  mediaType: string;
  scheduledAt: string;
  label: string | null;
  kind: string;
  completed: boolean;
}

export interface GraphAchievementSummary {
  total: number;
  unlocked: number;
  titles: string[];
}

export interface LibraryGraphInput {
  items: GroundedLibrarianItem[];
  collections: GraphCollectionInput[];
  smartCollections: GraphSmartCollectionInput[];
  franchises: GraphFranchiseInput[];
  journalEntries: GraphJournalInput[];
  ratingHistory: GraphRatingEventInput[];
  progressLogs: GraphProgressLogInput[];
  plannedEntries: GraphPlannedEntryInput[];
  sessionSecondsByMedia: Record<string, number>;
  providersByMedia: Record<string, string[]>;
  achievements?: GraphAchievementSummary;
}

export interface GraphStats {
  nodeCount: number;
  edgeCount: number;
  mediaCount: number;
  genreCount: number;
  tagCount: number;
  collectionCount: number;
  smartCollectionCount: number;
  franchiseCount: number;
  journalCount: number;
  plannedCount: number;
  totalSessionHours: number;
  totalEvents: number;
  totalUnits: number;
  totalRewatches: number;
  ratingHistoryCount: number;
  progressLogCount: number;
}

export interface LibraryGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: GraphStats;
}

export interface SubgraphResult {
  matchedMediaIds: string[];
  nodesConsulted: number;
  edgesTraversed: number;
  sourcesUsed: string[];
  factLines: string[];
}

export interface GraphPoint {
  x: number;
  y: number;
}

function normKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function formatProgress(item: GroundedLibrarianItem): string {
  if (item.mediaType === "anime" || item.mediaType === "tv") {
    return `Ep ${item.watchedEpisodes}${item.totalEpisodes ? `/${item.totalEpisodes}` : ""}`;
  }
  if (item.mediaType === "manga" || item.mediaType === "novel" || item.mediaType === "book") {
    return `Ch ${item.readChapters}${item.totalChapters ? `/${item.totalChapters}` : ""}`;
  }
  if (item.mediaType === "game") {
    return `${item.hoursPlayed}h`;
  }
  return item.status.replace(/_/g, " ");
}

function dateDay(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return new Date(ms).toISOString().slice(0, 10);
}

export function buildLibraryGraph(input: LibraryGraphInput): LibraryGraph {
  const nodeMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();

  const ensureNode = (node: Omit<GraphNode, "degree">) => {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, { ...node, degree: 0 });
    }
  };

  const addEdge = (source: string, target: string, type: GraphEdgeType, label?: string) => {
    if (!nodeMap.has(source) || !nodeMap.has(target) || source === target) return;
    const edgeId = `${source}|${type}|${target}`;
    if (!edgeMap.has(edgeId)) {
      edgeMap.set(edgeId, { id: edgeId, source, target, type, label });
    }
  };

  let totalSessionSeconds = 0;
  let totalEvents = 0;
  let totalUnits = 0;
  let totalRewatches = 0;

  // 1. Media nodes + Genre / Tag nodes & edges
  for (const item of input.items) {
    const mediaNodeId = `media:${item.id}`;
    const sec = input.sessionSecondsByMedia[item.id] ?? 0;
    const sessionHours = Math.round((sec / 3600) * 10) / 10;
    totalSessionSeconds += sec;
    totalEvents += item.eventCount;
    totalUnits += item.unitCount;
    totalRewatches += item.repeatCount;

    const providers = input.providersByMedia[item.id] ?? [];
    ensureNode({
      id: mediaNodeId,
      type: "media",
      label: item.title,
      refId: item.id,
      mediaType: item.mediaType,
      status: item.status,
      rating: item.rating,
      repeatCount: item.repeatCount,
      isFavorite: item.isFavorite,
      progressLabel: formatProgress(item),
      sessionHours,
      unitCount: item.unitCount,
      eventCount: item.eventCount,
      lastActivityAt: item.lastActivityAt ?? item.endDate ?? item.updatedAt,
      subtitle: providers.length > 0 ? `Synced: ${providers.slice(0, 3).join(", ")}` : undefined,
      snippet: item.lastNote ? item.lastNote.slice(0, 120) : undefined,
      date: dateDay(item.lastActivityAt ?? item.endDate ?? item.updatedAt) || null,
    });

    for (const rawGenre of item.genres) {
      const clean = rawGenre.trim();
      const key = normKey(clean);
      if (!key) continue;
      const gId = `genre:${key}`;
      ensureNode({ id: gId, type: "genre", label: clean });
      addEdge(mediaNodeId, gId, "in_genre");
    }

    for (const rawTag of item.tags) {
      const clean = rawTag.trim();
      const key = normKey(clean);
      if (!key) continue;
      const tId = `tag:${key}`;
      ensureNode({ id: tId, type: "tag", label: clean });
      addEdge(mediaNodeId, tId, "has_tag");
    }
  }

  // 2. Collections & items
  for (const col of input.collections) {
    const colId = `col:${col.id}`;
    ensureNode({
      id: colId,
      type: "collection",
      label: col.name,
      refId: col.id,
      snippet: col.description ?? undefined,
      subtitle: `${col.itemIds.length} title(s)`,
    });
    for (const itemId of col.itemIds) {
      addEdge(`media:${itemId}`, colId, "in_collection");
    }
  }

  // 3. Smart collections (standalone metadata nodes for assistant discovery)
  for (const sc of input.smartCollections) {
    ensureNode({
      id: `scol:${sc.id}`,
      type: "smart_collection",
      label: sc.name,
      refId: sc.id,
      snippet: sc.description ?? undefined,
      subtitle: "Smart Collection",
    });
  }

  // 4. Franchises & relationship edges
  for (const fr of input.franchises) {
    const frId = `fr:${fr.id}`;
    ensureNode({
      id: frId,
      type: "franchise",
      label: fr.name,
      refId: fr.id,
      snippet: fr.description ?? undefined,
      subtitle: `${fr.entries.length} linked work(s)`,
    });
    for (const entry of fr.entries) {
      if (entry.userMediaId) {
        addEdge(`media:${entry.userMediaId}`, frId, "part_of_franchise", entry.relationType);
      }
    }
  }

  // 5. Journal entries linked to titles
  for (const j of input.journalEntries) {
    const mediaNodeId = `media:${j.userMediaId}`;
    if (!nodeMap.has(mediaNodeId)) continue;
    const jId = `jrn:${j.id}`;
    const label = j.title?.trim() || `${j.entryType}${j.unitLabel ? ` · ${j.unitLabel}` : ""}`;
    ensureNode({
      id: jId,
      type: "journal",
      label,
      refId: j.userMediaId,
      subtitle: j.isSpoiler ? `${j.entryType} · spoiler` : j.entryType,
      snippet: j.isSpoiler ? "[spoiler note stored]" : j.body.slice(0, 120),
      date: dateDay(j.createdAt) || null,
    });
    addEdge(mediaNodeId, jId, "has_journal", j.entryType);
  }

  // 6. Planned sessions & release reminders
  for (const p of input.plannedEntries) {
    const pId = `pln:${p.id}`;
    ensureNode({
      id: pId,
      type: "release",
      label: p.title,
      refId: p.userMediaId ?? undefined,
      mediaType: p.mediaType,
      subtitle: p.completed ? `${p.kind} · completed` : p.label?.trim() || p.kind,
      date: dateDay(p.scheduledAt) || null,
    });
    if (p.userMediaId) {
      addEdge(`media:${p.userMediaId}`, pId, "has_plan", p.kind);
    }
  }

  // Recompute degrees cleanly from deduplicated edges
  for (const edge of edgeMap.values()) {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    if (src) src.degree += 1;
    if (dst) dst.degree += 1;
  }

  const nodes = [...nodeMap.values()];
  const edges = [...edgeMap.values()];

  const countType = (t: GraphNodeType) => nodes.filter((n) => n.type === t).length;
  const stats: GraphStats = {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    mediaCount: countType("media"),
    genreCount: countType("genre"),
    tagCount: countType("tag"),
    collectionCount: countType("collection"),
    smartCollectionCount: countType("smart_collection"),
    franchiseCount: countType("franchise"),
    journalCount: countType("journal"),
    plannedCount: countType("release"),
    totalSessionHours: Math.round((totalSessionSeconds / 3600) * 10) / 10,
    totalEvents,
    totalUnits,
    totalRewatches,
    ratingHistoryCount: input.ratingHistory.length,
    progressLogCount: input.progressLogs.length,
  };

  return { nodes, edges, stats };
}

export function filterLibraryGraph(
  graph: LibraryGraph,
  options: {
    allowedTypes?: GraphNodeType[];
    mediaType?: string | null;
    query?: string;
    maxNodes?: number;
  }
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const allowed = options.allowedTypes?.length ? new Set(options.allowedTypes) : null;
  const mediaFilter = options.mediaType?.trim().toLowerCase() || null;
  const q = options.query?.trim().toLowerCase() || "";
  const cap = Math.max(10, Math.min(300, Math.floor(options.maxNodes ?? 120)));

  const candidates = graph.nodes.filter((n) => {
    if (allowed && !allowed.has(n.type)) return false;
    if (mediaFilter && n.type === "media" && n.mediaType !== mediaFilter) return false;
    if (q) {
      const hay = `${n.label} ${n.subtitle ?? ""} ${n.snippet ?? ""} ${n.mediaType ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // If filtering by query/mediaType, include 1-hop neighbors that match allowedTypes so connections stay visible.
  const pickedIds = new Set(candidates.map((n) => n.id));
  if (q || mediaFilter) {
    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    for (const e of graph.edges) {
      const srcHit = pickedIds.has(e.source);
      const dstHit = pickedIds.has(e.target);
      if (srcHit && !dstHit) {
        const targetNode = nodeById.get(e.target);
        if (targetNode && (!allowed || allowed.has(targetNode.type))) {
          pickedIds.add(targetNode.id);
        }
      } else if (dstHit && !srcHit) {
        const srcNode = nodeById.get(e.source);
        if (srcNode && (!allowed || allowed.has(srcNode.type))) {
          pickedIds.add(srcNode.id);
        }
      }
    }
  }

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const sorted = [...pickedIds]
    .map((id) => nodeById.get(id))
    .filter((n): n is GraphNode => Boolean(n))
    .sort((a, b) => {
      // Keep media + hubs prominent when capping large graphs
      const aBoost = a.type === "franchise" || a.type === "collection" ? 2 : a.type === "media" ? 1 : 0;
      const bBoost = b.type === "franchise" || b.type === "collection" ? 2 : b.type === "media" ? 1 : 0;
      if (bBoost !== aBoost) return bBoost - aBoost;
      if (b.degree !== a.degree) return b.degree - a.degree;
      return a.label.localeCompare(b.label);
    })
    .slice(0, cap);

  const kept = new Set(sorted.map((n) => n.id));
  const edges = graph.edges.filter((e) => kept.has(e.source) && kept.has(e.target));
  return { nodes: sorted, edges };
}

/**
 * Deterministic force-directed layout (zero external libraries, reproducible).
 */
export function computeGraphLayout(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  width = 900,
  height = 560,
  iterations = 90
): Record<string, GraphPoint> {
  const pos: Record<string, GraphPoint> = {};
  const disp: Record<string, GraphPoint> = {};
  const n = nodes.length;
  if (n === 0) return pos;

  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.36;

  // Deterministic ring initialization grouped by node type
  nodes.forEach((node, idx) => {
    const angle = (2 * Math.PI * idx) / n;
    const typeRing =
      node.type === "franchise" || node.type === "collection"
        ? 0.55
        : node.type === "genre" || node.type === "tag"
          ? 0.92
          : 0.78;
    pos[node.id] = {
      x: cx + Math.cos(angle) * radius * typeRing,
      y: cy + Math.sin(angle) * radius * typeRing,
    };
    disp[node.id] = { x: 0, y: 0 };
  });

  if (n === 1) {
    pos[nodes[0].id] = { x: cx, y: cy };
    return pos;
  }

  const area = width * height;
  const k = Math.sqrt(area / Math.max(1, n)) * 0.65;
  const pad = 42;

  for (let iter = 0; iter < iterations; iter += 1) {
    const temp = Math.max(2, (width / 10) * (1 - iter / iterations));

    for (const node of nodes) {
      disp[node.id].x = 0;
      disp[node.id].y = 0;
    }

    // Repulsive forces
    for (let i = 0; i < n; i += 1) {
      const u = nodes[i];
      for (let j = i + 1; j < n; j += 1) {
        const v = nodes[j];
        const dx = pos[u.id].x - pos[v.id].x;
        const dy = pos[u.id].y - pos[v.id].y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const force = (k * k) / dist;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        disp[u.id].x += fx;
        disp[u.id].y += fy;
        disp[v.id].x -= fx;
        disp[v.id].y -= fy;
      }
    }

    // Attractive forces along edges
    for (const edge of edges) {
      const pu = pos[edge.source];
      const pv = pos[edge.target];
      if (!pu || !pv) continue;
      const dx = pu.x - pv.x;
      const dy = pu.y - pv.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const force = (dist * dist) / (k * 1.15);
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      disp[edge.source].x -= fx;
      disp[edge.source].y -= fy;
      disp[edge.target].x += fx;
      disp[edge.target].y += fy;
    }

    // Gentle centering gravity + clamped displacement
    for (const node of nodes) {
      const d = disp[node.id];
      d.x += (cx - pos[node.id].x) * 0.04;
      d.y += (cy - pos[node.id].y) * 0.04;
      const dist = Math.sqrt(d.x * d.x + d.y * d.y) || 0.01;
      const step = Math.min(dist, temp);
      pos[node.id].x = Math.min(width - pad, Math.max(pad, pos[node.id].x + (d.x / dist) * step));
      pos[node.id].y = Math.min(height - pad, Math.max(pad, pos[node.id].y + (d.y / dist) * step));
    }
  }

  return pos;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "what", "when", "where", "which",
  "have", "from", "about", "some", "more", "like", "than", "then", "give", "show",
  "find", "list", "please", "can", "you", "my", "me", "in", "on", "of", "to", "is",
  "are", "or", "be", "at", "an", "a", "do", "it", "did", "was", "were", "all",
]);

function queryTerms(query: string): string[] {
  return [...new Set(
    query
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
  )];
}

/**
 * GraphRAG Subgraph Retriever: traverses the full LibraryGraph across all
 * MLocker data sources and returns a compact, grounded fact block sized for
 * small local models (qwen2.5:1.5b, llama3.2, etc.).
 */
export function retrieveRelevantSubgraph(
  graph: LibraryGraph,
  input: LibraryGraphInput,
  query: string,
  maxMedia = 12
): SubgraphResult {
  const terms = queryTerms(query);
  const lower = query.toLowerCase();
  const sources = new Set<string>(["Media"]);
  const mediaNodes = graph.nodes.filter((n) => n.type === "media");
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  // Adjacency index for fast 1-hop traversal
  const neighbors = new Map<string, { node: GraphNode; edge: GraphEdge }[]>();
  for (const edge of graph.edges) {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (!src || !dst) continue;
    if (!neighbors.has(src.id)) neighbors.set(src.id, []);
    if (!neighbors.has(dst.id)) neighbors.set(dst.id, []);
    neighbors.get(src.id)!.push({ node: dst, edge });
    neighbors.get(dst.id)!.push({ node: src, edge });
  }

  // Score media nodes using direct metadata + connected hubs + journal text
  const scored = mediaNodes.map((node) => {
    let score = 0;
    const titleLower = node.label.toLowerCase();
    for (const t of terms) {
      if (titleLower === t) score += 30;
      else if (titleLower.includes(t)) score += 14;
      if ((node.mediaType ?? "").includes(t)) score += 5;
      if ((node.snippet ?? "").toLowerCase().includes(t)) score += 6;
    }

    const adj = neighbors.get(node.id) ?? [];
    for (const { node: nb } of adj) {
      const nbLower = nb.label.toLowerCase();
      const snLower = (nb.snippet ?? "").toLowerCase();
      for (const t of terms) {
        if (nbLower.includes(t)) score += nb.type === "franchise" || nb.type === "collection" ? 12 : 6;
        if (snLower.includes(t)) score += 8;
      }
    }

    if (node.status === "in_progress") score += 1.5;
    if (node.isFavorite) score += 1;
    if (node.repeatCount && node.repeatCount > 0) score += 1;
    return { node, score };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.node.date ?? "").localeCompare(a.node.date ?? "") || a.node.label.localeCompare(b.node.label);
  });

  const topMedia = scored.slice(0, Math.max(1, maxMedia)).map((s) => s.node);
  const factLines: string[] = [];
  let edgesTraversed = 0;
  const consultedNodeIds = new Set<string>();

  for (const m of topMedia) {
    consultedNodeIds.add(m.id);
    const adj = neighbors.get(m.id) ?? [];
    const cols: string[] = [];
    const franchises: string[] = [];
    const genres: string[] = [];
    const journals: string[] = [];
    const plans: string[] = [];

    for (const { node: nb, edge } of adj) {
      edgesTraversed += 1;
      consultedNodeIds.add(nb.id);
      if (nb.type === "collection") {
        cols.push(nb.label);
        sources.add("Collections");
      } else if (nb.type === "franchise") {
        franchises.push(edge.label ? `${nb.label} (${edge.label})` : nb.label);
        sources.add("Franchises");
      } else if (nb.type === "genre") {
        genres.push(nb.label);
      } else if (nb.type === "journal") {
        journals.push(nb.snippet ? `${nb.label}: "${nb.snippet.slice(0, 70)}"` : nb.label);
        sources.add("Journal");
      } else if (nb.type === "release") {
        plans.push(`${nb.label}${nb.date ? ` (${nb.date})` : ""}`);
        sources.add("Releases");
      }
    }

    if ((m.sessionHours ?? 0) > 0) sources.add("Sessions");
    if ((m.eventCount ?? 0) > 0 || (m.unitCount ?? 0) > 0) sources.add("History");

    const bits = [
      m.mediaType,
      m.status?.replace(/_/g, " "),
      m.progressLabel,
      m.date ? `date:${m.date}` : null,
      m.rating != null ? `rating:${m.rating}/10` : null,
      m.repeatCount && m.repeatCount > 0 ? `repeats:${m.repeatCount}` : null,
      m.sessionHours && m.sessionHours > 0 ? `tracked:${m.sessionHours}h` : null,
      genres.length ? `genres:${genres.slice(0, 3).join("/")}` : null,
      cols.length ? `collections:${cols.slice(0, 2).join("/")}` : null,
      franchises.length ? `franchise:${franchises.slice(0, 2).join("/")}` : null,
      journals.length ? `journal:${journals[0]}` : null,
      plans.length ? `planned:${plans[0]}` : null,
    ].filter(Boolean);
    factLines.push(`- ${m.label} (${bits.join(", ")})`);
  }

  // Append global hub summaries when the user asks about those domains
  if (/collection|list|smart/.test(lower) && (input.collections.length || input.smartCollections.length)) {
    sources.add("Collections");
    if (input.collections.length) {
      factLines.push(
        `COLLECTIONS (${input.collections.length}): ${input.collections.slice(0, 8).map((c) => `${c.name} (${c.itemIds.length})`).join(", ")}`
      );
    }
    if (input.smartCollections.length) {
      factLines.push(
        `SMART COLLECTIONS (${input.smartCollections.length}): ${input.smartCollections.slice(0, 6).map((c) => c.name).join(", ")}`
      );
    }
  }

  if (/franchise|series|order|prequel|sequel|spinoff|adaptation|universe/.test(lower) && input.franchises.length) {
    sources.add("Franchises");
    for (const fr of input.franchises.slice(0, 5)) {
      const ordered = fr.entries
        .slice()
        .sort((a, b) => a.chronologicalOrder - b.chronologicalOrder || a.releaseOrder - b.releaseOrder)
        .slice(0, 6)
        .map((e) => `${e.title} [${e.relationType}]`);
      factLines.push(`FRANCHISE "${fr.name}": ${ordered.join(" -> ")}`);
    }
  }

  if (/release|upcoming|calendar|reminder|schedule|planned/.test(lower) && input.plannedEntries.length) {
    sources.add("Releases");
    const upcoming = input.plannedEntries
      .filter((p) => !p.completed)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .slice(0, 6)
      .map((p) => `${p.title} (${dateDay(p.scheduledAt) || "TBD"})`);
    if (upcoming.length) factLines.push(`UPCOMING RELEASES: ${upcoming.join(", ")}`);
  }

  if (/journal|note|quote|scene|wrote|diary|review/.test(lower) && input.journalEntries.length) {
    sources.add("Journal");
    const nonSpoiler = input.journalEntries.filter((j) => !j.isSpoiler).slice(0, 4);
    for (const j of nonSpoiler) {
      factLines.push(`JOURNAL (${dateDay(j.createdAt)}): "${j.body.slice(0, 90)}"`);
    }
  }

  if (/hour|time|session|stat|total|goal|achievement/.test(lower)) {
    sources.add("Sessions");
    factLines.push(`TOTAL TRACKED SESSION TIME: ${graph.stats.totalSessionHours}h across ${graph.stats.mediaCount} titles.`);
    if (input.achievements && input.achievements.total > 0) {
      factLines.push(
        `GOALS/ACHIEVEMENTS: ${input.achievements.unlocked}/${input.achievements.total} unlocked.`
      );
    }
  }

  return {
    matchedMediaIds: topMedia.map((m) => m.refId ?? m.id),
    nodesConsulted: consultedNodeIds.size,
    edgesTraversed,
    sourcesUsed: [...sources],
    factLines,
  };
}
