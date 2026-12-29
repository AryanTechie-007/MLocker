package com.medialocker.app.core.domain

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

data class GraphMediaNodeInput(
    val id: String,
    val title: String,
    val mediaType: String,
    val status: String,
    val rating: Double? = null,
    val repeatCount: Int = 0,
    val genres: List<String> = emptyList(),
    val tags: List<String> = emptyList(),
)

data class GraphCollectionNodeInput(
    val id: String,
    val name: String,
    val itemIds: List<String> = emptyList(),
)

data class LibraryGraphNode(
    val id: String,
    val type: String, // "media" | "genre" | "tag" | "collection"
    val label: String,
    val refId: String? = null,
    val mediaType: String? = null,
    val status: String? = null,
    val rating: Double? = null,
    val repeatCount: Int = 0,
    val degree: Int = 0,
)

data class LibraryGraphEdge(
    val id: String,
    val source: String,
    val target: String,
    val type: String, // "in_genre" | "has_tag" | "in_collection"
)

data class LibraryGraphStats(
    val nodeCount: Int,
    val edgeCount: Int,
    val mediaCount: Int,
    val genreCount: Int,
    val tagCount: Int,
    val collectionCount: Int,
)

data class LibraryGraphData(
    val nodes: List<LibraryGraphNode>,
    val edges: List<LibraryGraphEdge>,
    val stats: LibraryGraphStats,
)

data class GraphPoint(val x: Float, val y: Float)

data class ConstellationLayout(
    val positions: Map<String, GraphPoint>,
    val width: Float,
    val height: Float,
)

/**
 * Pure Kotlin parity port of `src/lib/domain/library-graph.ts`.
 * Verified against `shared/fixtures/library-graph-v510.json`.
 */
object LibraryGraphEngine {
    private fun normKey(raw: String): String =
        raw.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()

    fun build(
        items: List<GraphMediaNodeInput>,
        collections: List<GraphCollectionNodeInput> = emptyList(),
    ): LibraryGraphData {
        val nodes = LinkedHashMap<String, LibraryGraphNode>()
        val edges = LinkedHashMap<String, LibraryGraphEdge>()

        fun ensureNode(node: LibraryGraphNode) {
            if (!nodes.containsKey(node.id)) nodes[node.id] = node
        }

        fun addEdge(source: String, target: String, type: String) {
            if (!nodes.containsKey(source) || !nodes.containsKey(target) || source == target) return
            val id = "$source|$type|$target"
            if (!edges.containsKey(id)) {
                edges[id] = LibraryGraphEdge(id = id, source = source, target = target, type = type)
            }
        }

        for (item in items) {
            val mediaId = "media:${item.id}"
            ensureNode(
                LibraryGraphNode(
                    id = mediaId,
                    type = "media",
                    label = item.title,
                    refId = item.id,
                    mediaType = item.mediaType,
                    status = item.status,
                    rating = item.rating,
                    repeatCount = item.repeatCount,
                )
            )
            for (g in item.genres) {
                val clean = g.trim()
                val key = normKey(clean)
                if (key.isEmpty()) continue
                val gId = "genre:$key"
                ensureNode(LibraryGraphNode(id = gId, type = "genre", label = clean))
                addEdge(mediaId, gId, "in_genre")
            }
            for (t in item.tags) {
                val clean = t.trim()
                val key = normKey(clean)
                if (key.isEmpty()) continue
                val tId = "tag:$key"
                ensureNode(LibraryGraphNode(id = tId, type = "tag", label = clean))
                addEdge(mediaId, tId, "has_tag")
            }
        }

        for (col in collections) {
            val colId = "col:${col.id}"
            ensureNode(LibraryGraphNode(id = colId, type = "collection", label = col.name, refId = col.id))
            for (itemId in col.itemIds) {
                addEdge("media:$itemId", colId, "in_collection")
            }
        }

        val degreeMap = mutableMapOf<String, Int>()
        for (edge in edges.values) {
            degreeMap[edge.source] = (degreeMap[edge.source] ?: 0) + 1
            degreeMap[edge.target] = (degreeMap[edge.target] ?: 0) + 1
        }

        val finalNodes = nodes.values.map { it.copy(degree = degreeMap[it.id] ?: 0) }
        val finalEdges = edges.values.toList()
        val stats = LibraryGraphStats(
            nodeCount = finalNodes.size,
            edgeCount = finalEdges.size,
            mediaCount = finalNodes.count { it.type == "media" },
            genreCount = finalNodes.count { it.type == "genre" },
            tagCount = finalNodes.count { it.type == "tag" },
            collectionCount = finalNodes.count { it.type == "collection" },
        )
        return LibraryGraphData(nodes = finalNodes, edges = finalEdges, stats = stats)
    }

