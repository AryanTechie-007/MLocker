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
  posterUrl?: string | null;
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
      posterUrl: item.posterUrl ?? null,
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
  const cap =
    options.maxNodes != null
      ? Math.max(10, Math.min(2000, Math.floor(options.maxNodes)))
      : Infinity;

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
  const pool = [...pickedIds]
    .map((id) => nodeById.get(id))
    .filter((n): n is GraphNode => Boolean(n));

  let sorted: GraphNode[];
  if (pool.length <= cap) {
    sorted = pool;
  } else {
    // Budget slots so hubs (franchises, collections, genres, releases, journals, tags)
    // are NEVER starved out by a large library of 60+ media titles (which would yield 0 edges).
    const hubPriority = (t: GraphNodeType) => {
      switch (t) {
        case "franchise":
          return 0;
        case "collection":
          return 1;
        case "smart_collection":
          return 2;
        case "genre":
          return 3;
        case "release":
          return 4;
        case "journal":
          return 5;
        case "tag":
          return 6;
        default:
          return 9;
      }
    };

    const hubs = pool
      .filter((n) => n.type !== "media")
      .sort((a, b) => {
        const pa = hubPriority(a.type);
        const pb = hubPriority(b.type);
        if (pa !== pb) return pa - pb;
        if (b.degree !== a.degree) return b.degree - a.degree;
        return a.label.localeCompare(b.label);
      });

    const mediaPool = pool
      .filter((n) => n.type === "media")
      .sort((a, b) => {
        if (b.degree !== a.degree) return b.degree - a.degree;
        if ((b.isFavorite ? 1 : 0) !== (a.isFavorite ? 1 : 0)) {
          return (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
        }
        return (b.date ?? "").localeCompare(a.date ?? "") || a.label.localeCompare(b.label);
      });

    const hubBudget = Math.min(hubs.length, Math.max(6, Math.floor(cap * 0.32)));
    const keptHubs = hubs.slice(0, hubBudget);
    const keptHubIds = new Set(keptHubs.map((h) => h.id));

    // Prefer media nodes that connect to at least one kept hub so the constellation stays rich
    const linkedMediaSet = new Set<string>();
    for (const e of graph.edges) {
      if (keptHubIds.has(e.source)) linkedMediaSet.add(e.target);
      if (keptHubIds.has(e.target)) linkedMediaSet.add(e.source);
    }

    const mediaBudget = Math.max(0, cap - keptHubs.length);
    const keptMedia = mediaPool
      .slice()
      .sort((a, b) => {
        const aLink = linkedMediaSet.has(a.id) ? 1 : 0;
        const bLink = linkedMediaSet.has(b.id) ? 1 : 0;
        if (bLink !== aLink) return bLink - aLink;
        if (b.degree !== a.degree) return b.degree - a.degree;
        if ((b.isFavorite ? 1 : 0) !== (a.isFavorite ? 1 : 0)) {
          return (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
        }
        return (b.date ?? "").localeCompare(a.date ?? "") || a.label.localeCompare(b.label);
      })
      .slice(0, mediaBudget);

    sorted = [...keptHubs, ...keptMedia];
  }

  const kept = new Set(sorted.map((n) => n.id));
  const edges = graph.edges.filter((e) => kept.has(e.source) && kept.has(e.target));
  return { nodes: sorted, edges };
}

/**
 * Computes a spacious virtual world canvas size proportional to node count so
 * graphs of any size (15–300 nodes) preserve generous open breathing room
 * between posters, hub pills, and edges.
 */
export function computeGraphWorldSize(
  nodeCount: number,
  spacing = 1
): { width: number; height: number } {
  const count = Math.max(1, nodeCount);
  const s = Math.min(1.8, Math.max(0.65, Number.isFinite(spacing) ? spacing : 1));
  const aspect = 1.55;
  // Sized generously for exact Library poster cards (180×270px) + labels + orbital motion.
  const areaPerNode = 285000 * s * s;
  const totalArea = count * areaPerNode;
  const width = Math.max(2600, Math.min(20000, Math.round(Math.sqrt(totalArea * aspect))));
  const height = Math.max(1680, Math.min(13000, Math.round(width / aspect)));
  return { width, height };
}

/**
 * Deterministic spacious constellation layout (zero external libraries).
 *
 * Uses community-seeded golden-angle hubs, Float64Array force simulation with
 * degree-normalized springs and global soft repulsion, widescreen elliptical
 * gravity, uniform canvas-fill scaling, and box-aware collision resolution so
 * large libraries spread cleanly with tons of open free space.
 */
export function computeGraphLayout(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  width = 1200,
  height = 760,
  iterations = 60,
  spacing = 1
): Record<string, GraphPoint> {
  const pos: Record<string, GraphPoint> = {};
  const n = nodes.length;
  if (n === 0) return pos;

  const cx = width / 2;
  const cy = height / 2;
  if (n === 1) {
    pos[nodes[0].id] = { x: cx, y: cy };
    return pos;
  }

  const s = Math.min(1.8, Math.max(0.65, Number.isFinite(spacing) ? spacing : 1));
  const pad = Math.min(96, Math.max(24, Math.min(width, height) * 0.055));
  const usableW = Math.max(120, width - pad * 2);
  const usableH = Math.max(120, height - pad * 2);
  const aspect = Math.max(0.85, Math.min(2.1, usableW / usableH));
  const avgCell = Math.sqrt((usableW * usableH) / n);
  const targetSpacing = Math.max(38, avgCell * 0.78 * Math.min(1.25, Math.max(0.8, s)));

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const adj = new Map<string, string[]>();
  for (const node of nodes) adj.set(node.id, []);
  for (const e of edges) {
    if (!nodeById.has(e.source) || !nodeById.has(e.target) || e.source === e.target) continue;
    adj.get(e.source)!.push(e.target);
    adj.get(e.target)!.push(e.source);
  }

  const isHubNode = (node: GraphNode) => node.type !== "media";

  // 1. Partition into connected components
  const visited = new Set<string>();
  const multiComponents: GraphNode[][] = [];
  const singletons: GraphNode[] = [];

  for (const node of nodes) {
    if (visited.has(node.id)) continue;
    const queue = [node.id];
    visited.add(node.id);
    const comp: GraphNode[] = [];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const cur = nodeById.get(id)!;
      comp.push(cur);
      for (const nb of adj.get(id) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    if (comp.length === 1) singletons.push(comp[0]);
    else multiComponents.push(comp);
  }

  // Sort largest constellations first
  multiComponents.sort((a, b) => b.length - a.length || a[0].label.localeCompare(b[0].label));
  singletons.sort((a, b) => a.label.localeCompare(b.label));

  // Visual half-extents (exact 180×270 Library poster cards + title label + drift room)
  const rawRxMedia = Math.min(220, Math.max(22, targetSpacing * 0.42));
  const rawRyMedia = Math.min(255, Math.max(22, targetSpacing * 0.44));
  const rawRxHub = Math.min(220, Math.max(24, targetSpacing * 0.44));
  const rawRyHub = Math.min(115, Math.max(16, targetSpacing * 0.25));
  const fitFactor = Math.max(0.58, Math.min(1, avgCell / Math.max(1, rawRxMedia * 2.1)));
  const extXOf = (node: GraphNode) => (isHubNode(node) ? rawRxHub : rawRxMedia) * fitFactor;
  const extYOf = (node: GraphNode) => (isHubNode(node) ? rawRyHub : rawRyMedia) * fitFactor;

  const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

  // 2. Layout each connected component locally around (0, 0) using Float64Arrays
  const placedBoxes: Array<{
    comp: GraphNode[];
    lx: Float64Array;
    ly: Float64Array;
    halfW: number;
    halfH: number;
  }> = [];

  for (const comp of multiComponents) {
    const m = comp.length;
    const compIds = new Set(comp.map((c) => c.id));
    const ordered = comp.slice().sort((a, b) => {
      const aHub = a.type === "franchise" || a.type === "collection" || a.type === "genre" ? 1 : 0;
      const bHub = b.type === "franchise" || b.type === "collection" || b.type === "genre" ? 1 : 0;
      if (bHub !== aHub) return bHub - aHub;
      if (b.degree !== a.degree) return b.degree - a.degree;
      return a.label.localeCompare(b.label);
    });

    const localIdx = new Map<string, number>();
    ordered.forEach((node, idx) => localIdx.set(node.id, idx));

    const localDeg = new Int32Array(m);
    const srcIdx: number[] = [];
    const dstIdx: number[] = [];
    const seenEdge = new Set<string>();
    for (const e of edges) {
      if (!compIds.has(e.source) || !compIds.has(e.target) || e.source === e.target) continue;
      const u = localIdx.get(e.source);
      const v = localIdx.get(e.target);
      if (u === undefined || v === undefined) continue;
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      if (seenEdge.has(key)) continue;
      seenEdge.add(key);
      srcIdx.push(u);
      dstIdx.push(v);
      localDeg[u] += 1;
      localDeg[v] += 1;
    }

    const xs = new Float64Array(m);
    const ys = new Float64Array(m);
    const fx = new Float64Array(m);
    const fy = new Float64Array(m);

    // Community seeding: place hubs on a wide golden-angle spiral first, then orbit media around their anchor hub.
    const k = Math.max(48, targetSpacing * 1.08);
    const seeded = new Uint8Array(m);
    const hubIndices: number[] = [];
    for (let i = 0; i < m; i += 1) {
      if (isHubNode(ordered[i])) hubIndices.push(i);
    }

    if (hubIndices.length > 0) {
      const hubSpread = k * 1.15;
      hubIndices.forEach((hi, rank) => {
        const r = rank === 0 ? 0 : Math.sqrt(rank) * hubSpread;
        const angle = rank * GOLDEN_ANGLE;
        xs[hi] = Math.cos(angle) * r * Math.sqrt(aspect);
        ys[hi] = Math.sin(angle) * r / Math.sqrt(aspect);
        seeded[hi] = 1;
      });
    } else {
      xs[0] = 0;
      ys[0] = 0;
      seeded[0] = 1;
    }

    const orbitCount = new Int32Array(m);
    for (let i = 0; i < m; i += 1) {
      if (seeded[i]) continue;
      const neighbors = adj.get(ordered[i].id) ?? [];
      let anchor = -1;
      let bestScore = -1;
      for (const nbId of neighbors) {
        const nbIdx = localIdx.get(nbId);
        if (nbIdx === undefined || !seeded[nbIdx]) continue;
        const score = localDeg[nbIdx] * (isHubNode(ordered[nbIdx]) ? 2 : 1);
        if (score > bestScore) {
          bestScore = score;
          anchor = nbIdx;
        }
      }
      if (anchor >= 0) {
        const slot = orbitCount[anchor]++;
        const angle = slot * GOLDEN_ANGLE + anchor * 0.618;
        const r = k * (0.9 + Math.sqrt(slot + 1) * 0.42);
        xs[i] = xs[anchor] + Math.cos(angle) * r * Math.sqrt(aspect);
        ys[i] = ys[anchor] + Math.sin(angle) * r / Math.sqrt(aspect);
      } else {
        const r = Math.sqrt(i + 1) * k * 0.85;
        const angle = i * GOLDEN_ANGLE;
        xs[i] = Math.cos(angle) * r * Math.sqrt(aspect);
        ys[i] = Math.sin(angle) * r / Math.sqrt(aspect);
      }
      seeded[i] = 1;
    }

    // Force simulation with degree-normalized springs & global soft repulsion
    const iters = Math.max(18, Math.min(iterations, m > 320 ? 28 : 56));
    const kSq = k * k;
    const edgeCount = srcIdx.length;
    const maxDispCap = k * 0.5;
    const gX = 0.015 / aspect;
    const gY = 0.015 * aspect;

    for (let iter = 0; iter < iters; iter += 1) {
      const cooling = Math.max(0.08, 1 - iter / iters);
      fx.fill(0);
      fy.fill(0);

      // Global soft repulsion keeps clusters distinct and opens generous sightlines
      for (let i = 0; i < m; i += 1) {
        const xi = xs[i];
        const yi = ys[i];
        const hubI = isHubNode(ordered[i]) ? localDeg[i] : 0;
        for (let j = i + 1; j < m; j += 1) {
          const dx = xi - xs[j];
          const dy = yi - ys[j];
          const distSq = dx * dx + dy * dy + 1;
          const dist = Math.sqrt(distSq);
          const hubMax = Math.max(hubI, isHubNode(ordered[j]) ? localDeg[j] : 0);
          const hubBoost = 1 + Math.min(0.65, hubMax * 0.045);
          const rep = (kSq / (distSq + k * 0.4)) * hubBoost;
          const rfx = (dx / dist) * rep;
          const rfy = (dy / dist) * rep;
          fx[i] += rfx;
          fy[i] += rfy;
          fx[j] -= rfx;
          fy[j] -= rfy;
        }
      }

      // Degree-normalized spring attraction along edges prevents hub black holes
      for (let eIdx = 0; eIdx < edgeCount; eIdx += 1) {
        const u = srcIdx[eIdx];
        const v = dstIdx[eIdx];
        const dx = xs[u] - xs[v];
        const dy = ys[u] - ys[v];
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.1;
        const desiredLen = isHubNode(ordered[u]) && isHubNode(ordered[v]) ? k * 1.45 : k * 0.96;
        const minDeg = Math.max(1, Math.min(localDeg[u], localDeg[v]));
        const pull = ((dist - desiredLen) * 0.065) / Math.sqrt(minDeg);
        const sfx = (dx / dist) * pull;
        const sfy = (dy / dist) * pull;
        fx[u] -= sfx;
        fy[u] -= sfy;
        fx[v] += sfx;
        fy[v] += sfy;
      }

      // Gentle elliptical gravity matching canvas aspect ratio
      const maxDisp = maxDispCap * cooling;
      for (let i = 0; i < m; i += 1) {
        let dfx = fx[i] - xs[i] * gX;
        let dfy = fy[i] - ys[i] * gY;
        const mag = Math.sqrt(dfx * dfx + dfy * dfy) || 1;
        if (mag > maxDisp) {
          dfx = (dfx / mag) * maxDisp;
          dfy = (dfy / mag) * maxDisp;
        }
        xs[i] += dfx;
        ys[i] += dfy;
      }
    }

    // Re-center and measure bounding box
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < m; i += 1) {
      const ex = extXOf(ordered[i]);
      const ey = extYOf(ordered[i]);
      if (xs[i] - ex < minX) minX = xs[i] - ex;
      if (xs[i] + ex > maxX) maxX = xs[i] + ex;
      if (ys[i] - ey < minY) minY = ys[i] - ey;
      if (ys[i] + ey > maxY) maxY = ys[i] + ey;
    }
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    for (let i = 0; i < m; i += 1) {
      xs[i] -= midX;
      ys[i] -= midY;
    }
    placedBoxes.push({
      comp: ordered,
      lx: xs,
      ly: ys,
      halfW: Math.max(48, (maxX - minX) / 2),
      halfH: Math.max(48, (maxY - minY) / 2),
    });
  }

  // 3. Place connected components cleanly using shelf packing
  let cursorX = 0;
  let cursorY = 0;
  let rowH = 0;
  const compGap = Math.max(36, targetSpacing * 0.85);
  const rows: Array<Array<{ box: (typeof placedBoxes)[number]; ox: number; oy: number }>> = [[]];

  for (const box of placedBoxes) {
    const bw = box.halfW * 2;
    const bh = box.halfH * 2;
    if (cursorX > 0 && cursorX + bw > usableW) {
      cursorX = 0;
      cursorY += rowH + compGap;
      rowH = 0;
      rows.push([]);
    }
    rows[rows.length - 1].push({ box, ox: cursorX + box.halfW, oy: cursorY + box.halfH });
    cursorX += bw + compGap;
    rowH = Math.max(rowH, bh);
  }

  const totalCompH = placedBoxes.length > 0 ? cursorY + rowH : 0;
  let compBottomY = pad;

  for (const row of rows) {
    if (row.length === 0) continue;
    const last = row[row.length - 1];
    const rowWidth = last.ox + last.box.halfW;
    const startX = cx - rowWidth / 2;
    const topOffset = singletons.length === 0 ? cy - totalCompH / 2 : pad;
    for (const entry of row) {
      const ox = startX + entry.ox;
      const oy = topOffset + entry.oy;
      const { comp, lx, ly } = entry.box;
      for (let i = 0; i < comp.length; i += 1) {
        pos[comp[i].id] = { x: ox + lx[i], y: oy + ly[i] };
      }
      compBottomY = Math.max(compBottomY, oy + entry.box.halfH);
    }
  }

  // 4. Place isolated/unconnected nodes in a spacious staggered starfield grid
  if (singletons.length > 0) {
    const startY = placedBoxes.length > 0 ? compBottomY + Math.max(48, targetSpacing * 0.8) : pad;
    const cols = Math.max(
      2,
      Math.min(
        singletons.length,
        Math.ceil(Math.sqrt(singletons.length * aspect))
      )
    );
    const cellX = Math.max(44, Math.min(targetSpacing * 1.18, usableW / Math.max(1, cols)));
    const gridW = (Math.min(cols, singletons.length) - 1) * cellX;
    const rowCount = Math.ceil(singletons.length / cols);
    const availableGridH = Math.max(180, height - startY - pad);
    const cellY = Math.max(
      44,
      Math.min(targetSpacing * 1.02, placedBoxes.length === 0 ? availableGridH / Math.max(1, rowCount) : targetSpacing * 1.02)
    );
    const totalGridH = (rowCount - 1) * cellY;
    const baseY = placedBoxes.length === 0 ? cy - totalGridH / 2 : startY;

    singletons.forEach((node, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const itemsInRow = row === rowCount - 1 ? singletons.length - row * cols : cols;
      const rowW = (itemsInRow - 1) * cellX;
      const rowOffset = (gridW - rowW) / 2;
      const staggerX = row % 2 === 1 ? cellX * 0.14 : -cellX * 0.14;
      pos[node.id] = {
        x: cx - gridW / 2 + rowOffset + col * cellX + (itemsInRow > 1 ? staggerX : 0),
        y: baseY + row * cellY,
      };
    });
  }

  // 5. Uniformly fit layout into canvas bounds (allowing modest scale-up so big canvases stay airy)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const p = pos[node.id];
    const ex = extXOf(node);
    const ey = extYOf(node);
    if (p.x - ex < minX) minX = p.x - ex;
    if (p.x + ex > maxX) maxX = p.x + ex;
    if (p.y - ey < minY) minY = p.y - ey;
    if (p.y + ey > maxY) maxY = p.y + ey;
  }
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const maxScale = n <= 4 ? 1 : 1.75;
  const scale = Math.min(maxScale, usableW / spanX, usableH / spanY);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;

  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const exArr = new Float64Array(n);
  const eyArr = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const p = pos[nodes[i].id];
    px[i] = cx + (p.x - midX) * scale;
    py[i] = cy + (p.y - midY) * scale;
    exArr[i] = extXOf(nodes[i]);
    eyArr[i] = extYOf(nodes[i]);
  }

  // 6. Box/ellipse-aware collision resolution so cards + labels never overlap
  const minBoundX = Math.max(24, pad * 0.55);
  const maxBoundX = width - minBoundX;
  const minBoundY = Math.max(24, pad * 0.55);
  const maxBoundY = height - minBoundY;

  for (let pass = 0; pass < 48; pass += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const sepX = exArr[i] + exArr[j];
        const sepY = eyArr[i] + eyArr[j];
        let dx = px[i] - px[j];
        let dy = py[i] - py[j];
        const adx = Math.abs(dx);
        const ady = Math.abs(dy);
        if (adx >= sepX || ady >= sepY) continue;
        if (adx < 0.01 && ady < 0.01) {
          dx = (i % 2 === 0 ? 1 : -1) * 0.5;
          dy = (j % 2 === 0 ? 0.5 : -0.5);
        }
        const ox = (sepX - adx) * 0.54;
        const oy = (sepY - ady) * 0.54;
        // Push gently along the shallower overlap axis to preserve organic shape
        if (ox / sepX <= oy / sepY) {
          const sign = dx >= 0 ? 1 : -1;
          px[i] = Math.min(maxBoundX, Math.max(minBoundX, px[i] + sign * ox));
          px[j] = Math.min(maxBoundX, Math.max(minBoundX, px[j] - sign * ox));
        } else {
          const sign = dy >= 0 ? 1 : -1;
          py[i] = Math.min(maxBoundY, Math.max(minBoundY, py[i] + sign * oy));
          py[j] = Math.min(maxBoundY, Math.max(minBoundY, py[j] - sign * oy));
        }
        moved = true;
      }
    }
    if (!moved) break;
  }

  for (let i = 0; i < n; i += 1) {
    pos[nodes[i].id] = {
      x: Math.min(width - 24, Math.max(24, px[i])),
      y: Math.min(height - 24, Math.max(24, py[i])),
    };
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
