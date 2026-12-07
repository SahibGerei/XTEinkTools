package com.xteink.tools

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Row-first XY segmentation for mixed layouts.
 *
 * The detector does not accept every bright scanline as a panel boundary.
 * It generates a small set of plausible row/column combinations and lets the
 * shared quality evaluator rank complete layouts. This prevents a few white
 * areas inside artwork from fragmenting a page into many narrow strips.
 */
internal object PanelDetectionRowLocalEngine {
    private data class Line(val position: Int, val support: Float)
    private data class RowOption(
        val regions: List<PanelPageTypeRouter.Region>,
        val columns: Int,
        val support: Float
    )

    fun detect(
        width: Int,
        height: Int,
        argb: IntArray,
        rtl: Boolean,
        diagnostics: MutableMap<String, String>? = null
    ): List<PanelPageTypeRouter.Region>? {
        if (width < 240 || height < 360 || argb.size < width * height) {
            diagnostics?.put("exit", "invalid_dimensions")
            return null
        }

        val rawHorizontal = findGutters(width, height, argb, horizontal = true)
        if (rawHorizontal.isEmpty()) {
            diagnostics?.put("exit", "no_horizontal_gutters")
            return null
        }

        // Cache continuous-boundary evidence once per candidate. Bright scanlines
        // inside a large illustration often score well as gutters, but lack a
        // continuous separator across the page. Keep only boundaries with
        // independently measured continuity; calibration is based on the
        // regression pages (06: false=0.49/0.51, true=0.62/0.75;
        // 08: true narrow-band boundaries=0.96/0.96).
        val horizontalEvidence = rawHorizontal.associate {
            it.position to horizontalSeparatorEvidence(width, height, it.position, argb)
        }
        val horizontal = rawHorizontal.filter {
            (horizontalEvidence[it.position] ?: 0f) >= 0.62f
        }
        diagnostics?.put("horizontal_gutters",
            horizontal.joinToString { "${it.position}:${"%.2f".format(it.support)}" })
        diagnostics?.put("horizontal_boundary_evidence",
            rawHorizontal.joinToString { "${it.position}:${"%.2f".format(horizontalEvidence[it.position] ?: 0f)}" })
        if (horizontal.isEmpty()) {
            diagnostics?.put("exit", "no_continuous_horizontal_gutters")
            return null
        }
        val rowLayouts = mutableListOf<List<Line>>()
        for (count in 1..3) {
            for (selection in combinations(horizontal, count)) {
                val bounds = listOf(0) + selection.map { it.position }.sorted() + listOf(height)
                val heights = bounds.zipWithNext().map { it.second - it.first }
                // Allow narrow but real interstitial strips (e.g. a 12–14% manga
                // band) while still rejecting tiny scanline fragments.
                val ordered = selection.sortedBy { it.position }
                val strongInterstitialBands = heights.indices.all { index ->
                    val bandHeight = heights[index]
                    if (bandHeight >= height * 0.15f || index == 0 || index == heights.lastIndex) {
                        true
                    } else {
                        // A narrow middle strip is intentional only when BOTH of
                        // its enclosing boundaries are continuous across the page.
                        // This preserves page 08's narrow band while rejecting
                        // false short rows cut out of a large illustration (page 06).
                        val upper = ordered[index - 1].position
                        val lower = ordered[index].position
                        (horizontalEvidence[upper] ?: 0f) >= 0.80f &&
                            (horizontalEvidence[lower] ?: 0f) >= 0.80f
                    }
                }
                if (heights.all { it >= height * 0.09f && it <= height * 0.72f } &&
                    strongInterstitialBands) {
                    rowLayouts += ordered.map { line ->
                        val boundary = horizontalEvidence[line.position] ?: 0f
                        Line(line.position, line.support * 0.35f + boundary * 0.65f)
                    }
                }
            }
        }
        diagnostics?.put("row_layouts_considered", rowLayouts.size.toString())
        if (rowLayouts.isEmpty()) {
            diagnostics?.put("exit", "no_plausible_row_layout")
            return null
        }

        data class Layout(val rows: List<RowOption>, val support: Float)
        val layouts = mutableListOf<Layout>()

        for (rowLines in rowLayouts) {
            val rowBounds = listOf(0) + rowLines.map { it.position } + listOf(height)
            // A narrow strip enclosed by two strong gutters is a reading band in
            // its own right. On such pages preserve the sequential full-width
            // composition instead of inventing vertical crops in adjacent artwork.
            val hasNarrowBand = rowBounds.zipWithNext().any {
                it.second - it.first < height * 0.15f
            }
            val rowOptions = mutableListOf<List<RowOption>>()
            for ((top, bottom) in rowBounds.zipWithNext()) {
                val rowHeight = bottom - top
                val rawVertical = findGutters(width, rowHeight, argb, horizontal = false, yOffset = top)
                    .filter { it.position > width * 0.12f && it.position < width * 0.88f }
                val measuredVertical = rawVertical.map { it to separatorEvidence(width, top, bottom, it.position, argb) }
                val vertical = measuredVertical
                    .filter { it.second >= 0.60f }
                    .sortedByDescending { it.first.support * 0.65f + it.second * 0.35f }
                    .take(3)

                diagnostics?.put(
                    "rows_${top}_vertical_candidates",
                    measuredVertical.joinToString { "${it.first.position}:${"%.2f".format(it.first.support)}/edge=${"%.2f".format(it.second)}" }
                )

                val options = mutableListOf<RowOption>()
                options += RowOption(
                    listOf(PanelPageTypeRouter.Region(0, top, width, bottom)),
                    1,
                    0f
                )
                // Try one or two independently supported separators per row.
                // Two are needed for three-column manga rows, but each boundary
                // must pass the slanted-gutter continuity test above.
                if (!hasNarrowBand && vertical.isNotEmpty()) {
                    for (separatorCount in 1..min(2, vertical.size)) {
                        for (selection in combinations(vertical, separatorCount)) {
                            val columns = listOf(0) + selection.map { it.first.position }.sorted() + listOf(width)
                            if (columns.zipWithNext().any { it.second - it.first < width * 0.20f }) continue
                            val regions = columns.zipWithNext().map { (left, right) ->
                                PanelPageTypeRouter.Region(left, top, right, bottom)
                            }
                            options += RowOption(
                                regions,
                                columns.size - 1,
                                selection.sumOf { (it.first.support * 0.55f + it.second * 0.45f).toDouble() }.toFloat()
                            )
                        }
                    }
                }
                rowOptions += options
            }

            fun collect(index: Int, selected: MutableList<RowOption>) {
                if (index < rowOptions.size) {
                    for (option in rowOptions[index]) {
                        selected += option
                        collect(index + 1, selected)
                        selected.removeAt(selected.lastIndex)
                    }
                    return
                }
                val counts = selected.map { it.columns }
                // A page may intentionally be composed of full-width horizontal
                // reading bands. Do not require a mixture of single- and multi-column
                // rows: that old requirement forced otherwise coherent bands to split.
                val regions = selected.flatMap { it.regions }
                if (regions.size !in 2..12) return
                if (regions.any { it.width.toFloat() / max(1, it.height) > 5.2f }) return
                val rowSupport = rowLines.sumOf { it.support.toDouble() }.toFloat() / max(1, rowLines.size)
                val columnSupport = selected.sumOf { it.support.toDouble() }.toFloat() / max(1, selected.size)
                layouts += Layout(selected.toList(), rowSupport * 0.6f + columnSupport * 0.4f)
            }
            collect(0, mutableListOf())
        }

        // Rank cheaply by gutter evidence first, then run the expensive full-page
        // quality evaluator only on a bounded shortlist.
        val shortlist = layouts.sortedByDescending { it.support }.take(48)
        var best: List<PanelPageTypeRouter.Region>? = null
        var bestScore = Float.NEGATIVE_INFINITY
        var acceptedLayouts = 0
        var evaluatedLayouts = 0
        var bestQuality = "none"
        var bestVerticalSplits = Int.MAX_VALUE
        var bestFullWidthBands = "none"
        var bestFullWidthBandScore = Float.NEGATIVE_INFINITY
        val fullWidthBandDiagnostics = mutableListOf<String>()

        for (layout in shortlist) {
            val regions = layout.rows.flatMap { it.regions }
            val quality = PanelDetectionQualityEvaluator.assess(width, height, argb, regions)
            evaluatedLayouts++
            val verticalSplits = layout.rows.sumOf { (it.columns - 1).coerceAtLeast(0) }
            // A full-width crop edge may lie inside a bright gutter. The generic
            // evaluator samples contrast immediately beside the crop edge and can
            // miss that separator entirely. In this narrow case, accept the layout
            // only when every internal horizontal edge independently passed the
            // continuous white-corridor detector above, and all other quality
            // checks (coverage, holes, content, overlap, readability) passed.
            val confirmedFullWidthGutters = verticalSplits == 0 && regions.size >= 2 &&
                regions.all { it.left <= 2 && it.right >= width - 2 } &&
                regions.drop(1).all { (horizontalEvidence[it.top] ?: 0f) >= 0.62f }
            val acceptedByGutters = confirmedFullWidthGutters && quality.reasons.all {
                it == "weak_crop_boundary_evidence" || it == "no_coherent_panel_border"
            }
            val effectiveAccepted = quality.accepted || acceptedByGutters
            if (verticalSplits == 0) {
                val bandScore = quality.score
                fullWidthBandDiagnostics += "rows=${regions.size},score=${"%.3f".format(quality.score)},accepted=$effectiveAccepted,gutterOverride=$acceptedByGutters,coverage=${"%.3f".format(quality.coverage)},hole=${"%.3f".format(quality.largestHole)},continuity=${"%.3f".format(quality.boundaryContinuity)},uncovered=${"%.3f".format(quality.uncoveredContent)},reasons=${quality.reasons.joinToString("+")},bounds=${regions.joinToString { "[${it.left},${it.top},${it.right},${it.bottom}]" }}"
                if (bandScore > bestFullWidthBandScore) {
                    bestFullWidthBandScore = bandScore
                    bestFullWidthBands = "score=${"%.3f".format(quality.score)},accepted=$effectiveAccepted,rows=${regions.size},bounds=${regions.joinToString { "[${it.left},${it.top},${it.right},${it.bottom}]" }}"
                }
            }
            if (!effectiveAccepted) continue
            acceptedLayouts++
            // Prefer a small number of full-width reading bands over fragmented
            // columns when both layouts have comparable visual evidence.
            // A vertical split is only worthwhile when it materially improves the crop
            // quality. Prefer a single full-width reading band when both layouts
            // are acceptable; adjacent frames can be read together on the device.
            val confirmedBandBonus = if (verticalSplits == 0 &&
                hasConfirmedFullWidthGutters(width, height, argb, regions)) {
                (regions.size - 1) * 0.02f
            } else 0f
            val combined = quality.score * 0.75f + layout.support * 0.25f -
                verticalSplits * 0.10f + confirmedBandBonus
            if (combined > bestScore) {
                bestScore = combined
                bestVerticalSplits = verticalSplits
                val rowBounds = regions.map { it.top }.distinct().sorted()
                best = regions.sortedWith(
                    compareBy<PanelPageTypeRouter.Region> { it.top }
                        .thenBy { if (rtl) -it.left else it.left }
                )
                val counts = layout.rows.joinToString { it.columns.toString() }
                bestQuality = "score=${"%.3f".format(quality.score)},continuity=${"%.3f".format(quality.boundaryContinuity)},counts=$counts,verticalSplits=$verticalSplits"
            }
        }

        diagnostics?.put("layout_combinations", layouts.size.toString())
        diagnostics?.put("quality_shortlist_size", shortlist.size.toString())
        diagnostics?.put("layouts_evaluated", evaluatedLayouts.toString())
        diagnostics?.put("quality_accepted_layouts", acceptedLayouts.toString())
        diagnostics?.put("best_vertical_splits", if (bestVerticalSplits == Int.MAX_VALUE) "none" else bestVerticalSplits.toString())
        diagnostics?.put("best_full_width_bands", bestFullWidthBands)
        diagnostics?.put("full_width_band_candidates", fullWidthBandDiagnostics.joinToString(" || "))
        diagnostics?.put("best_quality", bestQuality)
        diagnostics?.put(
            "candidate_regions",
            best?.joinToString { "[${it.left},${it.top},${it.right},${it.bottom}]" } ?: "none"
        )
        diagnostics?.put("exit", if (best == null) "no_quality_accepted_mixed_layout" else "candidate_ready")
        return best
    }