    /**
     * Deterministic radial layout for Compose Canvas rendering (normalized 0..1 coordinates).
     */
    fun radialLayout(nodes: List<LibraryGraphNode>): Map<String, GraphPoint> {
        val result = mutableMapOf<String, GraphPoint>()
        if (nodes.isEmpty()) return result
        val count = nodes.size
        nodes.forEachIndexed { idx, node ->
            val angle = (2.0 * PI * idx) / count
            val r = when (node.type) {
                "collection" -> 0.20f
                "media" -> 0.34f
                else -> 0.44f
            }
            result[node.id] = GraphPoint(
                x = (0.5 + cos(angle) * r).toFloat(),
                y = (0.5 + sin(angle) * r).toFloat(),
            )
        }
        return result
    }

    /**
     * Spacious deterministic constellation layout in virtual world coordinates
     * so mobile users can pan, pinch-zoom, and inspect clusters with generous free space.
     */
    fun constellationLayout(
        nodes: List<LibraryGraphNode>,
        edges: List<LibraryGraphEdge>,
        spacingMultiplier: Float = 1f,
    ): ConstellationLayout {
        if (nodes.isEmpty()) return ConstellationLayout(emptyMap(), 900f, 650f)
        val s = spacingMultiplier.coerceIn(0.7f, 1.6f)
        val n = nodes.size
        val aspect = 1.25f
        val areaPerNode = 88000f * s * s
        val worldW = max(1200f * s, min(8600f, sqrt(n * areaPerNode * aspect)))
        val worldH = max(960f * s, min(6880f, worldW / aspect))
        val cx = worldW / 2f
        val cy = worldH / 2f

        if (n == 1) {
            return ConstellationLayout(mapOf(nodes[0].id to GraphPoint(cx, cy)), worldW, worldH)
        }

        val pad = min(84f, max(36f, min(worldW, worldH) * 0.06f))
        val usableW = max(200f, worldW - pad * 2f)
        val usableH = max(200f, worldH - pad * 2f)
        val avgCell = sqrt((usableW * usableH) / n)
        val targetSpacing = max(84f, avgCell * 0.80f * s.coerceIn(0.85f, 1.25f))
        val k = targetSpacing * 1.05f
        val kSq = k * k
        val golden = PI * (3.0 - sqrt(5.0))

        val idxById = HashMap<String, Int>(n)
        nodes.forEachIndexed { idx, node -> idxById[node.id] = idx }

        val validEdges = ArrayList<Pair<Int, Int>>(edges.size)
        val seen = HashSet<String>(edges.size)
        val localDeg = IntArray(n)
        for (edge in edges) {
            val u = idxById[edge.source] ?: continue
            val v = idxById[edge.target] ?: continue
            if (u == v) continue
            val key = if (u < v) "$u:$v" else "$v:$u"
            if (seen.add(key)) {
                validEdges.add(u to v)
                localDeg[u]++
                localDeg[v]++
            }
        }

        val xs = FloatArray(n)
        val ys = FloatArray(n)
        val fx = FloatArray(n)
        val fy = FloatArray(n)

        // Seed hubs first on a golden-angle spiral so clusters start naturally separated.
        val order = nodes.indices.sortedWith(
            compareByDescending<Int> { if (nodes[it].type != "media") 1 else 0 }
                .thenByDescending { localDeg[it] }
                .thenBy { nodes[it].label }
        )
        order.forEachIndexed { rank, idx ->
            val r = if (rank == 0) 0f else sqrt(rank.toFloat()) * k * 0.92f
            val angle = rank * golden
            xs[idx] = (cos(angle) * r * aspect).toFloat()
            ys[idx] = (sin(angle) * r).toFloat()
        }

        val iters = 42
        val maxDispCap = k * 0.48f
        for (iter in 0 until iters) {
            val cooling = max(0.08f, 1f - iter.toFloat() / iters)
            fx.fill(0f)
            fy.fill(0f)

            for (i in 0 until n) {
                for (j in i + 1 until n) {
                    val dx = xs[i] - xs[j]
                    val dy = ys[i] - ys[j]
                    val distSq = dx * dx + dy * dy + 1f
                    val dist = sqrt(distSq)
                    val rep = kSq / (distSq + k * 0.4f)
                    val rfx = (dx / dist) * rep
                    val rfy = (dy / dist) * rep
                    fx[i] += rfx
                    fy[i] += rfy
                    fx[j] -= rfx
                    fy[j] -= rfy
                }
            }

            for ((u, v) in validEdges) {
                val dx = xs[u] - xs[v]
                val dy = ys[u] - ys[v]
                val dist = max(0.1f, sqrt(dx * dx + dy * dy))
                val minDeg = max(1, min(localDeg[u], localDeg[v]))
                val desired = if (nodes[u].type != "media" && nodes[v].type != "media") k * 1.4f else k * 0.98f
                val pull = ((dist - desired) * 0.065f) / sqrt(minDeg.toFloat())
                val sfx = (dx / dist) * pull
                val sfy = (dy / dist) * pull
                fx[u] -= sfx
                fy[u] -= sfy
                fx[v] += sfx
                fy[v] += sfy
            }

            val maxDisp = maxDispCap * cooling
            for (i in 0 until n) {
                var dfx = fx[i] - xs[i] * (0.015f / aspect)
                var dfy = fy[i] - ys[i] * (0.015f * aspect)
                val mag = max(1f, hypot(dfx, dfy))
                if (mag > maxDisp) {
                    dfx = (dfx / mag) * maxDisp
                    dfy = (dfy / mag) * maxDisp
                }
                xs[i] += dfx
                ys[i] += dfy
            }
        }

        // Fit into world bounds with generous padding.
        var minX = Float.POSITIVE_INFINITY
        var maxX = Float.NEGATIVE_INFINITY
        var minY = Float.POSITIVE_INFINITY
        var maxY = Float.NEGATIVE_INFINITY
        for (i in 0 until n) {
            if (xs[i] < minX) minX = xs[i]
            if (xs[i] > maxX) maxX = xs[i]
            if (ys[i] < minY) minY = ys[i]
            if (ys[i] > maxY) maxY = ys[i]
        }
        val spanX = max(1f, maxX - minX)
        val spanY = max(1f, maxY - minY)
        val scale = min(1.65f, min(usableW / spanX, usableH / spanY))
        val midX = (minX + maxX) / 2f
        val midY = (minY + maxY) / 2f
        for (i in 0 until n) {
            xs[i] = cx + (xs[i] - midX) * scale
            ys[i] = cy + (ys[i] - midY) * scale
        }

        // Guarantee non-overlapping generous separation between every node pair.
        val minSep = max(92f, min(240f, targetSpacing * 0.72f))
        val minBx = pad
        val maxBx = worldW - pad
        val minBy = pad
        val maxBy = worldH - pad
        for (pass in 0 until 14) {
            var moved = false
            for (i in 0 until n) {
                for (j in i + 1 until n) {
                    var dx = xs[i] - xs[j]
                    var dy = ys[i] - ys[j]
                    val dist = hypot(dx, dy)
                    if (dist >= minSep) continue
                    if (abs(dx) < 0.01f && abs(dy) < 0.01f) {
                        dx = if (i % 2 == 0) 1f else -1f
                        dy = if (j % 2 == 0) 0.5f else -0.5f
                    }
                    val safeDist = max(0.05f, hypot(dx, dy))
                    val push = (minSep - safeDist) * 0.48f
                    val ox = (dx / safeDist) * push
                    val oy = (dy / safeDist) * push
                    xs[i] = (xs[i] + ox).coerceIn(minBx, maxBx)
                    ys[i] = (ys[i] + oy).coerceIn(minBy, maxBy)
                    xs[j] = (xs[j] - ox).coerceIn(minBx, maxBx)
                    ys[j] = (ys[j] - oy).coerceIn(minBy, maxBy)
                    moved = true
                }
            }
            if (!moved) break
        }

        val map = LinkedHashMap<String, GraphPoint>(n)
        for (i in 0 until n) {
            map[nodes[i].id] = GraphPoint(xs[i], ys[i])
        }
        return ConstellationLayout(positions = map, width = worldW, height = worldH)
    }
}
