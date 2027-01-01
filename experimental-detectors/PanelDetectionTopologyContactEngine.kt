package com.xteink.tools

import kotlin.math.max
import kotlin.math.min

/**
 * Enclosed-region topology experiment.
 *
 * Thin artwork strokes are removed from the barrier mask while thick panel
 * borders are retained and small border gaps are sealed. The remaining light
 * connected components are candidate panel interiors. This detector is
 * deliberately conservative and does not split a component by whitespace.
 */
internal object PanelDetectionTopologyContactEngine {
    data class Region(val left: Int, val top: Int, val right: Int, val bottom: Int) {
        val width get() = right - left
        val height get() = bottom - top
        val area get() = width.toLong() * height
    }

    private data class Component(
        val region: Region,
        val pixels: Int,
        val edgeMask: Int,
        val supportedInnerEdges: Int,
        val barrierCoverage: Float
    )

    internal fun interface TraceSink {
        fun record(stage: String, payloadJson: String)
        fun recordBinary(name: String, bytes: ByteArray) {}
    }

    fun detect(width: Int, height: Int, argb: IntArray, rtl: Boolean, traceSink: TraceSink? = null): List<Region> {
        require(width > 0 && height > 0 && argb.size >= width * height)
        if (width < 100 || height < 100) return listOf(Region(0, 0, width, height))

        val size = width * height
        val dark = BooleanArray(size) { i ->
            val c = argb[i]
            val gray = (((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 + (c and 255) * 114) / 1000)
            gray <= 92
        }

        // Opening removes thin line-art barriers; closing seals small gaps in
        // the thicker panel frame strokes. Both operations are binary and bounded.
        val opened = dilate(erode(dark, width, height), width, height)
        val closed = erode(dilate(opened, width, height), width, height)
        // Bridge only tiny, collinear gaps in already-thick barrier strokes.
        val barriers = bridgeShortGaps(closed, width, height, 10)
        if (traceSink != null) {
            traceSink.recordBinary("barrier-mask.png", encodeBarrierMaskPng(barriers, width, height))
        }
        val light = BooleanArray(size) { !barriers[it] }
        val visited = BooleanArray(size)
        val queue = IntArray(size)
        val components = mutableListOf<Component>()
        var connectedComponentCount = 0
        val componentTrace = mutableListOf<String>()
        val pageArea = size.toLong()

        for (seed in 0 until size) {
            if (!light[seed] || visited[seed]) continue
            var head = 0
            var tail = 0
            queue[tail++] = seed
            visited[seed] = true
            var minX = width
            var minY = height
            var maxX = -1
            var maxY = -1
            var edgeMask = 0
            var barrierContacts = 0
            var pageBoundaryContacts = 0
            while (head < tail) {
                val p = queue[head++]
                val x = p % width
                val y = p / width
                minX = min(minX, x); maxX = max(maxX, x)
                minY = min(minY, y); maxY = max(maxY, y)
                if (x == 0) edgeMask = edgeMask or 1
                if (y == 0) edgeMask = edgeMask or 2
                if (x == width - 1) edgeMask = edgeMask or 4
                if (y == height - 1) edgeMask = edgeMask or 8
                // Track actual contact with thick barriers and page crop edges.
                // This works for diagonal borders too; bbox-axis support alone does not.
                if (x > 0) {
                    if (light[p - 1]) tail = enqueue(p - 1, light, visited, queue, tail)
                    else barrierContacts++
                } else pageBoundaryContacts++
                if (x + 1 < width) {
                    if (light[p + 1]) tail = enqueue(p + 1, light, visited, queue, tail)
                    else barrierContacts++
                } else pageBoundaryContacts++
                if (y > 0) {
                    if (light[p - width]) tail = enqueue(p - width, light, visited, queue, tail)
                    else barrierContacts++
                } else pageBoundaryContacts++
                if (y + 1 < height) {
                    if (light[p + width]) tail = enqueue(p + width, light, visited, queue, tail)
                    else barrierContacts++
                } else pageBoundaryContacts++
            }
            val region = Region(minX, minY, maxX + 1, maxY + 1)
            if (traceSink != null) connectedComponentCount++
            val bboxArea = region.area
            // Exclude the exterior page/background and tiny white holes.
            val supportedEdges = countSupportedEdges(region, barriers, width, height)
            val perimeter = max(1, barrierContacts + pageBoundaryContacts)
            val barrierCoverage = barrierContacts.toFloat() /
                max(1, 2 * (region.width + region.height))
            val pageEdges = Integer.bitCount(edgeMask)
            // Closed interior panels need substantial barrier coverage on their
            // perimeter. Panels clipped by the page edge may use the crop boundary
            // as missing sides, but must still have real frame contact elsewhere.
            val credibleBoundary = when {
                pageEdges >= 2 -> barrierCoverage >= 0.12f
                pageEdges == 1 -> barrierCoverage >= 0.24f && supportedEdges >= 1
                else -> barrierCoverage >= 0.38f && supportedEdges >= 2
            }
            val enoughPixels = tail >= max(180, (pageArea * 0.006).toInt())
            val enoughWidth = region.width >= width * 0.10f
            val enoughHeight = region.height >= height * 0.07f
            val notExterior = bboxArea < pageArea * 0.94
            val acceptedComponent = enoughPixels && enoughWidth && enoughHeight && notExterior && credibleBoundary
            if (traceSink != null) {
                val rejection = when {
                    !enoughPixels -> "too_few_pixels"
                    !enoughWidth -> "too_narrow"
                    !enoughHeight -> "too_short"
                    !notExterior -> "exterior_bbox"
                    !credibleBoundary -> "weak_barrier_coverage"
                    else -> "none"
                }
                if (componentTrace.size < 500) componentTrace += """{"region":${regionJson(region)},"pixels":$tail,"edge_mask":$edgeMask,"page_edges":$pageEdges,"barrier_contacts":$barrierContacts,"page_boundary_contacts":$pageBoundaryContacts,"barrier_coverage":$barrierCoverage,"supported_inner_edges":$supportedEdges,"credible_boundary":$credibleBoundary,"accepted":$acceptedComponent,"rejection":"$rejection"}"""
            }
            if (acceptedComponent) {
                components += Component(region, tail, edgeMask, supportedEdges, barrierCoverage)
            }
        }

        if (traceSink != null) traceSink.record("boundary_diagnostics", boundaryDiagnosticsJson(components.map { it.region }, barriers, width, height))
        traceSink?.record("connected_components", "{\"total\":" + connectedComponentCount + ",\"credible\":" + components.size + ",\"detail_limit\":500,\"detail_truncated\":" + (connectedComponentCount - componentTrace.size).coerceAtLeast(0) + ",\"components\":[" + componentTrace.joinToString(",") + "],\"regions\":" + regionsJson(components.map { it.region }) + "}")
        if (components.isEmpty()) {
            traceSink?.record("early_fallback", "{\"reason\":\"no_credible_components\"}")
            return listOf(Region(0, 0, width, height))
        }

        // Components inside one panel may be separated by remaining ink. Merge
        // only when their boxes are close and overlap strongly in one dimension;
        // never bridge a page-scale gutter.
        val componentRegions = components.map { it.region }
        val merged = mergeFragments(componentRegions, width, height, barriers, traceSink)
        traceSink?.record("fragment_merge", "{\"before\":" + regionsJson(componentRegions) + ",\"after\":" + regionsJson(merged) + "}")
        val candidates = merged.filter {
            it.width >= width * 0.10f && it.height >= height * 0.07f &&
                it.area >= pageArea * 0.006 && it.area < pageArea * 0.90
        }
        traceSink?.record("size_filter", "{\"before\":" + regionsJson(merged) + ",\"after\":" + regionsJson(candidates) + "}")
        val nonNested = candidates.filterNot { a ->
            candidates.any { b -> a != b && contains(b, a) &&
                b.area >= a.area * 1.35 }
        }
        traceSink?.record("nested_filter", "{\"before\":" + regionsJson(candidates) + ",\"after\":" + regionsJson(nonNested) + "}")
        val distinct = nonNested.distinctBy {
            listOf(it.left / 8, it.top / 8, it.right / 8, it.bottom / 8)
        }
        traceSink?.record("deduplication", "{\"before\":" + regionsJson(nonNested) + ",\"after\":" + regionsJson(distinct) + "}")
        if (distinct.size <= 1 || distinct.size > 24) {
            traceSink?.record("early_fallback", "{\"reason\":\"distinct_count_out_of_range\",\"count\":" + distinct.size + "}")
            return listOf(Region(0, 0, width, height))
        }

        // Keep only candidates that participate in a coherent multi-row layout.
        // Isolated components are commonly speech bubbles or dense artwork, not panels.
        // Very large components are also rejected here: they often represent a
        // merged/diagonal region that would make the remaining fragments misleading.
        val rowInput = distinct.filter { it.area < pageArea * 0.72 }
        traceSink?.record("large_component_filter", "{\"before\":" + regionsJson(distinct) + ",\"after\":" + regionsJson(rowInput) + "}")
        val layout = validateRows(rowInput, height, traceSink)
        val accepted = layout.first.toMutableList()
        traceSink?.record("row_validation", "{\"input\":" + regionsJson(rowInput) + ",\"accepted\":" + regionsJson(layout.first) + ",\"accepted_rows\":" + layout.second + "}")

        // Recover a full-width panel row when a strong, continuous horizontal
        // frame separates it from the rest of the page. This is important for
        // layouts such as page 01 (two stacked panels) and page 17 (one wide
        // upper panel above a multi-panel lower layout). Thin speedlines do not
        // qualify because support must span almost the entire inner page width.
        val separators = detectFullWidthSeparators(width, height, argb)
        traceSink?.record("full_width_separators", "{\"rows\":[" + separators.joinToString(",") + "]}")
        val acceptedBeforeBands = accepted.toList()
        if (separators.isNotEmpty()) {
            val boundaries = listOf(0) + separators + listOf(height)
            for (i in 0 until boundaries.lastIndex) {
                val top = boundaries[i]
                val bottom = boundaries[i + 1]
                if (bottom - top < height * 0.14f) continue
                val hasPanelCandidate = accepted.any { candidate ->
                    val centerY = (candidate.top + candidate.bottom) / 2
                    centerY >= top && centerY < bottom
                }
                if (!hasPanelCandidate) {
                    accepted += Region(0, top, width, bottom)
                }
            }
        }

        // A single full-width row is valid when a strong frame line establishes
        // the split. Otherwise retain the stricter multi-row topology requirement.
        traceSink?.record("separator_band_recovery", "{\"before\":" + regionsJson(acceptedBeforeBands) + ",\"after\":" + regionsJson(accepted) + "}")
        val hasStackedRows = separators.isNotEmpty() && accepted.size >= 2
        if (!hasStackedRows && (layout.first.size < 4 || layout.second < 2)) {
            traceSink?.record("final_fallback", "{\"reason\":\"insufficient_multirow_layout\",\"validated_regions\":" + layout.first.size + ",\"validated_rows\":" + layout.second + "}")
            return listOf(Region(0, 0, width, height))
        }
        if (accepted.size < 2 || accepted.size > 24) {
            traceSink?.record("final_fallback", "{\"reason\":\"accepted_count_out_of_range\",\"count\":" + accepted.size + "}")
            return listOf(Region(0, 0, width, height))
        }
        val ordered = readingOrder(accepted, rtl)
        traceSink?.record("final_result", "{\"regions\":" + regionsJson(ordered) + "}")
        return ordered
    }

    /**
     * Fill short gaps only when dark barrier pixels continue collinearly on both
     * sides. This repairs broken frame strokes without treating isolated artwork
     * lines as panel separators.
     */

    /**
     * A valid panel set should contain at least two rows, each with at least
     * two similarly-sized frames whose vertical spans overlap substantially.
     * This intentionally prefers a full-page fallback over isolated artwork cuts.
     */
    private fun validateRows(input: List<Region>, pageHeight: Int, traceSink: TraceSink? = null): Pair<List<Region>, Int> {
        val sorted = input.sortedBy { (it.top + it.bottom) / 2 }
        val rows = mutableListOf<MutableList<Region>>()
        for (region in sorted) {
            val center = (region.top + region.bottom) / 2
            val row = rows.lastOrNull()
            val rowCenter = row?.map { (it.top + it.bottom) / 2 }?.average()
            if (row == null || rowCenter == null ||
                kotlin.math.abs(center - rowCenter) > max(24.0, min(region.height, pageHeight / 3) * 0.24)) {
                rows += mutableListOf(region)
            } else {
                row += region
            }
        }

        val accepted = rows.filter { row ->
            if (row.size < 2) return@filter false
            val heights = row.map { it.height }.sorted()
            val ratio = heights.first().toFloat() / max(1, heights.last())
            val overlap = row.indices.any { i ->
                (i + 1 until row.size).any { j ->
                    val a = row[i]; val b = row[j]
                    val common = max(0, min(a.bottom, b.bottom) - max(a.top, b.top))
                    common.toFloat() / max(1, min(a.height, b.height)) >= 0.45f
                }
            }
            ratio >= 0.70f && overlap
        }
        traceSink?.record("row_groups", "[" + rows.mapIndexed { index, row ->
            val heights = row.map { it.height }.sorted()
            val ratio = heights.first().toFloat() / max(1, heights.last())
            val overlap = row.indices.any { i ->
                (i + 1 until row.size).any { j ->
                    val a = row[i]; val b = row[j]
                    val common = max(0, min(a.bottom, b.bottom) - max(a.top, b.top))
                    common.toFloat() / max(1, min(a.height, b.height)) >= 0.45f
                }
            }
            val acceptedRow = accepted.any { it === row }
            val reason = when {
                row.size < 2 -> "single_region_row"
                ratio < 0.70f -> "height_ratio_below_0.70"
                !overlap -> "vertical_overlap_below_0.45"
                else -> "none"
            }
            """{"index":$index,"region_count":${row.size},"height_ratio":$ratio,"vertical_overlap":$overlap,"accepted":$acceptedRow,"rejection":"$reason","regions":""" + regionsJson(row) + "}"
        }.joinToString(",") + "]")
        return accepted.flatten() to accepted.size
    }

    /**
     * Find true page-wide horizontal frame strokes. A line must be dark over
     * at least 78% of the inner page width; short/local speedlines and dialogue
     * lettering therefore cannot create a row boundary.
     */
    private fun detectFullWidthSeparators(w: Int, h: Int, argb: IntArray): List<Int> {
        val x0 = (w * 0.035f).toInt()
        val x1 = (w * 0.965f).toInt()
        val span = max(1, x1 - x0)
        val scores = FloatArray(h)
        for (y in (h * 0.04f).toInt() until (h * 0.96f).toInt()) {
            var dark = 0
            for (x in x0 until x1) {
                val c = argb[y * w + x]
                val gray = (((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 +
                    (c and 255) * 114) / 1000)
                if (gray <= 82) dark++
            }
            scores[y] = dark.toFloat() / span
        }
        val candidates = mutableListOf<Int>()
        // Manga panel gutters are often rendered as a single-pixel black stroke.
        // Requiring a two-row run misses these borders entirely. Accept a strong
        // one-row peak, but demand near-full-width support and suppress nearby
        // parallel peaks so hatching cannot produce a stack of separators.
        for (row in 1 until h - 1) {
            val score = scores[row]
            if (score < 0.86f || score < scores[row - 1] || score < scores[row + 1]) continue
            if (row >= h * 0.12f && row <= h * 0.88f) candidates += row
        }
        // Coalesce thick borders into one center and discard repeated parallel
        // artwork strokes that are too close to form distinct panel rows.
        val result = mutableListOf<Int>()
        for (candidate in candidates) {
            if (result.isEmpty() || candidate - result.last() >= h * 0.14f) {
                result += candidate
            } else {
                val previous = result.last()
                if (scores[candidate] > scores[previous]) result[result.lastIndex] = candidate
            }
        }
        return result.filter { it >= h * 0.12f && it <= h * 0.88f }
    }

    /**
     * Passive barrier telemetry for credible connected components.
     * Coordinates use the normalized detector canvas. Results never feed selection.
     */
    private fun boundaryDiagnosticsJson(
        regions: List<Region>,
        barriers: BooleanArray,
        w: Int,
        h: Int
    ): String {
        val tolerance = 2 // Two 2x2 morphology passes can shift a barrier edge by at most about two pixels.
        fun q(value: String): String =
            "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
        fun has(horizontal: Boolean, coord: Int, p: Int): Boolean {
            for (offset in -tolerance..tolerance) {
                val x = if (horizontal) p else coord + offset
                val y = if (horizontal) coord + offset else p
                if (x in 0 until w && y in 0 until h && barriers[y * w + x]) return true
            }
            return false
        }
        data class Run(val coord: Int, val start: Int, val end: Int)
        data class Extension(val start: Int, val end: Int, val hits: Int)

        fun horizontalRuns(r: Region): List<Run> {
            val out = mutableListOf<Run>()
            val minLength = max(12, (r.width * 0.15f).toInt())
            for (y in r.top + 3 until r.bottom - 3) {
                var x = r.left + 3
                while (x < r.right - 3) {
                    if (!barriers[y * w + x]) { x++; continue }
                    val begin = x
                    while (x < r.right - 3 && barriers[y * w + x]) x++
                    if (x - begin >= minLength) out += Run(y, begin, x)
                }
            }
            return out
        }
        fun verticalRuns(r: Region): List<Run> {
            val out = mutableListOf<Run>()
            val minLength = max(12, (r.height * 0.15f).toInt())
            for (x in r.left + 3 until r.right - 3) {
                var y = r.top + 3
                while (y < r.bottom - 3) {
                    if (!barriers[y * w + x]) { y++; continue }
                    val begin = y
                    while (y < r.bottom - 3 && barriers[y * w + x]) y++
                    if (y - begin >= minLength) out += Run(x, begin, y)
                }
            }
            return out
        }
        fun extension(r: Region, side: String, direction: Int): Extension {
            val horizontal = side == "top" || side == "bottom"
            val coord = when (side) {
                "top" -> r.top
                "bottom" -> r.bottom - 1
                "left" -> r.left
                else -> r.right - 1
            }
            val edge = when (side) {
                "top", "bottom" -> if (direction < 0) r.left else r.right - 1
                else -> if (direction < 0) r.top else r.bottom - 1
            }
            var p = edge + direction
            var misses = 0
            var hits = 0
            var lo = Int.MAX_VALUE
            var hi = Int.MIN_VALUE
            var scanned = 0
            val limit = if (horizontal) w else h
            while (p in 0 until limit && scanned < 240 && misses < 3) {
                if (has(horizontal, coord, p)) {
                    hits++
                    misses = 0
                    lo = min(lo, p)
                    hi = max(hi, p)
                } else misses++
                p += direction
                scanned++
            }
            return if (hits == 0) Extension(0, -1, 0) else Extension(lo, hi + 1, hits)
        }
        fun sideContact(r: Region, side: String): Int {
            val horizontal = side == "top" || side == "bottom"
            val coord = when (side) {
                "top" -> r.top
                "bottom" -> r.bottom - 1
                "left" -> r.left
                else -> r.right - 1
            }
            val from = if (horizontal) r.left else r.top
            val to = if (horizontal) r.right else r.bottom
            var count = 0
            for (p in from until to) if (has(horizontal, coord, p)) count++
            return count
        }
        fun extensionJson(r: Region, side: String, direction: Int, index: Int): String {
            val e = extension(r, side, direction)
            if (e.hits == 0) return "{\"span\":null,\"length_px\":0,\"to_regions\":[]}"
            val horizontal = side == "top" || side == "bottom"
            val coord = when (side) {
                "top" -> r.top
                "bottom" -> r.bottom - 1
                "left" -> r.left
                else -> r.right - 1
            }
            val targets = regions.mapIndexedNotNull { j, other ->
                if (j == index) null else {
                    val intersects = if (horizontal) {
                        coord >= other.top - tolerance && coord < other.bottom + tolerance &&
                            e.end > other.left && e.start < other.right
                    } else {
                        coord >= other.left - tolerance && coord < other.right + tolerance &&
                            e.end > other.top && e.start < other.bottom
                    }
                    if (intersects) q("region-" + (j + 1)) else null
                }
            }
            return "{\"span\":[" + e.start + "," + e.end + "],\"length_px\":" + e.hits +
                ",\"to_regions\":[" + targets.joinToString(",") + "]}"
        }
        fun edgeHits(y: Int, x0: Int, x1: Int): Int {
            var count = 0
            for (x in x0 until x1) if (has(true, y, x)) count++
            return count
        }
        fun alignmentJson(r: Region, index: Int): String {
            val matches = mutableListOf<String>()
            for ((j, other) in regions.withIndex()) {
                if (j == index) continue
                val x0 = max(r.left, other.left)
                val x1 = min(r.right, other.right)
                if (x1 <= x0) continue
                val overlap = x1 - x0
                val aArea = max(1L, r.width.toLong() * r.height)
                val bArea = max(1L, other.width.toLong() * other.height)
                val intersectionH = max(0, min(r.bottom, other.bottom) - max(r.top, other.top))
                val intersectionArea = overlap.toLong() * intersectionH
                for (aSide in listOf("top", "bottom")) {
                    val aCoord = if (aSide == "top") r.top else r.bottom - 1
                    for (bSide in listOf("top", "bottom")) {
                        val bCoord = if (bSide == "top") other.top else other.bottom - 1
                        val delta = kotlin.math.abs(aCoord - bCoord)
                        val hitsA = edgeHits(aCoord, x0, x1)
                        val hitsB = edgeHits(bCoord, x0, x1)
                        matches += "{\"neighbor_region_id\":" + q("region-" + (j + 1)) +
                            ",\"region_side\":" + q(aSide) + ",\"neighbor_side\":" + q(bSide) +
                            ",\"region_coord\":" + aCoord + ",\"neighbor_coord\":" + bCoord +
                            ",\"coord_delta_px\":" + delta + ",\"tolerance_px\":" + tolerance +
                            ",\"within_tolerance\":" + (delta <= tolerance) +
                            ",\"overlap_span\":[" + x0 + "," + x1 + "],\"x_overlap_px\":" + overlap +
                            ",\"barrier_hits_at_region_edge\":" + hitsA +
                            ",\"barrier_support_at_region_edge\":" + (hitsA.toDouble() / overlap) +
                            ",\"barrier_hits_at_neighbor_edge\":" + hitsB +
                            ",\"barrier_support_at_neighbor_edge\":" + (hitsB.toDouble() / overlap) +
                            ",\"bbox_intersection_area_px\":" + intersectionArea +
                            ",\"cover_of_candidate\":" + (intersectionArea.toDouble() / aArea) +
                            ",\"cover_of_neighbor\":" + (intersectionArea.toDouble() / bArea) +
                            ",\"bbox_iou\":" + (intersectionArea.toDouble() / (aArea + bArea - intersectionArea)) + "}"
                    }
                }
            }
            return "[" + matches.joinToString(",") + "]"
        }

        val rows = regions.mapIndexed { i, r ->
            val horizontal = horizontalRuns(r)
            val vertical = verticalRuns(r)
            val inner = (horizontal.map {
                "{\"orientation\":\"horizontal\",\"coord\":" + it.coord +
                    ",\"span\":[" + it.start + "," + it.end + "],\"source\":\"post_morphology_barrier_mask\"}"
            } + vertical.map {
                "{\"orientation\":\"vertical\",\"coord\":" + it.coord +
                    ",\"span\":[" + it.start + "," + it.end + "],\"source\":\"post_morphology_barrier_mask\"}"
            }).joinToString(",")
            val sides = listOf("top", "bottom", "left", "right").joinToString(",") { side ->
                val contact = sideContact(r, side)
                val negative = extension(r, side, -1)
                val positive = extension(r, side, 1)
                val continuation = if (contact + negative.hits + positive.hits == 0) 0.0
                    else (negative.hits + positive.hits).toDouble() /
                        (contact + negative.hits + positive.hits)
                val negativeName = if (side == "top" || side == "bottom") "left" else "top"
                val positiveName = if (side == "top" || side == "bottom") "right" else "bottom"
                "\"" + side + "\":{\"barrier_contact_length_px\":" + contact +
                    ",\"barrier_continuation_ratio\":" + continuation +
                    ",\"extensions\":{" + q(negativeName) + ":" + extensionJson(r, side, -1, i) +
                    "," + q(positiveName) + ":" + extensionJson(r, side, 1, i) + "}}"
            }
            val overlaps = regions.mapIndexedNotNull { j, other ->
                if (i == j) null else {
                    val iw = max(0, min(r.right, other.right) - max(r.left, other.left))
                    val ih = max(0, min(r.bottom, other.bottom) - max(r.top, other.top))
                    if (iw <= 0 || ih <= 0) null else {
                        val intersection = iw.toLong() * ih
                        val ownArea = max(1L, r.width.toLong() * r.height)
                        val otherArea = max(1L, other.width.toLong() * other.height)
                        "{\"region_id\":" + q("region-" + (j + 1)) +
                            ",\"intersection_area_px\":" + intersection +
                            ",\"cover_of_candidate\":" + (intersection.toDouble() / ownArea) +
                            ",\"cover_of_accepted\":" + (intersection.toDouble() / otherArea) +
                            ",\"iou\":" + (intersection.toDouble() /
                                (ownArea + otherArea - intersection)) + "}"
                    }
                }
            }
            "{\"region_id\":" + q("region-" + (i + 1)) +
                ",\"pre_merge_bbox\":[" + r.left + "," + r.top + "," + r.right + "," + r.bottom + "]" +
                ",\"source_region_ids\":[" + q("region-" + (i + 1)) + "],\"merged_from\":[]" +
                ",\"diagnostic_only_single\":true,\"classification\":\"uncertain\"" +
                ",\"barrier_alignment\":" + alignmentJson(r, i) +
                ",\"sides\":{" + sides + "},\"inner_barrier_hits\":[" + inner + "]" +
                ",\"cut_inside_cc\":null,\"clipped_by_neighbor\":null" +
                ",\"bbox_overlaps_neighbor\":" + overlaps.isNotEmpty() +
                ",\"overlaps\":[" + overlaps.joinToString(",") + "]}"
        }
        return "{\"diagnostic_only\":true,\"source\":\"topology_contact\"" +
            ",\"coordinate_space\":{\"width\":" + w + ",\"height\":" + h + ",\"units\":\"px\"}" +
            ",\"barrier_mask\":\"after 2x2 opening, 2x2 closing and bridgeShortGaps(maxGap=10)\"" +
            ",\"side_support_tolerance_px\":" + tolerance +
            ",\"alignment_tolerance_basis\":\"two 2x2 morphology passes; bridgeShortGaps extends runs along the line, not normal to it\"" +
            ",\"continuation_definition\":\"extension barrier hits / (side contact hits + extension barrier hits); max 240 px, stop after 3 misses\"" +
            ",\"inner_barrier_run_min_length\":\"max(12 px, 15% of bbox dimension); no record-count cap\"" +
            ",\"regions\":[" + rows.joinToString(",") + "]}"
    }

    /**
     * Encode the post-morphology barrier mask as an 8-bit grayscale PNG.
     * Black pixels are barriers; white pixels are non-barrier space.
     * Called only by the passive diagnostic trace path.
     */
    private fun encodeBarrierMaskPng(mask: BooleanArray, w: Int, h: Int): ByteArray {
        val compressed = java.io.ByteArrayOutputStream()
        java.util.zip.DeflaterOutputStream(compressed).use { deflater ->
            for (y in 0 until h) {
                deflater.write(0)
                for (x in 0 until w) deflater.write(if (mask[y * w + x]) 0 else 255)
            }
        }
        val output = java.io.ByteArrayOutputStream()
        output.write(byteArrayOf(137.toByte(), 80, 78, 71, 13, 10, 26, 10))
        fun be32(value: Int) = byteArrayOf(
            (value ushr 24).toByte(), (value ushr 16).toByte(),
            (value ushr 8).toByte(), value.toByte()
        )
        fun chunk(type: String, data: ByteArray) {
            val typeBytes = type.toByteArray(Charsets.US_ASCII)
            output.write(be32(data.size))
            output.write(typeBytes)
            output.write(data)
            val crc = java.util.zip.CRC32()
            crc.update(typeBytes)
            crc.update(data)
            output.write(be32(crc.value.toInt()))
        }
        val header = ByteArray(13)
        be32(w).copyInto(header, 0)
        be32(h).copyInto(header, 4)
        header[8] = 8
        header[9] = 0
        chunk("IHDR", header)
        chunk("IDAT", compressed.toByteArray())
        chunk("IEND", ByteArray(0))
        return output.toByteArray()
    }

    private fun regionJson(region: Region): String = "{\"left\":" + region.left + ",\"top\":" + region.top + ",\"right\":" + region.right + ",\"bottom\":" + region.bottom + "}"

    private fun regionsJson(regions: List<Region>): String = "[" + regions.joinToString(",") { regionJson(it) } + "]"

    private fun bridgeShortGaps(src: BooleanArray, w: Int, h: Int, maxGap: Int): BooleanArray {
        val out = src.copyOf()
        val dirs = arrayOf(1 to 0, 0 to 1, 1 to 1, 1 to -1)
        // Start from existing barrier pixels instead of scanning every white pixel
        // and searching forward. This keeps the gap repair bounded on large pages.
        for ((dx, dy) in dirs) {
            for (y in 0 until h) for (x in 0 until w) {
                if (!src[y * w + x]) continue
                for (distance in 2..(maxGap + 1)) {
                    val xx = x + dx * distance
                    val yy = y + dy * distance
                    if (xx !in 0 until w || yy !in 0 until h) break
                    if (src[yy * w + xx]) {
                        for (step in 1 until distance) {
                            out[(y + dy * step) * w + x + dx * step] = true
                        }
                        break
                    }
                }
            }
        }
        return out
    }

    /**
     * Count bbox sides with coherent dark barrier support. A panel touching one
     * page edge is accepted only when at least two of its other sides are strong.
     */
    private fun countSupportedEdges(r: Region, barriers: BooleanArray, w: Int, h: Int): Int {
        fun support(horizontal: Boolean, fixed: Int, from: Int, to: Int): Float {
            var hit = 0
            var total = 0
            val step = max(1, (to - from) / 180)
            var p = from
            while (p < to) {
                var found = false
                for (offset in -2..2) {
                    val x = if (horizontal) p else fixed + offset
                    val y = if (horizontal) fixed + offset else p
                    if (x in 0 until w && y in 0 until h && barriers[y * w + x]) {
                        found = true
                        break
                    }
                }
                if (found) hit++
                total++
                p += step
            }
            return if (total == 0) 0f else hit.toFloat() / total
        }
        var supported = 0
        if (r.left > 0 && support(false, r.left, r.top, r.bottom) >= 0.22f) supported++
        if (r.top > 0 && support(true, r.top, r.left, r.right) >= 0.22f) supported++
        if (r.right < w && support(false, r.right - 1, r.top, r.bottom) >= 0.22f) supported++
        if (r.bottom < h && support(true, r.bottom - 1, r.left, r.right) >= 0.22f) supported++
        return supported
    }

    private fun enqueue(p: Int, mask: BooleanArray, visited: BooleanArray, queue: IntArray, tail: Int): Int {
        if (mask[p] && !visited[p]) {
            visited[p] = true
            queue[tail] = p
            return tail + 1
        }
        return tail
    }

    // 2x2 morphology preserves narrow manga frame strokes better than 3x3.
    private fun erode(src: BooleanArray, w: Int, h: Int): BooleanArray {
        val out = BooleanArray(src.size)
        for (y in 0 until h - 1) for (x in 0 until w - 1) {
            out[y * w + x] = src[y * w + x] &&
                src[y * w + x + 1] &&
                src[(y + 1) * w + x] &&
                src[(y + 1) * w + x + 1]
        }
        return out
    }

    private fun dilate(src: BooleanArray, w: Int, h: Int): BooleanArray {
        val out = BooleanArray(src.size)
        for (y in 0 until h) for (x in 0 until w) {
            var any = false
            loop@ for (dy in 0..1) for (dx in 0..1) {
                val xx = x + dx; val yy = y + dy
                if (xx < w && yy < h && src[yy * w + xx]) {
                    any = true
                    break@loop
                }
            }
            out[y * w + x] = any
        }
        return out
    }

    private fun mergeFragments(input: List<Region>, width: Int, height: Int, barriers: BooleanArray, traceSink: TraceSink? = null): List<Region> {
        val regions = input.toMutableList()
        // Trace-only lineage mirrors the region list and never affects decisions.
        val lineage = if (traceSink != null) input.indices.map { setOf("source-" + (it + 1)) }.toMutableList() else null
        val regionIds = if (traceSink != null) input.indices.map { "source-" + (it + 1) }.toMutableList() else null
        var eventIndex = 0
        var mergeIndex = 0
        fun sideSupport(region: Region, horizontal: Boolean, coordinate: Int): Double {
            val from = if (horizontal) region.left else region.top
            val to = if (horizontal) region.right else region.bottom
            var hits = 0
            for (p in from until to) {
                var supported = false
                for (offset in -2..2) {
                    val x = if (horizontal) p else coordinate + offset
                    val y = if (horizontal) coordinate + offset else p
                    if (x in 0 until width && y in 0 until height && barriers[y * width + x]) { supported = true; break }
                }
                if (supported) hits++
            }
            return hits.toDouble() / max(1, to - from)
        }
        var changed = true
        var passes = 0
        while (changed && passes++ < 4) {
            changed = false
            outer@ for (i in regions.indices) for (j in i + 1 until regions.size) {
                val a = regions[i]; val b = regions[j]
                val gapX = max(0, max(a.left, b.left) - min(a.right, b.right))
                val gapY = max(0, max(a.top, b.top) - min(a.bottom, b.bottom))
                val overlapX = max(0, min(a.right, b.right) - max(a.left, b.left))
                val overlapY = max(0, min(a.bottom, b.bottom) - max(a.top, b.top))
                val overlapXOfNarrower = overlapX.toFloat() / max(1, min(a.width, b.width))
                val overlapYOfShorter = overlapY.toFloat() / max(1, min(a.height, b.height))
                val sameRow = overlapYOfShorter >= 0.48f
                val sameColumn = overlapXOfNarrower >= 0.48f
                val near = gapX <= max(5, width / 100) && gapY <= max(5, height / 100)
                val accepted = near && (sameRow || sameColumn)
                val union = if (accepted) Region(min(a.left, b.left), min(a.top, b.top), max(a.right, b.right), max(a.bottom, b.bottom)) else null
                if (traceSink != null) {
                    eventIndex++
                    val sourceIds = (lineage!![i] + lineage!![j]).sorted()
                    val parentsJson = sourceIds.joinToString(",") { "\"" + it + "\"" }
                    val resultId = if (accepted) "merge-" + (mergeIndex + 1) else null
                    val resultIdJson = if (resultId == null) "null" else "\"" + resultId + "\""
                    val unionJson = if (union == null) "null" else regionJson(union)
                    val supportJson = if (union == null) "null" else
                        "{\"top\":" + sideSupport(union, true, union.top) +
                        ",\"bottom\":" + sideSupport(union, true, union.bottom - 1) +
                        ",\"left\":" + sideSupport(union, false, union.left) +
                        ",\"right\":" + sideSupport(union, false, union.right - 1) + "}"
                    val payload = "{\"event_index\":" + eventIndex +
                        ",\"pass\":" + passes +
                        ",\"candidate_a_id\":\"" + regionIds!![i] + "\"" +
                        ",\"candidate_b_id\":\"" + regionIds!![j] + "\"" +
                        ",\"source_region_ids\":[" + parentsJson + "]" +
                        ",\"bbox_a\":" + regionJson(a) + ",\"bbox_b\":" + regionJson(b) +
                        ",\"gap_x_px\":" + gapX + ",\"gap_y_px\":" + gapY +
                        ",\"overlap_x_px\":" + overlapX + ",\"overlap_y_px\":" + overlapY +
                        ",\"overlap_x_of_narrower\":" + overlapXOfNarrower +
                        ",\"overlap_y_of_shorter\":" + overlapYOfShorter +
                        ",\"same_row\":" + sameRow + ",\"same_column\":" + sameColumn +
                        ",\"near\":" + near + ",\"accepted\":" + accepted +
                        ",\"result_region_id\":" + resultIdJson +
                        ",\"merged_bbox\":" + unionJson +
                        ",\"merged_bbox_barrier_support\":" + supportJson + "}"
                    traceSink.record("fragment_merge_candidate", payload)
                }
                if (accepted && union != null) {
                    regions[i] = union
                    if (traceSink != null) {
                        mergeIndex++
                        lineage!![i] = lineage!![i] + lineage!![j]
                        regionIds!![i] = "merge-" + mergeIndex
                        lineage!!.removeAt(j)
                        regionIds!!.removeAt(j)
                    }
                    regions.removeAt(j)
                    changed = true
                    break@outer
                }
            }
        }
        if (traceSink != null) {
            val finalRegions = regions.indices.joinToString(",") { index ->
                val ids = lineage!![index].sorted().joinToString(",") { "\"" + it + "\"" }
                "{\"region_id\":\"" + regionIds!![index] + "\",\"source_region_ids\":[" + ids +
                    "],\"bbox\":" + regionJson(regions[index]) + "}"
            }
            traceSink.record("fragment_merge_lineage_final", "{\"regions\":[" + finalRegions + "]}")
        }
        return regions
    }

    private fun contains(a: Region, b: Region): Boolean =
        b.left >= a.left && b.top >= a.top && b.right <= a.right && b.bottom <= a.bottom

    private fun readingOrder(regions: List<Region>, rtl: Boolean): List<Region> {
        val rows = mutableListOf<MutableList<Region>>()
        for (r in regions.sortedBy { it.top }) {
            val row = rows.lastOrNull()
            val center = (r.top + r.bottom) / 2
            val rowCenter = row?.map { (it.top + it.bottom) / 2 }?.average()
            if (row == null || rowCenter == null || kotlin.math.abs(center - rowCenter) > max(28.0, r.height * 0.30))
                rows += mutableListOf(r)
            else row += r
        }
        return rows.flatMap { row -> if (rtl) row.sortedByDescending { it.left } else row.sortedBy { it.left } }
    }
}