    /**
     * Accepts full-width reading bands only when every internal cut is backed
     * by the row-local detector's continuous white/dark gutter evidence and
     * the generic evaluator rejects solely its immediate-edge border metrics.
     */
    fun hasConfirmedFullWidthGutters(
        width: Int,
        height: Int,
        argb: IntArray,
        regions: List<PanelPageTypeRouter.Region>
    ): Boolean {
        if (regions.size !in 2..4 || regions.any { it.left > 2 || it.right < width - 2 }) return false
        val ordered = regions.sortedBy { it.top }
        if (ordered.first().top > 2 || ordered.last().bottom < height - 2 ||
            ordered.zipWithNext().any { (a, b) -> a.bottom > b.top || abs(a.bottom - b.top) > 3 }) return false
        val quality = PanelDetectionQualityEvaluator.assess(width, height, argb, ordered)
        if (quality.accepted) return true
        if (quality.reasons.any { it != "weak_crop_boundary_evidence" && it != "no_coherent_panel_border" }) return false
        return ordered.drop(1).all { horizontalSeparatorEvidence(width, height, it.top, argb) >= 0.62f }
    }

    /**
     * Measure whether a horizontal candidate is a continuous separator across
     * the page, rather than a bright gap inside one illustration. The path may
     * drift slightly to follow skewed panel borders.
     */
    private fun horizontalSeparatorEvidence(
        width: Int,
        height: Int,
        y: Int,
        argb: IntArray
    ): Float {
        fun gray(px: Int, py: Int): Int {
            val c = argb[py.coerceIn(0, height - 1) * width + px.coerceIn(0, width - 1)]
            return ((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 +
                (c and 255) * 114) / 1000
        }

        val samples = max(24, width / 4)
        val radius = max(14, (height * 0.075f).toInt())
        val step = 2
        val positions = (y - radius..y + radius step step).map {
            it.coerceIn(12, height - 13)
        }.distinct()
        if (positions.size < 3) return 0f

        val local = Array(samples) { FloatArray(positions.size) }
        for (i in 0 until samples) {
            val x = (i + 0.5f) * width / samples
            for (j in positions.indices) {
                val py = positions[j]
                val center = (gray(x.toInt(), py - 2) + gray(x.toInt(), py - 1) +
                    gray(x.toInt(), py) + gray(x.toInt(), py + 1) + gray(x.toInt(), py + 2)) / 5
                val above = (gray(x.toInt(), py - 10) + gray(x.toInt(), py - 8) +
                    gray(x.toInt(), py - 6)) / 3
                val below = (gray(x.toInt(), py + 6) + gray(x.toInt(), py + 8) +
                    gray(x.toInt(), py + 10)) / 3
                val whiteGap = hasWideWhiteCorridor(
                    grayAt = ::gray,
                    horizontal = true,
                    fixed = x.toInt(),
                    center = py,
                    axisLength = height
                )
                local[i][j] = when {
                    whiteGap -> 1f
                    center <= 150 && above >= center + 24 && below >= center + 24 -> 1f
                    else -> 0f
                }
            }
        }

        val maxShift = max(4, (height * 0.012f).toInt())
        val penaltyPerPixel = 0.018f
        var previous = local[0].copyOf()
        val back = Array(samples) { IntArray(positions.size) { -1 } }
        for (i in 1 until samples) {
            val current = FloatArray(positions.size) { Float.NEGATIVE_INFINITY }
            val maxIndexShift = maxShift / step + 1
            for (j in positions.indices) {
                val first = (j - maxIndexShift).coerceAtLeast(0)
                val last = (j + maxIndexShift).coerceAtMost(positions.lastIndex)
                for (k in first..last) {
                    val shift = kotlin.math.abs(positions[j] - positions[k])
                    if (shift > maxShift) continue
                    val candidate = previous[k] - shift * penaltyPerPixel + local[i][j]
                    if (candidate > current[j]) {
                        current[j] = candidate
                        back[i][j] = k
                    }
                }
            }
            previous = current
        }

        var state = previous.indices.maxByOrNull { previous[it] } ?: return 0f
        val hits = BooleanArray(samples)
        for (i in samples - 1 downTo 0) {
            hits[i] = local[i][state] > 0.5f
            if (i > 0) {
                val prior = back[i][state]
                if (prior < 0) return 0f
                state = prior
            }
        }
        val hitRatio = hits.count { it }.toFloat() / samples
        var run = 0
        var longest = 0
        for (hit in hits) {
            if (hit) {
                run++
                longest = max(longest, run)
            } else run = 0
        }
        return hitRatio * 0.65f + longest.toFloat() / samples * 0.35f
    }

    /**
     * Validate a proposed vertical split over the entire row. A bright scanline
     * alone is insufficient: blank space inside a drawing can look like a gutter.
     * We require repeated contrast between the central corridor and at least one
     * flanking area, which is more characteristic of a panel boundary.
     */
    /**
     * Validate a vertical split by following a locally supported gutter through
     * the row. The path may drift slightly from left to right, allowing slanted
     * panel borders while rejecting isolated bright gaps inside the artwork.
     */
    private fun separatorEvidence(
        width: Int,
        top: Int,
        bottom: Int,
        x: Int,
        argb: IntArray
    ): Float {
        fun gray(px: Int, py: Int): Int {
            val c = argb[py.coerceIn(top, bottom - 1) * width + px.coerceIn(0, width - 1)]
            return ((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 +
                (c and 255) * 114) / 1000
        }

        val samples = max(24, (bottom - top) / 4)
        val radius = max(14, (width * 0.075f).toInt())
        val step = 2
        val positions = (x - radius..x + radius step step).map { it.coerceIn(12, width - 13) }.distinct()
        if (positions.size < 3) return 0f

        val local = Array(samples) { FloatArray(positions.size) }
        for (i in 0 until samples) {
            val y = top + ((i + 0.5f) * (bottom - top) / samples).toInt()
            for (j in positions.indices) {
                val px = positions[j]
                val center = (gray(px - 2, y) + gray(px - 1, y) + gray(px, y) +
                    gray(px + 1, y) + gray(px + 2, y)) / 5
                val left = (gray(px - 10, y) + gray(px - 8, y) + gray(px - 6, y)) / 3
                val right = (gray(px + 6, y) + gray(px + 8, y) + gray(px + 10, y)) / 3
                val whiteGap = hasWideWhiteCorridor(
                    grayAt = ::gray,
                    horizontal = false,
                    fixed = y,
                    center = px,
                    axisLength = width
                )
                local[i][j] = when {
                    whiteGap -> 1f
                    center <= 150 && left >= center + 24 && right >= center + 24 -> 1f
                    else -> 0f
                }
            }
        }

        // Dynamic programming finds the strongest continuous path. Limit per-step
        // movement so the path can follow a slanted gutter but not jump between
        // unrelated bright objects on opposite sides of the row.
        val maxShift = max(4, (width * 0.012f).toInt())
        val penaltyPerPixel = 0.018f
        var previous = local[0].copyOf()
        val back = Array(samples) { IntArray(positions.size) { -1 } }
        for (i in 1 until samples) {
            val current = FloatArray(positions.size) { Float.NEGATIVE_INFINITY }
            for (j in positions.indices) {
                for (k in positions.indices) {
                    val shift = abs(positions[j] - positions[k])
                    if (shift > maxShift) continue
                    val candidate = previous[k] - shift * penaltyPerPixel + local[i][j]
                    if (candidate > current[j]) {
                        current[j] = candidate
                        back[i][j] = k
                    }
                }
            }
            previous = current
        }

        var state = previous.indices.maxByOrNull { previous[it] } ?: return 0f
        val pathHits = BooleanArray(samples)
        for (i in samples - 1 downTo 0) {
            pathHits[i] = local[i][state] > 0.5f
            if (i > 0) {
                val prior = back[i][state]
                if (prior < 0) return 0f
                state = prior
            }
        }
        val hits = pathHits.count { it }
        var run = 0
        var longestRun = 0
        for (hit in pathHits) {
            if (hit) {
                run++
                longestRun = max(longestRun, run)
            } else run = 0
        }
        val hitRatio = hits.toFloat() / samples
        val runRatio = longestRun.toFloat() / samples
        return hitRatio * 0.65f + runRatio * 0.35f
    }

    /**
     * Accept a separator as a real empty corridor, not just a bright center
     * pixel with dark pixels a few pixels away. This matters for manga gutters:
     * wide white gaps have a flat white interior, so the old +/-6..10px edge
     * test rejected precisely the widest and clearest separators.
     *
     * The corridor must have a plausible width and darker content on both
     * flanks. That avoids treating a large white sky/background as a gutter.
     */
    private fun hasWideWhiteCorridor(
        grayAt: (Int, Int) -> Int,
        horizontal: Boolean,
        fixed: Int,
        center: Int,
        axisLength: Int
    ): Boolean {
        fun sample(position: Int): Int =
            if (horizontal) grayAt(fixed, position.coerceIn(0, axisLength - 1))
            else grayAt(position.coerceIn(0, axisLength - 1), fixed)

        val centerGray = sample(center)
        if (centerGray < 205) return false

        val minWidth = max(4, (axisLength * 0.004f).toInt())
        val maxWidth = max(18, (axisLength * 0.08f).toInt())
        var low = center
        var high = center
        while (low > 0 && center - low < maxWidth && sample(low - 1) >= 205) low--
        while (high < axisLength - 1 && high - center < maxWidth && sample(high + 1) >= 205) high++

        val gapWidth = high - low + 1
        if (gapWidth !in minWidth..maxWidth) return false

        val flankOffset = max(3, gapWidth / 3)
        val before = sample(low - flankOffset)
        val after = sample(high + flankOffset)
        return before <= 193 && after <= 193
    }

    private fun <T> combinations(items: List<T>, count: Int): List<List<T>> {
        if (count <= 0 || count > items.size) return emptyList()
        val result = mutableListOf<List<T>>()
        fun visit(start: Int, current: MutableList<T>) {
            if (current.size == count) {
                result += current.toList()
                return
            }
            val remaining = count - current.size
            for (i in start..items.size - remaining) {
                current += items[i]
                visit(i + 1, current)
                current.removeAt(current.lastIndex)
            }
        }
        visit(0, mutableListOf())
        return result
    }

    /**
     * Score each scanline by brightness and local calmness, then collapse
     * contiguous high-scoring lines and apply non-maximum suppression.
     */
    private fun findGutters(
        width: Int,
        height: Int,
        argb: IntArray,
        horizontal: Boolean,
        yOffset: Int = 0
    ): List<Line> {
        val axis = if (horizontal) height else width
        val cross = if (horizontal) width else height
        val from = (axis * 0.07f).toInt()
        val to = (axis * 0.93f).toInt()
        val scores = FloatArray(axis)
        val crossFrom = (cross * 0.035f).toInt()
        val crossTo = (cross * 0.965f).toInt()
        val step = max(1, cross / 420)

        fun grayAt(x: Int, y: Int): Int {
            val c = argb[y * width + x]
            return ((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 +
                (c and 255) * 114) / 1000
        }

        for (p in from until to) {
            var bright = 0
            var calm = 0
            var total = 0
            var q = crossFrom
            while (q < crossTo) {
                val x = if (horizontal) q else p
                val y = if (horizontal) p + yOffset else q + yOffset
                val g = grayAt(x, y)
                val before = if (horizontal) grayAt(x, y - 1) else grayAt(x - 1, y)
                val after = if (horizontal) grayAt(x, y + 1) else grayAt(x + 1, y)
                if (g >= 218) bright++
                if (abs(before - after) <= 24 && abs(g - before) <= 24 && abs(g - after) <= 24) calm++
                total++
                q += step
            }
            val lightRatio = bright.toFloat() / max(1, total)
            val calmRatio = calm.toFloat() / max(1, total)
            scores[p] = 0.62f * lightRatio + 0.38f * calmRatio
        }

        val threshold = if (horizontal) 0.64f else 0.62f
        val candidates = mutableListOf<Line>()
        var p = from
        while (p < to) {
            if (scores[p] < threshold) {
                p++
                continue
            }
            val start = p
            var sum = 0f
            var peak = 0f
            while (p < to && scores[p] >= threshold) {
                sum += scores[p]
                peak = max(peak, scores[p])
                p++
            }
            if (p - start >= 2) {
                candidates += Line(
                    (start + p - 1) / 2,
                    sum / (p - start) * 0.7f + peak * 0.3f
                )
            }
        }

        val minDistance = if (horizontal) max(24, height / 10) else max(20, width / 12)
        val selected = mutableListOf<Line>()
        for (line in candidates.sortedByDescending { it.support }) {
            if (selected.none { abs(it.position - line.position) < minDistance }) selected += line
        }
        return selected.sortedBy { it.position }
    }
}
