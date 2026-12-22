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
internal object PanelDetectionHybridTopologyEngine {
    data class Region(val left: Int, val top: Int, val right: Int, val bottom: Int) {
        val width get() = right - left
        val height get() = bottom - top
        val area get() = width.toLong() * height
    }

    private data class Component(
        val region: Region,
        val pixels: Int,
        val edgeMask: Int,
        val supportedInnerEdges: Int
    )

    fun detect(width: Int, height: Int, argb: IntArray, rtl: Boolean): List<Region> {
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
        val barriers = bridgeShortGaps(closed, width, height, 3)
        val light = BooleanArray(size) { !barriers[it] }
        val visited = BooleanArray(size)
        val queue = IntArray(size)
        val components = mutableListOf<Component>()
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
                // 4-connectivity prevents diagonal leaks through frame corners.
                if (x > 0) enqueue(p - 1, light, visited, queue, tail).also { tail = it }
                if (x + 1 < width) enqueue(p + 1, light, visited, queue, tail).also { tail = it }
                if (y > 0) enqueue(p - width, light, visited, queue, tail).also { tail = it }
                if (y + 1 < height) enqueue(p + width, light, visited, queue, tail).also { tail = it }
            }
            val region = Region(minX, minY, maxX + 1, maxY + 1)
            val bboxArea = region.area
            // Exclude the exterior page/background and tiny white holes.
            val supportedEdges = countSupportedEdges(region, barriers, width, height)
            val singlePageEdge = Integer.bitCount(edgeMask) == 1
            val validEdgePanel = singlePageEdge && supportedEdges >= 2 &&
                bboxArea < pageArea * 0.88
            if (tail >= max(180, (pageArea * 0.006).toInt()) &&
                region.width >= width * 0.10f && region.height >= height * 0.07f &&
                bboxArea < pageArea * 0.94 && (edgeMask == 0 || validEdgePanel)) {
                components += Component(region, tail, edgeMask, supportedEdges)
            }
        }

        if (components.isEmpty()) return listOf(Region(0, 0, width, height))

        // Components inside one panel may be separated by remaining ink. Merge
        // only when their boxes are close and overlap strongly in one dimension;
        // never bridge a page-scale gutter.
        val merged = mergeFragments(components.map { it.region }, width, height)
        val candidates = merged.filter {
            it.width >= width * 0.10f && it.height >= height * 0.07f &&
                it.area >= pageArea * 0.006 && it.area < pageArea * 0.90
        }
        val nonNested = candidates.filterNot { a ->
            candidates.any { b -> a != b && contains(b, a) &&
                b.area >= a.area * 1.35 }
        }
        val distinct = nonNested.distinctBy {
            listOf(it.left / 8, it.top / 8, it.right / 8, it.bottom / 8)
        }
        if (distinct.size <= 1 || distinct.size > 24) return listOf(Region(0, 0, width, height))
        return readingOrder(distinct, rtl)
    }

    /**
     * Fill short gaps only when dark barrier pixels continue collinearly on both
     * sides. This repairs broken frame strokes without treating isolated artwork
     * lines as panel separators.
     */
    private fun bridgeShortGaps(src: BooleanArray, w: Int, h: Int, maxGap: Int): BooleanArray {
        val out = src.copyOf()
        val dirs = arrayOf(1 to 0, 0 to 1, 1 to 1, 1 to -1)
        for ((dx, dy) in dirs) {
            for (y in 0 until h) for (x in 0 until w) {
                if (src[y * w + x]) continue
                var gap = 0
                var xx = x
                var yy = y
                while (gap <= maxGap && xx in 0 until w && yy in 0 until h && !src[yy * w + xx]) {
                    gap++
                    xx += dx
                    yy += dy
                }
                if (gap == 0 || gap > maxGap || xx !in 0 until w || yy !in 0 until h ||
                    !src[yy * w + xx]) continue
                val bx = x - dx
                val by = y - dy
                if (bx in 0 until w && by in 0 until h && src[by * w + bx]) {
                    var fx = x
                    var fy = y
                    repeat(gap) {
                        out[fy * w + fx] = true
                        fx += dx
                        fy += dy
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
