package com.medialocker.app.core.domain

import java.text.Normalizer

/**
 * Pure Kotlin mirror of src/lib/domain/duplicates.ts (MLocker v4.6).
 * Detects duplicates across normalized titles AND shared provider IDs.
 * Verified against shared/fixtures/duplicates-v46.json.
 */
data class DuplicateProviderRefKey(val provider: String, val externalId: String)

data class DuplicateCandidate(
    val id: String,
    val mediaType: String,
    val title: String,
    val year: Int? = null,
    val status: String = "plan_to_consume",
    val rating: Double? = null,
    val externalSource: String? = null,
    val externalId: String? = null,
    val providerRefs: List<DuplicateProviderRefKey> = emptyList(),
)

data class DuplicateMatchGroup(
    val key: String,
    val mediaType: String,
    val normalizedTitle: String,
    val items: List<DuplicateCandidate>,
    val suggestedPrimaryId: String,
    val matchReason: String, // "title" | "provider_ref" | "both"
    val sharedProviderKeys: List<String>,
)

object DuplicateMatcher {
    private val STATUS_RANK = mapOf(
        "completed" to 5,
        "in_progress" to 4,
        "on_hold" to 3,
        "plan_to_consume" to 2,
        "dropped" to 1,
    )

    fun normalizeTitle(raw: String): String {
        val decomposed = Normalizer.normalize(raw.lowercase(), Normalizer.Form.NFKD)
        return decomposed
            .replace(Regex("[\\u0300-\\u036f]"), "")
            .replace(Regex("\\b(the|a|an)\\b"), " ")
            .replace(Regex("[^a-z0-9]+"), "")
            .trim()
    }

    private fun providerKeys(item: DuplicateCandidate): List<String> {
        val typeKey = if (item.mediaType == "book") "novel" else item.mediaType
        val out = linkedSetOf<String>()
        val extSrc = item.externalSource?.trim()?.lowercase().orEmpty()
        val extId = item.externalId?.trim().orEmpty()
        if (extSrc.isNotEmpty() && extSrc != "manual" && extId.isNotEmpty()) {
            out.add("$typeKey|$extSrc:$extId")
        }
        for (ref in item.providerRefs) {
            val prov = ref.provider.trim().lowercase()
            val id = ref.externalId.trim()
            if (prov.isNotEmpty() && prov != "manual" && id.isNotEmpty()) {
                out.add("$typeKey|$prov:$id")
            }
        }
        return out.toList()
    }

    private fun richnessScore(item: DuplicateCandidate): Double {
        var score = 0.0
        if (!item.externalSource.isNullOrBlank() && item.externalSource != "manual") score += 4.0
        if ((item.rating ?: 0.0) > 0.0) score += 2.0
        if (item.year != null) score += 1.0
        score += (STATUS_RANK[item.status] ?: 0) * 0.5
        return score
    }

    fun findDuplicateGroups(items: List<DuplicateCandidate>): List<DuplicateMatchGroup> {
        if (items.size < 2) return emptyList()
        val parent = items.associate { it.id to it.id }.toMutableMap()
        fun find(id: String): String {
            var cur = id
            while (parent[cur] != cur) {
                val p = parent[cur]!!
                parent[cur] = parent[p]!!
                cur = p
            }
            return cur
        }
        fun union(a: String, b: String) {
            val ra = find(a); val rb = find(b)
            if (ra != rb) parent[rb] = ra
        }

        val byTitle = mutableMapOf<String, String>()
        val byProvider = mutableMapOf<String, String>()

        for (item in items) {
            val typeKey = if (item.mediaType == "book") "novel" else item.mediaType
            val norm = normalizeTitle(item.title)
            if (norm.length >= 2) {
                val tk = "$typeKey|$norm"
                val prev = byTitle[tk]
                if (prev != null) union(prev, item.id) else byTitle[tk] = item.id
            }
            for (pk in providerKeys(item)) {
                val prev = byProvider[pk]
                if (prev != null) union(prev, item.id) else byProvider[pk] = item.id
            }
        }

        val clusters = items.groupBy { find(it.id) }
        val groups = mutableListOf<DuplicateMatchGroup>()
        for (list in clusters.values) {
            if (list.size < 2) continue
            val sorted = list.sortedByDescending(::richnessScore)
            val primary = sorted.first()
            val mediaType = if (primary.mediaType == "book") "novel" else primary.mediaType
            val normTitle = normalizeTitle(primary.title)

            val titleMatched = list.map { normalizeTitle(it.title) }.toSet().size < list.size
            val refCounts = mutableMapOf<String, Int>()
            for (item in list) {
                for (pk in providerKeys(item)) {
                    refCounts[pk] = (refCounts[pk] ?: 0) + 1
                }
            }
            val shared = refCounts.filterValues { it >= 2 }.keys
                .map { it.substringAfter("|") }
                .sorted()
            val providerMatched = shared.isNotEmpty()
            val reason = when {
                titleMatched && providerMatched -> "both"
                providerMatched -> "provider_ref"
                else -> "title"
            }
            val key = if (providerMatched) "$mediaType|ref:${shared.first()}" else "$mediaType|$normTitle"
            groups.add(DuplicateMatchGroup(key, mediaType, normTitle, sorted, primary.id, reason, shared))
        }

        return groups.sortedWith(compareByDescending<DuplicateMatchGroup> { it.items.size }.thenBy { it.normalizedTitle })
    }
}
