package com.medialocker.app.core.domain

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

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
}
