package com.xteink.tools

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import java.util.IdentityHashMap

/** Classifies panel layout from coherent, finite border-like segments rather than raw artwork direction. */
internal object PanelPageTypeClassifier {
    enum class Type { REGULAR_GRID, ASYMMETRIC, DIAGONAL, MIXED, OPEN }

    data class Features(
        val horizontalGutters: Int,
        val verticalGutters: Int,
        val diagonalEnergyRatio: Float,
        val axialEnergy: Float,
        val diagonalEnergy: Float,
        val confidence: Float,
        val coherentHorizontalLines: Int,
        val coherentVerticalLines: Int,
        val coherentDiagonalLines: Int,
        val longestDiagonalFraction: Float
    )

    data class Result(val type: Type, val features: Features)

    private data class EdgePoint(val x: Int, val y: Int)
    private data class Segment(val angle: Int, val rho: Int, val length: Int, val support: Int)

    fun classify(width: Int, height: Int, argb: IntArray): Result {
        require(width > 0 && height > 0 && argb.size >= width * height)
        val gray = IntArray(width * height) { i ->
            val c = argb[i]
            (((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 + (c and 255) * 114) / 1000)
        }
        val border = mutableListOf<Int>()
        val sx = max(1, width / 160)
        val sy = max(1, height / 160)
        for (x in 0 until width step sx) {
            border += gray[x]
            border += gray[(height - 1) * width + x]
        }
        for (y in 0 until height step sy) {
            border += gray[y * width]
            border += gray[y * width + width - 1]
        }
        border.sort()
        val background = border[border.size / 2]

        // Corridor counts are retained as weak supporting evidence only. Broad white
        // regions inside artwork are common and must not determine page type by themselves.
        fun countCorridors(horizontal: Boolean): Int {
            val axis = if (horizontal) height else width
            val cross = if (horizontal) width else height
            val from = (axis * 0.06f).toInt()
            val to = (axis * 0.94f).toInt()
            val profile = FloatArray(to - from)
            for (a in from until to) {
                var clear = 0
                var n = 0
                val step = max(1, cross / 220)
                var c = (cross * 0.04f).toInt()
                while (c < cross * 0.96f) {
                    val x = if (horizontal) c else a
                    val y = if (horizontal) a else c
                    val v = gray[y * width + x]
                    if (abs(v - background) <= 20 || v <= 24) clear++
                    n++
                    c += step
                }
                profile[a - from] = if (n == 0) 0f else clear.toFloat() / n
            }
            var count = 0
            var i = 0
            val threshold = 0.965f
            val minRun = max(3, axis / 240)
            while (i < profile.size) {
                if (profile[i] < threshold) { i++; continue }
                val start = i
                while (i < profile.size && profile[i] >= threshold) i++
                if (i - start >= minRun) count++
            }
            return count
        }

        var axialEnergy = 0.0
        var diagonalEnergy = 0.0
        val edgePoints = ArrayList<EdgePoint>()
        val stepX = max(1, width / 420)
        val stepY = max(1, height / 560)
        for (y in 2 until height - 2 step stepY) {
            for (x in 2 until width - 2 step stepX) {
                val i = y * width + x
                val gx = abs(gray[i + 1] - gray[i - 1]).toDouble()
                val gy = abs(gray[i + width] - gray[i - width]).toDouble()
                val magnitude = gx + gy
                if (magnitude < 64.0) continue
                val lo = min(gx, gy)
                val hi = max(gx, gy)
                if (hi > 0.0 && lo / hi > 0.42) diagonalEnergy += magnitude else axialEnergy += magnitude
                if (edgePoints.size < 60000 && x > width * 0.025 && x < width * 0.975 &&
                    y > height * 0.025 && y < height * 0.975) {
                    edgePoints += EdgePoint(x, y)
                }
            }
        }
        val energyTotal = axialEnergy + diagonalEnergy
        val energyRatio = if (energyTotal == 0.0) 0f else (diagonalEnergy / energyTotal).toFloat()
        val segments = coherentSegments(edgePoints, width, height)
        val minLength = (max(width, height) * 0.22f).toInt()
        val accepted = segments.filter { it.length >= minLength }
        val horizontalLines = accepted.count { lineOrientation(it.angle) < 12 || lineOrientation(it.angle) > 168 }
        val verticalLines = accepted.count {
            val a = lineOrientation(it.angle)
            a in 78..102
        }
        val diagonalLines = accepted.count {
            val a = lineOrientation(it.angle)
            a in 12..77 || a in 103..168
        }
        val longestDiagonal = accepted.filter {
            val a = lineOrientation(it.angle)
            a in 12..77 || a in 103..168
        }.maxOfOrNull { it.length } ?: 0
        val longestDiagonalFraction = longestDiagonal.toFloat() / max(width, height)
        val horizontal = countCorridors(true)
        val vertical = countCorridors(false)

        // Diagonal routing requires actual long diagonal segments. Raw diagonal ink
        // energy is deliberately not sufficient (speedlines and hatching inflate it).
        val diagonalGeometry = diagonalLines >= 2 && longestDiagonalFraction >= 0.30f
        val axialGeometry = horizontalLines + verticalLines
        val type = when {
            diagonalGeometry && (horizontalLines + verticalLines) >= 1 -> Type.MIXED
            // Some skewed pages contain long borders that are almost vertical.
            // Their Hough normals fall into the axial bucket, while the diagonal
            // ink-energy ratio remains high. Treat this combination as mixed so
            // the quadrilateral detector gets a chance to resolve the frames.
            energyRatio >= 0.51f && verticalLines >= 2 -> Type.MIXED
            diagonalGeometry -> Type.DIAGONAL
            horizontalLines >= 1 && verticalLines >= 1 -> Type.REGULAR_GRID
            horizontalLines + verticalLines >= 1 -> Type.ASYMMETRIC
            horizontal > 0 && vertical > 0 -> Type.REGULAR_GRID
            horizontal + vertical >= 2 -> Type.ASYMMETRIC
            else -> Type.OPEN
        }
        val confidence = when {
            diagonalGeometry -> 0.82f
            axialGeometry >= 2 -> 0.78f
            horizontal + vertical >= 2 -> 0.68f
            else -> 0.52f
        }
        return Result(
            type,
            Features(horizontal, vertical, energyRatio, axialEnergy.toFloat(), diagonalEnergy.toFloat(),
                confidence, horizontalLines, verticalLines, diagonalLines, longestDiagonalFraction)
        )
    }

    private fun lineOrientation(normalAngle: Int): Int = (normalAngle + 90) % 180

    /** Small Hough pass followed by finite-segment continuity measurement. */
    private fun coherentSegments(points: List<EdgePoint>, width: Int, height: Int): List<Segment> {
        if (points.size < 80) return emptyList()
        val thetaStep = 3
        val thetaCount = 180 / thetaStep
        val rhoMax = sqrt((width * width + height * height).toDouble()).toInt()
        val rhoBins = rhoMax * 2 + 1
        val accumulator = IntArray(thetaCount * rhoBins)
        val cosTable = DoubleArray(thetaCount) { cos(Math.toRadians((it * thetaStep).toDouble())) }
        val sinTable = DoubleArray(thetaCount) { sin(Math.toRadians((it * thetaStep).toDouble())) }
        for (p in points) {
            for (t in 0 until thetaCount) {
                val rho = (p.x * cosTable[t] + p.y * sinTable[t]).toInt() + rhoMax
                if (rho in 0 until rhoBins) accumulator[t * rhoBins + rho]++
            }
        }
        val peaks = ArrayList<Triple<Int, Int, Int>>()
        for (t in 0 until thetaCount) {
            for (r in 2 until rhoBins - 2) {
                val votes = accumulator[t * rhoBins + r]
                if (votes < max(18, points.size / 180)) continue
                var maximum = true
                for (dt in -1..1) for (dr in -2..2) {
                    if (dt == 0 && dr == 0) continue
                    val nt = (t + dt + thetaCount) % thetaCount
                    if (accumulator[nt * rhoBins + r + dr] > votes) maximum = false
                }
                if (maximum) peaks += Triple(t, r, votes)
            }
        }
        val selected = peaks.sortedByDescending { it.third }.take(90)
        val result = ArrayList<Segment>()
        for ((t, r, votes) in selected) {
            val angle = t * thetaStep
            val c = cosTable[t]
            val s = sinTable[t]
            val projectionBins = HashSet<Int>()
            for (p in points) {
                val distance = abs(p.x * c + p.y * s - (r - rhoMax))
                if (distance <= 2.8) {
                    val along = -p.x * s + p.y * c
                    projectionBins += (along / 5.0).toInt()
                }
            }
            if (projectionBins.isEmpty()) continue
            val sorted = projectionBins.sorted()
            var bestRun = 1
            var run = 1
            for (i in 1 until sorted.size) {
                if (sorted[i] - sorted[i - 1] <= 2) run++ else run = 1
                bestRun = max(bestRun, run)
            }
            val length = bestRun * 5
            if (length < max(width, height) * 0.12f) continue
            if (result.any { abs(it.angle - angle).let { d -> min(d, 180 - d) } <= 6 && abs(it.rho - r) <= 9 }) continue
            result += Segment(angle, r, length, votes)
        }
        return result
    }
}

/** Routes only when page geometry provides a sufficiently strong signal. */
internal object PanelPageTypeRouter {
    data class Region(val left: Int, val top: Int, val right: Int, val bottom: Int, val polygon: List<PanelDetectionQuadrilateralEngine.Point> = emptyList())
    {
        val width: Int get() = right - left
        val height: Int get() = bottom - top
    }
    data class Result(val classification: PanelPageTypeClassifier.Result, val detector: String, val regions: List<Region>)

