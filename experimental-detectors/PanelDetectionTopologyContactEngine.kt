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

    internal fun interface TraceSink { fun record(stage: String, payloadJson: String) }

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
                componentTrace += "{\\"region\\":" + regionJson(region) +
                    ",\\"pixels\\":" + tail + ",\\"edge_mask\\":" + edgeMask +
                    ",\\"page_edges\\":" + pageEdges + ",\\"barrier_contacts\\":" + barrierContacts +
                    ",\\"page_boundary_contacts\\":" + pageBoundaryContacts +
                    ",\\"barrier_coverage\\":" + barrierCoverage +
                    ",\\"supported_inner_edges\\":" + supportedEdges +
                    ",\\"credible_boundary\\":" + credibleBoundary +
                    ",\\"accepted\\":" + acceptedComponent +
                    ",\\"rejection\\":\\""+ rejection + "\\"}"
            }
            if (acceptedComponent) {
                components += Component(region, tail, edgeMask, supportedEdges, barrierCoverage)
            }
        }

        traceSink?.record("connected_components", "{\"total\":" + connectedComponentCount + ",\"credible\":" + components.size + ",\"regions\":" + regionsJson(components.map { it.region }) + "}")
        if (components.isEmpty()) {
            traceSink?.record("early_fallback", "{\"reason\":\"no_credible_components\"}")
            return listOf(Region(0, 0, width, height))
        }

        // Components inside one panel may be separated by remaining ink. Merge
        // only when their boxes are close and overlap strongly in one dimension;
        // never bridge a page-scale gutter.
        val componentRegions = components.map { it.region }
        val merged = mergeFragments(componentRegions, width, height)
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
        val layout = validateRows(rowInput, height)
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
    private fun validateRows(input: List<Region>, pageHeight: Int): Pair<List<Region>, Int> {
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
            "{\\"index\\":" + index + ",\\"region_count\\":" + row.size +
                ",\\"height_ratio\\":" + ratio + ",\\"vertical_overlap\\":" + overlap +
                ",\\"accepted\\":" + acceptedRow + ",\\"rejection\\":\\""+ reason +
                "\\",\\"regions\\":" + regionsJson(row) + "}"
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

    private fun mergeFragments(input: List<Region>, width: Int, height: Int): List<Region> {
        val regions = input.toMutableList()
        var changed = true
        var passes = 0
        while (changed && passes++ < 4) {
            changed = false
            outer@ for (i in regions.indices) for (j in i + 1 until regions.size) {
                val a = regions[i]
                val b = regions[j]
                val gapX = max(0, max(a.left, b.left) - min(a.right, b.right))
                val gapY = max(0, max(a.top, b.top) - min(a.bottom, b.bottom))
                val overlapX = max(0, min(a.right, b.right) - max(a.left, b.left))
                val overlapY = max(0, min(a.bottom, b.bottom) - max(a.top, b.top))
                val sameRow = overlapY.toFloat() / max(1, min(a.height, b.height)) >= 0.48f
                val sameColumn = overlapX.toFloat() / max(1, min(a.width, b.width)) >= 0.48f
                val near = gapX <= max(5, width / 100) && gapY <= max(5, height / 100)
                if (near && (sameRow || sameColumn)) {
                    regions[i] = Region(min(a.left, b.left), min(a.top, b.top),
                        max(a.right, b.right), max(a.bottom, b.bottom))
                    regions.removeAt(j)
                    changed = true
                    break@outer
                }
            }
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
