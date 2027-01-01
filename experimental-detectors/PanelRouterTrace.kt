package com.xteink.tools

/** Optional write-only diagnostics. The router never reads trace state. */
internal interface PanelRouterTraceSink {
    fun classification(type: String)
    fun engineInvoked(name: String)
    fun candidate(sourceEngine: String, parentCandidateIds: List<String>, regions: List<PanelPageTypeRouter.Region>): String
    fun merge(stage: String, parentCandidateId: String, outputCandidateId: String,
              before: List<PanelPageTypeRouter.Region>, after: List<PanelPageTypeRouter.Region>,
              groups: List<Pair<List<Int>, Int>>)
    fun quality(candidateId: String, stage: String, assessment: PanelDetectionQualityEvaluator.Assessment)
    fun selector(candidateId: String, status: String, equivalentTo: String? = null, reason: String? = null)
    fun finish(source: String, candidateId: String, logicalPanelCount: Int)
}

/** In-memory router-trace.v1.1 recorder. It performs no file I/O. */
internal class PanelRouterTraceRecorder(
    private val runId: String,
    private val fixtureId: String,
    private val variant: String,
    private val runtimePath: String,
    private val readingDirection: String,
    private val width: Int,
    private val height: Int
) : PanelRouterTraceSink {
    private data class RegionRecord(val id: String, val region: PanelPageTypeRouter.Region)
    private data class CandidateRecord(val id: String, val source: String, val parents: List<String>, val regions: List<RegionRecord>)
    private data class MergeRecord(
        val stage: String, val parent: String, val output: String,
        val before: List<RegionRecord>, val after: List<RegionRecord>,
        val groups: List<Triple<List<String>, String, PanelPageTypeRouter.Region>>
    )
    private data class QualityRecord(val evalId: String, val candidateId: String, val stage: String,
                                     val assessment: PanelDetectionQualityEvaluator.Assessment)
    private data class SelectorRecord(val candidateId: String, val status: String,
                                      val equivalentTo: String?, val reason: String?)

    private val candidates = mutableListOf<CandidateRecord>()
    private val merges = mutableListOf<MergeRecord>()
    private val qualities = mutableListOf<QualityRecord>()
    private val selectors = mutableListOf<SelectorRecord>()
    private val invoked = linkedSetOf<String>()
    private var pageType = "unknown"
    private var finalSource = "unknown"
    private var finalCandidateId = ""
    private var finalCount = 0
    private var candidateSequence = 0
    private var qualitySequence = 0

    override fun classification(type: String) { pageType = type }
    override fun engineInvoked(name: String) { invoked += name }

    override fun candidate(sourceEngine: String, parentCandidateIds: List<String>,
                           regions: List<PanelPageTypeRouter.Region>): String {
        candidateSequence++
        val id = "candidate-%04d".format(candidateSequence)
        val regionRecords = regions.mapIndexed { index, region ->
            val polygonHash = if (region.polygon.isEmpty()) "none" else
                region.polygon.joinToString(";") { it.x.toString() + "," + it.y }.hashCode().toUInt().toString(16)
            val regionId = "region-" + region.left + "_" + region.top + "_" + region.right + "_" +
                region.bottom + "-" + polygonHash + "-" + (index + 1)
            RegionRecord(regionId, region)
        }
        candidates += CandidateRecord(id, sourceEngine, parentCandidateIds.toList(), regionRecords)
        return id
    }

    override fun merge(stage: String, parentCandidateId: String, outputCandidateId: String,
                       before: List<PanelPageTypeRouter.Region>, after: List<PanelPageTypeRouter.Region>,
                       groups: List<Pair<List<Int>, Int>>) {
        val parent = candidates.firstOrNull { it.id == parentCandidateId } ?: return
        val output = candidates.firstOrNull { it.id == outputCandidateId } ?: return
        val mapped = groups.mapNotNull { (sourceIndexes, outputIndex) ->
            val sourceIds = sourceIndexes.mapNotNull { parent.regions.getOrNull(it)?.id }
            val result = output.regions.getOrNull(outputIndex) ?: return@mapNotNull null
            if (sourceIds.size < 2) null else Triple(sourceIds, result.id, result.region)
        }
        merges += MergeRecord(stage, parentCandidateId, outputCandidateId, parent.regions, output.regions, mapped)
    }

    override fun quality(candidateId: String, stage: String, assessment: PanelDetectionQualityEvaluator.Assessment) {
        qualitySequence++
        qualities += QualityRecord("quality-%04d".format(qualitySequence), candidateId, stage, assessment)
    }

    override fun selector(candidateId: String, status: String, equivalentTo: String?, reason: String?) {
        selectors += SelectorRecord(candidateId, status, equivalentTo, reason)
    }

    override fun finish(source: String, candidateId: String, logicalPanelCount: Int) {
        finalSource = source; finalCandidateId = candidateId; finalCount = logicalPanelCount
    }

    fun toJson(): String {
        val lazyEngines = listOf("row_local", "topology_contact", "hybrid_topology",
            "three_band", "full_width_bands", "local_zone")
        val skipped = lazyEngines.filterNot { it in invoked }
        return buildString {
            append("{")
            field("schema_version", "1.1"); append(",")
            field("run_id", runId); append(",")
            field("variant", variant); append(",")
            field("runtime_path", runtimePath); append(",")
            append("\"passive_trace\":{\"enabled\":true,\"records_rejected_candidates\":true,")
            append("\"records_deduplicated_candidates\":true,\"mutates_scoring_or_order\":false},")
            append("\"fixture\":{")
            field("id", fixtureId); append(","); field("reading_direction", readingDirection); append(",")
            number("width", width); append(","); number("height", height); append("},")
            append("\"classifier_and_runtime\":{")
            field("page_type", pageType); append(",")
            stringArray("engines_invoked", invoked.toList()); append(",")
            stringArray("engines_skipped_lazy", skipped); append("},")
            append("\"candidates_lineage\":[")
            candidates.forEachIndexed { index, c ->
                if (index > 0) append(",")
                append("{"); field("candidate_id", c.id); append(","); field("source_engine", c.source); append(",")
                stringArray("parent_candidate_ids", c.parents); append(",")
                append("\"regions\":"); regionArray(c.regions); append("}")
            }
            append("],")
            append("\"horizontal_band_merge\":{\"events\":[")
            merges.forEachIndexed { index, m ->
                if (index > 0) append(",")
                val changed = !sameGeometry(m.before.map { it.region }, m.after.map { it.region })
                append("{"); field("merge_id", "merge-%04d".format(index + 1)); append(",")
                field("stage", m.stage); append(","); field("parent_candidate_id", m.parent); append(",")
                field("output_candidate_id", m.output); append(",")
                number("regions_before", m.before.size); append(","); number("regions_after", m.after.size); append(",")
                append("\"before_regions\":"); regionArray(m.before); append(",")
                append("\"after_regions\":"); regionArray(m.after); append(",")
                bool("topology_changed", changed); append(","); append("\"merged_groups\":[")
                m.groups.forEachIndexed { gi, g ->
                    if (gi > 0) append(",")
                    append("{"); stringArray("source_regions", g.first); append(",")
                    append("\"resulting_region\":"); region(g.third, g.second); append("}")
                }
                append("]}")
            }
            append("]},")
            append("\"quality_evaluations\":[")
            qualities.forEachIndexed { index, q ->
                if (index > 0) append(",")
                val a = q.assessment
                append("{"); field("eval_id", q.evalId); append(","); field("candidate_id", q.candidateId); append(",")
                field("stage", q.stage); append(","); decimal("weighted_score", a.score); append(",")
                bool("passed_gate", a.accepted); append(","); append("\"failed_hard_gates\":"); failedGates(a); append(",")
                append("\"gates\":{")
                decimal("coverage", a.coverage); append(","); decimal("largest_hole", a.largestHole); append(",")
                decimal("dense_content_outside_crops", a.uncoveredContent); append(",")
                decimal("overlap", a.overlap); append(","); decimal("readability", a.readability); append(",")
                decimal("boundary_continuity", a.boundaryContinuity); append(",")
                decimal("border_support", a.borderSupport); append(","); decimal("combined_score", a.score)
                append("},")
                append("\"diagnostics\":{")
                decimal("internal_boundary_continuity", a.internalBoundaryContinuity); append(",")
                decimal("strong_internal_edge_fraction", a.strongInternalEdgeFraction); append(",")
                number("internal_edge_count", a.internalEdgeCount); append(",")
                number("weak_internal_edge_count", a.weakInternalEdgeCount); append(",")
                decimal("topology_seam_support", a.topologySeamSupport); append(",")
                decimal("topology_junction_support", a.topologyJunctionSupport); append(",")
                number("topology_seam_count", a.topologySeamCount)
                append("}}")
            }
            append("],")
            append("\"selector_events\":[")
            selectors.forEachIndexed { index, s ->
                if (index > 0) append(",")
                append("{"); field("candidate_id", s.candidateId); append(",")
                field("stage", "candidate_selector"); append(","); field("status", s.status); append(",")
                nullableField("equivalent_to", s.equivalentTo); append(","); nullableField("reason", s.reason); append("}")
            }
            append("],")
            append("\"final_result\":{"); field("source", finalSource); append(",")
            field("candidate_id", finalCandidateId); append(","); number("logical_panel_count", finalCount); append("}")
            append("}")
        }
    }

    private fun StringBuilder.failedGates(a: PanelDetectionQualityEvaluator.Assessment) {
        val gates = mutableListOf<Triple<String, Float, Float>>()
        if (a.coverage < 0.42f) gates += Triple("page_coverage", a.coverage, 0.42f)
        if (a.largestHole > 0.20f) gates += Triple("largest_uncovered_area", a.largestHole, 0.20f)
        if (a.uncoveredContent > 0.24f) gates += Triple("dense_content_outside_crops", a.uncoveredContent, 0.24f)
        if (a.overlap > 0.40f) gates += Triple("region_overlap", a.overlap, 0.40f)
        if (a.readability < 0.50f) gates += Triple("readability", a.readability, 0.50f)
        if (a.boundaryContinuity < 0.12f) gates += Triple("boundary_continuity", a.boundaryContinuity, 0.12f)
        if (a.score < 0.40f) gates += Triple("weighted_score", a.score, 0.40f)
        append("[")
        gates.forEachIndexed { index, g ->
            if (index > 0) append(",")
            append("{"); field("gate", g.first); append(","); decimal("actual", g.second); append(",")
            decimal("threshold", g.third); append(",")
            field("op", if (g.first in listOf("largest_uncovered_area","dense_content_outside_crops","region_overlap")) ">" else "<")
            append("}")
        }
        append("]")
    }

    private fun StringBuilder.regionArray(records: List<RegionRecord>) {
        append("[")
        records.forEachIndexed { index, r -> if (index > 0) append(","); region(r.region, r.id) }
        append("]")
    }
    private fun StringBuilder.region(r: PanelPageTypeRouter.Region, id: String) {
        append("{"); field("region_id", id); append(","); append("\"bbox\":{")
        number("left", r.left); append(","); number("top", r.top); append(",")
        number("right", r.right); append(","); number("bottom", r.bottom); append("}")
        if (r.polygon.isNotEmpty()) {
            append(",\"polygon\":[")
            r.polygon.forEachIndexed { index, p ->
                if (index > 0) append(",")
                append("{"); number("x", p.x); append(","); number("y", p.y); append("}")
            }
            append("]")
        }
        append("}")
    }
    private fun sameGeometry(before: List<PanelPageTypeRouter.Region>, after: List<PanelPageTypeRouter.Region>): Boolean {
        fun key(r: PanelPageTypeRouter.Region) =
            listOf(r.left, r.top, r.right, r.bottom, r.polygon.joinToString(";") { it.x.toString() + "," + it.y })
        return before.size == after.size && before.map(::key).sortedBy { it.toString() } ==
            after.map(::key).sortedBy { it.toString() }
    }
    private fun StringBuilder.field(name: String, value: String) {
        append("\"").append(escape(name)).append("\":\"").append(escape(value)).append("\"")
    }
    private fun StringBuilder.nullableField(name: String, value: String?) {
        append("\"").append(escape(name)).append("\":")
        if (value == null) append("null") else append("\"").append(escape(value)).append("\"")
    }
    private fun StringBuilder.number(name: String, value: Int) {
        append("\"").append(escape(name)).append("\":").append(value)
    }
    private fun StringBuilder.decimal(name: String, value: Float) {
        append("\"").append(escape(name)).append("\":").append(if (value.isFinite()) value else 0f)
    }
    private fun StringBuilder.bool(name: String, value: Boolean) {
        append("\"").append(escape(name)).append("\":").append(value)
    }
    private fun StringBuilder.stringArray(name: String, values: List<String>) {
        append("\"").append(escape(name)).append("\":[")
        values.forEachIndexed { index, value ->
            if (index > 0) append(",")
            append("\"").append(escape(value)).append("\"")
        }
        append("]")
    }
    private fun escape(value: String): String = buildString {
        value.forEach { ch ->
            when (ch) {
                '\\' -> append("\\\\")
                '"' -> append("\\\"")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                else -> if (ch.code < 0x20) append("\\u%04x".format(ch.code)) else append(ch)
            }
        }
    }
}
