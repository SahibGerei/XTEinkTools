package com.xteink.tools

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** Ranks existing detector outputs; it does not change detector geometry or parameters. */
internal object PanelDetectionCandidateSelector {
    data class Candidate(val detector: String, val regions: List<PanelPageTypeRouter.Region>, val candidateId: String? = null)
    data class StabilityPolicy(
        val minimumUtilityGain: Float,
        val maximumRegionCountDelta: Int,
        val minimumMeanBestIou: Float,
        val minimumQualityForRescue: Float
    )

    // Keep the utility, region-count and IoU gates calibrated on the real-page corpus.
    // The 0.90 floor is applied to every rejected-router rescue, protecting approved
    // pages whose alternative candidate is accepted but only moderately better.
    val HIGH_QUALITY_RESCUE_POLICY = StabilityPolicy(0.12f, 2, 0.30f, 0.90f)

    data class Selection(
        val detector: String,
        val regions: List<PanelPageTypeRouter.Region>,
        val accepted: Boolean,
        val qualityScore: Float,
        val ambiguityScore: Float,
        val fragmentationRisk: Float,
        val utility: Float,
        val reasons: List<String>,
        val candidateId: String? = null
    )

    fun select(
        width: Int,
        height: Int,
        argb: IntArray,
        candidates: List<Candidate>,
        stabilityPolicy: StabilityPolicy = HIGH_QUALITY_RESCUE_POLICY,
        traceSink: PanelRouterTraceSink? = null
    ): Selection? {
        val uniqueCandidates: List<Candidate> = if (traceSink == null) {
            candidates.filter { it.regions.isNotEmpty() }.distinctBy { candidate ->
                candidate.regions.map { listOf(it.left, it.top, it.right, it.bottom) }
                    .sortedBy { it[1] * width + it[0] }
            }
        } else {
            val retained = mutableListOf<Candidate>()
            fun geometryKey(candidate: Candidate) = candidate.regions
                .map { listOf(it.left, it.top, it.right, it.bottom) }
                .sortedBy { it[1] * width + it[0] }
            for (candidate in candidates) {
                if (candidate.regions.isEmpty()) {
                    candidate.candidateId?.let { traceSink.selector(it, "empty_rejected", reason = "empty_regions") }
                    continue
                }
                val duplicate = retained.firstOrNull { geometryKey(it) == geometryKey(candidate) }
                if (duplicate != null) {
                    if (candidate.candidateId != null && duplicate.candidateId != null) {
                        traceSink.selector(candidate.candidateId, "deduplicated", duplicate.candidateId, "same_bbox_geometry")
                    }
                    continue
                }
                retained += candidate
                candidate.candidateId?.let { traceSink.selector(it, "kept", reason = "retained_after_deduplication") }
            }
            retained
        }
        val evaluated = uniqueCandidates.map { candidate ->
            val quality = PanelDetectionQualityEvaluator.assess(width, height, argb, candidate.regions)
            candidate.candidateId?.let { traceSink?.quality(it, "candidate_selector", quality) }
            val ambiguity = PanelDetectionAmbiguityEvaluator.assess(
                width, height, argb, candidate.regions, quality.boundaryContinuity
            )
            val overFragmentation = max(0, candidate.regions.size - 5) * 0.035f
            val acceptedBonus = if (quality.accepted) 0.22f else 0f
            val routerStabilityBonus = if (candidate.detector == "router") 0.012f else 0f
            val utility = quality.score + acceptedBonus -
                ambiguity.ambiguityScore * 0.28f -
                ambiguity.fragmentationRisk * 0.10f -
                overFragmentation + routerStabilityBonus
            Selection(candidate.detector, candidate.regions, quality.accepted, quality.score,
                ambiguity.ambiguityScore, ambiguity.fragmentationRisk, utility, quality.reasons, candidate.candidateId)
        }
        if (evaluated.isEmpty()) return null
        val ranked = evaluated.maxWithOrNull(
            compareBy<Selection> { it.accepted }
                .thenBy { it.utility }
                .thenBy { it.detector == "router" }
        ) ?: return null
        val router = evaluated.firstOrNull { it.detector == "router" } ?: return ranked
        val selected = if (shouldKeepRouter(router, ranked, stabilityPolicy)) {
            router.copy(reasons = router.reasons + "router_stability_guard")
        } else ranked
        selected.candidateId?.let { traceSink?.selector(it, "kept", reason = "selected_by_candidate_selector") }
        uniqueCandidates.filter { it.candidateId != null && it.candidateId != selected.candidateId }
            .forEach { traceSink?.selector(it.candidateId!!, "rescue_rejected", reason = "not_selected_by_ranker") }
        return selected
    }

    internal fun shouldKeepRouter(
        router: Selection,
        challenger: Selection,
        policy: StabilityPolicy = HIGH_QUALITY_RESCUE_POLICY
    ): Boolean {
        if (challenger.detector == "router") return false
        // This path is a rescue, not a general-purpose selector: a rejected router
        // can only be replaced by an accepted candidate meeting the quality floor.
        if (!router.accepted &&
            (!challenger.accepted || challenger.qualityScore < policy.minimumQualityForRescue)) return true
        val delta = abs(challenger.regions.size - router.regions.size)
        if (delta > policy.maximumRegionCountDelta) return true
        if (challenger.utility - router.utility < policy.minimumUtilityGain) return true
        if (meanBestIou(router.regions, challenger.regions) < policy.minimumMeanBestIou) return true
        return false
    }

    private fun meanBestIou(
        first: List<PanelPageTypeRouter.Region>,
        second: List<PanelPageTypeRouter.Region>
    ): Float {
        if (first.isEmpty() || second.isEmpty()) return 0f
        fun bestAverage(source: List<PanelPageTypeRouter.Region>, target: List<PanelPageTypeRouter.Region>): Float =
            source.map { a ->
                target.maxOf { b ->
                    val left = max(a.left, b.left)
                    val top = max(a.top, b.top)
                    val right = min(a.right, b.right)
                    val bottom = min(a.bottom, b.bottom)
                    val intersection = max(0, right - left) * max(0, bottom - top)
                    val areaA = max(0, a.right - a.left) * max(0, a.bottom - a.top)
                    val areaB = max(0, b.right - b.left) * max(0, b.bottom - b.top)
                    val union = areaA + areaB - intersection
                    if (union <= 0) 0f else intersection.toFloat() / union
                }
            }.average().toFloat()
        return (bestAverage(first, second) + bestAverage(second, first)) / 2f
    }
}