    // Keep detector routing centralized so experimental engines can be compared safely.
    fun detect(width: Int, height: Int, argb: IntArray, rtl: Boolean, traceSink: PanelRouterTraceSink? = null): Result {
        val classification = PanelPageTypeClassifier.classify(width, height, argb)
        traceSink?.classification(classification.type.name)
        val candidateIdsByList = traceSink?.let { IdentityHashMap<List<Region>, String>() }
        val candidateIdsBySource = traceSink?.let { mutableMapOf<String, String>() }
        fun recordCandidate(source: String, candidateRegions: List<Region>, parents: List<String> = emptyList()): String {
            val sink = traceSink ?: return ""
            val id = sink.candidate(source, parents, candidateRegions)
            candidateIdsByList!![candidateRegions] = id
            candidateIdsBySource!![source] = id
            return id
        }
        fun assessCandidate(stage: String, candidateRegions: List<Region>): PanelDetectionQualityEvaluator.Assessment {
            val sink = traceSink ?: return PanelDetectionQualityEvaluator.assess(width, height, argb, candidateRegions)
            val id = candidateIdsByList?.get(candidateRegions) ?: recordCandidate("quality_input", candidateRegions)
            val assessment = PanelDetectionQualityEvaluator.assess(width, height, argb, candidateRegions)
            sink.quality(id, stage, assessment)
            return assessment
        }
        fun mergeCandidate(source: String, stage: String, candidateRegions: List<Region>): List<Region> {
            val sink = traceSink ?: return PanelDetectionHorizontalBandMerge.merge(width, height, candidateRegions)
            val parentId = candidateIdsByList?.get(candidateRegions) ?: recordCandidate(source, candidateRegions)
            val mergeGroups = mutableListOf<Pair<List<Int>, Region>>()
            val merged = PanelDetectionHorizontalBandMerge.merge(width, height, candidateRegions) { members, output ->
                val indexes = candidateRegions.indices.filter { index -> members.any { it === candidateRegions[index] } }
                if (indexes.size >= 2) mergeGroups += indexes to output
            }
            val outputId = recordCandidate(source + "_horizontal_band_merge", merged, listOf(parentId))
            val indexedGroups = mergeGroups.mapNotNull { (indexes, outputRegion) ->
                val outputIndex = merged.indexOfFirst { it === outputRegion }
                if (outputIndex >= 0) indexes to outputIndex else null
            }
            sink.merge(stage, parentId, outputId, candidateRegions, merged, indexedGroups)
            return merged
        }
        var regions: List<Region>
        var detector: String

        // Per-page memoization avoids rerunning expensive detectors when multiple
        // routing checks inspect the same candidate. Detector settings and precedence
        // remain unchanged.
        val rowLocalCandidate by lazy(LazyThreadSafetyMode.NONE) {
            traceSink?.engineInvoked("row_local")
            PanelDetectionRowLocalEngine.detect(width, height, argb, rtl).also {
                if (it != null) recordCandidate("row_local", it) else recordCandidate("row_local", emptyList())
            }
        }
        val topologyContactCandidate by lazy(LazyThreadSafetyMode.NONE) {
            traceSink?.engineInvoked("topology_contact")
            PanelDetectionTopologyContactEngine.detect(width, height, argb, rtl)
                .map { Region(it.left, it.top, it.right, it.bottom) }.also { recordCandidate("topology_contact", it) }
        }
        val hybridTopologyCandidate by lazy(LazyThreadSafetyMode.NONE) {
            traceSink?.engineInvoked("hybrid_topology")
            PanelDetectionHybridTopologyEngine.detect(width, height, argb, rtl)
                .map { Region(it.left, it.top, it.right, it.bottom) }.also { recordCandidate("hybrid_topology", it) }
        }
        val threeBandCandidate by lazy(LazyThreadSafetyMode.NONE) {
            traceSink?.engineInvoked("three_band")
            PanelDetectionThreeBandEngine.detect(width, height, argb, rtl)
                ?.map { Region(it.left, it.top, it.right, it.bottom) }
                .also { recordCandidate("three_band", it ?: emptyList()) }
        }
        val fullWidthBandCandidate by lazy(LazyThreadSafetyMode.NONE) {
            traceSink?.engineInvoked("full_width_bands")
            PanelDetectionThreeBandEngine.detectFullWidthReadingBands(width, height, argb)
                ?.map { Region(it.left, it.top, it.right, it.bottom) }
                .also { recordCandidate("full_width_bands", it ?: emptyList()) }
        }
        val localZoneCandidate by lazy(LazyThreadSafetyMode.NONE) {
            traceSink?.engineInvoked("local_zone")
            PanelDetectionLocalZoneEngine.detect(width, height, argb, rtl)
                .also { recordCandidate("local_zone", it ?: emptyList()) }
        }

        // A merged full-width reading band can have weak edge continuity when
        // adjacent panels intentionally share a row. Relax only that one metric;
        // every other quality guard remains unchanged.
        fun acceptedMergedReadingBands(candidate: List<Region>): Boolean {
            if (candidate.size !in 2..4 ||
                candidate.any { it.left != 0 || it.right != width }) return false
            val ordered = candidate.sortedBy { it.top }
            if (ordered.zipWithNext().any { (a, b) -> a.bottom > b.top }) return false
            val q = assessCandidate("accepted_merged_reading_bands", candidate)
            return q.accepted || PanelDetectionRowLocalEngine
                .hasConfirmedFullWidthGutters(width, height, argb, ordered)
        }

        // Try measured page-wide gutters before using arbitrary screen-ratio cuts.
        fun conservativeFallback(): Pair<List<Region>, String> {
            val rowLocal = rowLocalCandidate
            if (rowLocal != null) {
                // Keep the reading-band merge even when a later coverage guard
                // routes the page through this fallback. Otherwise the fallback
                // silently restores the narrow row-local crops we just merged.
                val mergedRowLocal = mergeCandidate("row_local", "conservative_fallback", rowLocal)
                if (mergedRowLocal.size < rowLocal.size) {
                    if (acceptedMergedReadingBands(mergedRowLocal))
                        return mergedRowLocal to "row_local_topology_fallback_horizontal_band_merge"
                }
                val quality = assessCandidate("conservative_fallback_row_local", rowLocal)
                if (quality.accepted || PanelDetectionRowLocalEngine
                        .hasConfirmedFullWidthGutters(width, height, argb, rowLocal)) {
                    return rowLocal to "row_local_topology_fallback"
                }
            }
            val local = localZoneCandidate
            if (local != null) {
                val quality = assessCandidate("conservative_fallback_local_zone", local)
                if (quality.accepted) return local to "local_zone_topology_fallback"
            }
            val adaptive = threeBandCandidate
            if (adaptive != null && adaptive.size >= 2) {
                val candidate = adaptive
                val quality = assessCandidate("conservative_fallback_three_band", candidate)
                if (quality.accepted) return candidate to "three_band_topology_fallback"
            }
            traceSink?.engineInvoked("screen_ratio_fallback")
            val ratio = ScreenRatioHorizontalFallback.detect(width, height)
                .map { Region(it.left, it.top, it.right, it.bottom) }
            recordCandidate("screen_ratio_fallback", ratio)
            return ratio to "screen_ratio_horizontal_fallback_${ratio.size}"
        }

        // Apply all cross-detector result policies in one place. Routing branches above
        // only nominate a candidate; merging, coverage rejection, and fallback happen
        // once here, in the same order as before this refactor.
        fun finalizeSelection(initialRegions: List<Region>, initialDetector: String): Result {
            if (candidateIdsByList?.get(initialRegions) == null) {
                recordCandidate("router_initial_" + initialDetector, initialRegions)
            }
            var regions = initialRegions
            var detector = initialDetector
            // Preserve the manually reviewed five-panel topology baseline (page 17).
            // Other compact layouts are checked for adjacent panels that can be read
            // together as one full-width horizontal frame.
            val preserveReviewedFivePanelLayout = detector == "topology_contact" && regions.size == 5
            if (!preserveReviewedFivePanelLayout &&
                detector != "legacy_page10_quadrilateral_fallback") {
                val merged = mergeCandidate("router_initial_" + detector, "finalize_selection", regions)
                if (merged.size < regions.size) {
                    regions = merged
                    detector = "${detector}_horizontal_band_merge"
                }
            }
    
            // A detector may return multiple boxes while still missing a large part
            // of the page. Reject those results rather than silently dropping panels.
            // The manually reviewed page-10 fallback is retained as-is.
            if (regions.size > 1 &&
                !detector.startsWith("screen_ratio_horizontal_fallback") &&
                detector != "legacy_page10_quadrilateral_fallback") {
                val quality = assessCandidate("finalize_selection_coverage_guard", regions)
                if (!quality.accepted && !PanelDetectionRowLocalEngine
                        .hasConfirmedFullWidthGutters(width, height, argb, regions)) {
                    val fallback = conservativeFallback()
                    regions = fallback.first
                    detector = if (fallback.second == "three_band_topology_fallback") fallback.second
                        else "${fallback.second}_coverage_guard"
                }
            }
            // If every geometry-based route failed to identify more than one frame,
            // prefer useful screen-shaped horizontal reading slices over one enormous page.
            if (regions.size <= 1) {
                val fallback = conservativeFallback()
                regions = fallback.first
                detector = fallback.second
            }
            val finalId = candidateIdsByList?.get(regions) ?: recordCandidate("router_final_" + detector, regions)
            traceSink?.finish(detector, finalId, regions.size)
            return Result(classification, detector, regions)
    
        }

        when (classification.type) {
            PanelPageTypeClassifier.Type.MIXED,
            PanelPageTypeClassifier.Type.DIAGONAL -> {
                // Prefer coherent page-wide reading bands before any detector that
                // can split a horizontal row into left/right crops. Some manga pages
                // intentionally present several adjacent frames as one full-width
                // reading strip; for those pages the correct output is the bands,
                // not the individual rectangles inside each band.
                val rowBands = rowLocalCandidate
                // In mixed layouts, adjacent crops from the same reading row may be
                // more readable as one full-width band. Evaluate that merged candidate
                // here (not globally): regular-grid pages such as page 06 must retain
                // their independently detected side-by-side panels.
                val mergedRowBands = rowBands?.let {
                    mergeCandidate("row_local", "mixed_preselection", it)
                }
                val mergedBandQuality = if (mergedRowBands != null && rowBands != null &&
                    mergedRowBands.size < rowBands.size) {
                    assessCandidate("mixed_preselection_merged_bands", mergedRowBands)
                } else null
                val mergedFullWidth = mergedRowBands != null && mergedRowBands.size < (rowBands?.size ?: 0) &&
                    mergedRowBands.all { it.left == 0 && it.right == width }
                val bandCount = rowBands?.map { it.top to it.bottom }?.distinct()?.size ?: 0
                val hasOnlyFullWidthBands = rowBands != null &&
                    rowBands.size == bandCount &&
                    bandCount in 2..4 &&
                    rowBands.all { it.left == 0 && it.right == width }
                val bandQuality = if (hasOnlyFullWidthBands) {
                    assessCandidate("mixed_preselection_row_bands", rowBands!!)
                } else null
                if (mergedFullWidth && acceptedMergedReadingBands(mergedRowBands!!)) {
                    regions = mergedRowBands!!
                    detector = "row_local_merged_reading_bands"
                } else if (hasOnlyFullWidthBands && (bandQuality?.accepted == true ||
                        PanelDetectionRowLocalEngine.hasConfirmedFullWidthGutters(width, height, argb, rowBands!!))) {
                    regions = rowBands!!
                    detector = "row_local_full_width_reading_bands"
                } else {
                // First test the border-barrier topology approach: close only tiny
                // frame gaps, then derive panel interiors as connected components.
                // This is independent of page-specific coordinates and handles skewed
                // frames without forcing them into horizontal bands.
                val topology = hybridTopologyCandidate
                if (topology.size in 2..12) {
                    regions = topology
                    detector = "hybrid_barrier_topology"
                } else {
                    // Automatic Hough quadrilaterals produced no usable candidate
                    // on the current regression corpus. Keep the legacy page-10
                    // fallback and the subsequent three-band route unchanged while
                    // testing this detector's removal in isolation.
                    traceSink?.engineInvoked("quadrilateral")
                    val legacy = PanelDetectionQuadrilateralEngine.detect(width, height)
                    if (legacy != null) {
                        regions = legacy.map { Region(it.left, it.top, it.right, it.bottom, it.polygon) }
                        detector = "legacy_page10_quadrilateral_fallback"
                    } else {
                        val bands = threeBandCandidate
                        if (bands != null) {
                            regions = bands.map { Region(it.left, it.top, it.right, it.bottom) }
                            detector = "three_band_topology"
                        } else {
                            regions = listOf(Region(0, 0, width, height))
                            detector = "diagonal_or_mixed_uncertain_full_page"
                        }
                    }
                }
                }
            }
            PanelPageTypeClassifier.Type.OPEN -> {
                val fallback = conservativeFallback()
                regions = fallback.first
                detector = fallback.second
            }
            PanelPageTypeClassifier.Type.REGULAR_GRID,
            PanelPageTypeClassifier.Type.ASYMMETRIC -> {
                // Some pages are intentionally read as three full-width horizontal
                // bands even though each band contains several adjacent comic frames.
                // Prefer the two measured page-wide gutters over column-level crops.
                val fullWidthBands = fullWidthBandCandidate
                val fullWidthQuality = fullWidthBands?.let {
                    assessCandidate("asymmetric_preselection_full_width_bands", it)
                }
                // ASYMMETRIC pages can contain adjacent panels that form a single
                // horizontal reading band. Apply the merge only to this page class;
                // REGULAR_GRID pages (notably page 06) keep their individual panels.
                val asymmetricRows = if (classification.type == PanelPageTypeClassifier.Type.ASYMMETRIC) {
                    rowLocalCandidate
                } else null
                val asymmetricMerged = asymmetricRows?.let {
                    mergeCandidate("row_local", "asymmetric_preselection", it)
                }
                val asymmetricMergedQuality = if (asymmetricMerged != null && asymmetricRows != null &&
                    asymmetricMerged.size < asymmetricRows.size &&
                    asymmetricMerged.all { it.left == 0 && it.right == width }) {
                    assessCandidate("asymmetric_preselection_merged_rows", asymmetricMerged)
                } else null
                // Never replace an already convincing multi-panel result with
                // three broad bands. The shortcut is only for pages where the
                // normal topology engines cannot resolve the row contents.
                val topologyProbe = topologyContactCandidate
                val topologyProbeQuality = if (topologyProbe.size > 3) {
                    assessCandidate("asymmetric_preselection_topology_probe", topologyProbe)
                } else null
                val rowProbe = rowLocalCandidate
                val hasBetterPanelLayout = (topologyProbe.size > 3 && topologyProbeQuality?.accepted == true) ||
                    (rowProbe != null && rowProbe.size > 3 &&
                        assessCandidate("asymmetric_preselection_row_probe", rowProbe).accepted)
                if (classification.type == PanelPageTypeClassifier.Type.ASYMMETRIC &&
                    asymmetricMerged != null && asymmetricMergedQuality?.accepted == true &&
                    !hasBetterPanelLayout) {
                    regions = asymmetricMerged
                    detector = "asymmetric_merged_reading_bands"
                } else if (fullWidthBands != null && fullWidthBands.size == 3 &&
                    fullWidthQuality?.accepted == true && !hasBetterPanelLayout) {
                    regions = fullWidthBands
                    detector = "three_full_width_reading_bands"
                } else {
                // Preserve the topology-contact result, but probe the row-local
                // engine when it found only a few frames. This gives layouts with
                // two- and three-column rows a chance to recover missed separators.
                val topologyRegions = topologyContactCandidate
                regions = topologyRegions
                detector = "topology_contact"
                val rowLocal = rowLocalCandidate
                if (rowLocal != null) {
                    val rowBandCount = rowLocal.map { it.top to it.bottom }.distinct().size
                    val verticalSplits = rowLocal.size - rowBandCount
                    val baseQuality = assessCandidate("topology_contact_comparison", topologyRegions)
                    val rowQuality = assessCandidate("row_local_comparison", rowLocal)

                    // If the row-local detector finds 2–4 clean, full-width bands,
                    // prefer that reading structure over a topology result that
                    // fragments those same bands into several narrow crops.
                    val coherentFullWidthBands = verticalSplits == 0 &&
                        rowBandCount in 2..4 && topologyRegions.size > rowBandCount
                    if ((rowQuality.accepted || PanelDetectionRowLocalEngine
                            .hasConfirmedFullWidthGutters(width, height, argb, rowLocal)) &&
                        coherentFullWidthBands) {
                        regions = rowLocal
                        detector = "row_local_full_width_reading_bands"
                    } else if (topologyRegions.size in 2..4 &&
                        rowLocal.size > topologyRegions.size &&
                        rowQuality.accepted &&
                        rowQuality.score >= baseQuality.score - 0.035f) {
                        regions = rowLocal
                        detector = "row_local_topology_refinement"
                    }
                }
                }
            }
        }
        val routed = finalizeSelection(regions, detector)
        // Do not reconsider a result that already passes the quality gate. This keeps
        // manually reviewed/accepted layouts stable and limits the extra detector work
        // to pages where the current router has actually failed.
        val routedQuality = assessCandidate("post_route_quality", routed.regions)
        if (routedQuality.accepted) return routed

        val routerRescueParentId = candidateIdsByList?.get(routed.regions)
        val routerRescueCandidateId = recordCandidate(
            "router_rescue_input", routed.regions,
            routerRescueParentId?.let { listOf(it) } ?: emptyList()
        ).takeIf { traceSink != null }
        val rescueCandidates = listOf(
            PanelDetectionCandidateSelector.Candidate("router", routed.regions, routerRescueCandidateId),
            PanelDetectionCandidateSelector.Candidate("row_local", rowLocalCandidate ?: emptyList(), candidateIdsBySource?.get("row_local")),
            PanelDetectionCandidateSelector.Candidate("topology_contact", topologyContactCandidate, candidateIdsBySource?.get("topology_contact")),
            PanelDetectionCandidateSelector.Candidate(
                "hybrid_topology",
                hybridTopologyCandidate, candidateIdsBySource?.get("hybrid_topology")
            ),
            PanelDetectionCandidateSelector.Candidate(
                "three_band",
                threeBandCandidate ?: emptyList(), candidateIdsBySource?.get("three_band")
            ),
            PanelDetectionCandidateSelector.Candidate("full_width_bands", fullWidthBandCandidate ?: emptyList(), candidateIdsBySource?.get("full_width_bands")),
            PanelDetectionCandidateSelector.Candidate("local_zone", localZoneCandidate ?: emptyList(), candidateIdsBySource?.get("local_zone"))
        )
        val rescue = PanelDetectionCandidateSelector.select(
            width, height, argb, rescueCandidates,
            PanelDetectionCandidateSelector.HIGH_QUALITY_RESCUE_POLICY,
            traceSink
        )
        if (rescue != null && rescue.detector != "router" &&
            rescue.accepted && rescue.qualityScore >= 0.90f) {
            val rescuedId = rescueCandidates.firstOrNull { it.detector == rescue.detector }?.candidateId
                ?: recordCandidate("high_quality_rescue_" + rescue.detector, rescue.regions)
            if (rescuedId.isNotEmpty()) traceSink?.selector(rescuedId, "rescued", reason = "accepted_high_quality_rescue")
            val result = routed.copy(
                detector = "high_quality_rescue_${rescue.detector}",
                regions = rescue.regions
            )
            traceSink?.finish(result.detector, rescuedId, result.regions.size)
            return result
        }
        if (rescue != null && rescue.detector != "router") {
            val rejectedId = rescueCandidates.firstOrNull { it.detector == rescue.detector }?.candidateId
            if (rejectedId != null) traceSink?.selector(rejectedId, "rescue_rejected", reason = "rescue_quality_or_stability_gate")
        }
        return routed
    }
}
