package com.xteink.tools

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Conservative hybrid comic-panel segmentation core.
 *
 * It combines recursive XY-cut projections, background connected components,
 * dark-margin evidence and soft-split evidence. It deliberately prefers a
 * missed split over a speculative split through artwork.
 *
 * Coordinates refer to the supplied analysis bitmap, not the original page.
 */
internal object PanelDetectionEngine {
    data class Region(val left: Int, val top: Int, val right: Int, val bottom: Int) {
        val width: Int get() = right - left
        val height: Int get() = bottom - top
        val area: Long get() = width.toLong() * height
    }

    private data class Candidate(
        val start: Int,
        val end: Int,
        val score: Float,
        val source: Int
    )

    private data class Split(val horizontal: Boolean, val start: Int, val end: Int, val confidence: Float)

    private const val XY = 1
    private const val CC = 2
    private const val DARK = 4
    private const val SOFT = 8
    private const val STRIP = 16

    fun detect(width: Int, height: Int, argb: IntArray, rtl: Boolean): List<Region> {
        require(width > 0 && height > 0 && argb.size >= width * height)
        if (width < 80 || height < 80) return listOf(Region(0, 0, width, height))

        val gray = IntArray(width * height) { i ->
            val c = argb[i]
            (((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 + (c and 255) * 114) / 1000)
        }
        val background = estimateBackground(gray, width, height)
        val minW = max(14, width / 35)
        val minH = max(14, height / 35)
        val output = mutableListOf<Region>()

        fun recurse(region: Region, depth: Int) {
            if (depth >= 9 || output.size >= 39 ||
                region.width < minW * 2 || region.height < minH * 2) {
                output.add(region)
                return
            }

            val h = bestSplit(gray, width, height, region, true, background)
            val v = bestSplit(gray, width, height, region, false, background)
            // Prefer a horizontal row boundary when evidence is comparable.
            // This preserves top-to-bottom reading order for ordinary page grids;
            // a clearly stronger vertical boundary still wins for asymmetric layouts.
            val chosen = when {
                h == null -> v
                v == null -> h
                h.confidence + 0.08f >= v.confidence -> h
                else -> v
            }
            if (chosen == null || chosen.confidence < 0.70f) {
                output.add(region)
                return
            }

            val cut = (chosen.start + chosen.end) / 2
            val first: Region
            val second: Region
            if (chosen.horizontal) {
                first = Region(region.left, region.top, region.right, cut)
                second = Region(region.left, cut, region.right, region.bottom)
                if (!validChildren(gray, width, first, second, background)) {
                    output.add(region)
                    return
                }
                recurse(first, depth + 1)
                recurse(second, depth + 1)
            } else {
                first = Region(region.left, region.top, cut, region.bottom)
                second = Region(cut, region.top, region.right, region.bottom)
                if (!validChildren(gray, width, first, second, background)) {
                    output.add(region)
                    return
                }
                if (rtl) {
                    recurse(second, depth + 1)
                    recurse(first, depth + 1)
                } else {
                    recurse(first, depth + 1)
                    recurse(second, depth + 1)
                }
            }
        }

        recurse(Region(0, 0, width, height), 0)

        val cleaned = output.filter { r ->
            r.width >= minW && r.height >= minH &&
                r.area >= width.toLong() * height / 600L &&
                !isBorderOnly(gray, width, r)
        }
        if (cleaned.size <= 1 || cleaned.size > 40) return listOf(Region(0, 0, width, height))
        return cleaned
    }

    private fun estimateBackground(gray: IntArray, w: Int, h: Int): Int {
        val values = ArrayList<Int>()
        val stepX = max(1, w / 80)
        val stepY = max(1, h / 80)
        for (x in 0 until w step stepX) {
            values.add(gray[x])
            values.add(gray[(h - 1) * w + x])
        }
        for (y in 0 until h step stepY) {
            values.add(gray[y * w])
            values.add(gray[y * w + w - 1])
        }
        values.sort()
        return values[values.size / 2]
    }

    private fun bestSplit(
        gray: IntArray, w: Int, h: Int, region: Region,
        horizontal: Boolean, background: Int
    ): Split? {
        val axisStart = if (horizontal) region.top else region.left
        val axisEnd = if (horizontal) region.bottom else region.right
        val crossStart = if (horizontal) region.left else region.top
        val crossEnd = if (horizontal) region.right else region.bottom
        val axisSize = axisEnd - axisStart
        val crossSize = crossEnd - crossStart
        if (axisSize < 48 || crossSize < 48) return null

        val minChild = max(14, axisSize / 24)
        val minGap = max(3, min(8, axisSize / 180))
        val profile = FloatArray(axisSize)
        val darkProfile = FloatArray(axisSize)
        val step = if (crossSize > 700) 2 else 1

        for (a in 0 until axisSize) {
            var bgCount = 0
            var darkCount = 0
            var count = 0
            var c = crossStart
            while (c < crossEnd) {
                val value = gray[if (horizontal) (axisStart + a) * w + c else c * w + axisStart + a]
                if (abs(value - background) <= 22) bgCount++
                if (value <= 28) darkCount++
                count++
                c += step
            }
            profile[a] = bgCount.toFloat() / count
            darkProfile[a] = darkCount.toFloat() / count
        }

        val proposals = mutableListOf<Candidate>()
        val strongProposals = mutableListOf<Candidate>()
        strongProposals += runs(profile, 0.94f, minGap, XY).map {
            it.copy(start = it.start + axisStart, end = it.end + axisStart)
        }
        // Dark-margin evidence is only trusted as a narrow line, not as a broad dark scene.
        if (background >= 150 || background <= 28) strongProposals += runs(darkProfile, 0.94f, minGap, DARK).map {
            it.copy(start = it.start + axisStart, end = it.end + axisStart)
        }
        proposals += strongProposals
        // Soft splits are weaker and are accepted only when another detector corroborates them.
        proposals += runs(profile, 0.82f, max(minGap, axisSize / 120), SOFT).map {
            it.copy(start = it.start + axisStart, end = it.end + axisStart)
        }

        // Connected-component analysis is the expensive fallback. Run it only when
        // projection/dark-margin evidence is insufficient, not on every obvious gutter.
        if (strongProposals.isEmpty()) {
            proposals += connectedCorridors(gray, w, region, horizontal, background)
        }

        // StripPlan pass adds a small confidence bonus on long, narrow source regions.
        if (max(region.width, region.height).toFloat() / max(1, min(region.width, region.height)) > 2.2f) {
            proposals.replaceAll { c ->
                if ((horizontal && region.height > region.width) ||
                    (!horizontal && region.width > region.height))
                    c.copy(score = c.score + 0.035f, source = c.source or STRIP)
                else c
            }
        }

        if (proposals.isEmpty()) return null
        val clusters = mutableListOf<MutableList<Candidate>>()
        for (candidate in proposals.sortedBy { it.start }) {
            val existing = clusters.lastOrNull()
            if (existing != null && abs(existing.map { (it.start + it.end) / 2 }.average() -
                        (candidate.start + candidate.end) / 2.0) <= max(3.0, axisSize * 0.025)) {
                existing.add(candidate)
            } else clusters.add(mutableListOf(candidate))
        }

        var best: Split? = null
        for (cluster in clusters) {
            val support = cluster.maxOf { it.score }
            val sources = cluster.fold(0) { acc, c -> acc or c.source }
            // SOFT reuses the XY projection profile and STRIP is only an aspect-ratio
            // modifier; neither is an independent detector vote.
            if ((sources and SOFT) != 0 && (sources and (XY or CC or DARK)) == 0) continue
            val start = cluster.minOf { it.start }
            val end = cluster.maxOf { it.end }
            val candidateCenter = (start + end) / 2
            val localCenter = candidateCenter - axisStart
            if (localCenter < minChild || axisSize - localCenter < minChild) continue
            // On dark-background pages DARK and XY inspect the same pixels. Count
            // them as one evidence family rather than two independent votes.
            val projectionVote = (sources and XY) != 0
            val componentVote = (sources and CC) != 0
            val darkVote = (sources and DARK) != 0 && !(background <= 28 && projectionVote)
            val agreement = listOf(projectionVote, componentVote, darkVote).count { it }
            val confidence = (support + (agreement - 1).coerceAtLeast(0) * 0.09f)
                .coerceAtMost(0.99f)
            if (confidence < 0.70f) continue
            // A blank line between text rows is not a panel gutter. Reject cuts
            // that separate repeated, glyph-like rows on opposite sides.
            if (cutsThroughText(gray, w, region, horizontal, candidateCenter, background)) continue
            val candidate = Split(horizontal, start, end, confidence)
            if (best == null || candidate.confidence > best!!.confidence) best = candidate
        }
        return best
    }

    /**
     * Conservative text guard. Comic lettering produces repeated rows of short,
     * high-contrast strokes. If such rows occur on both sides of a proposed
     * horizontal cut near the lettering, or continue across a proposed vertical cut, the cut is
     * more likely to pass through lettering/dialogue than through a panel gutter.
     *
     * This intentionally prefers keeping a large panel intact over splitting a phrase.
     */
    private fun cutsThroughText(
        gray: IntArray, w: Int, region: Region, horizontal: Boolean,
        cut: Int, background: Int
    ): Boolean {
        val contrast = 34
        if (horizontal) {
            val radius = max(28, region.height / 12)
            val from = max(region.top, cut - radius)
            val to = min(region.bottom, cut + radius)
            val rowFlags = BooleanArray(to - from)
            for (y in from until to) {
                // Use the row's own dominant tone as its local background.
                // This is important for lettering inside a white speech balloon:
                // the page-wide background may be dark artwork around the balloon.
                val histogram = IntArray(256)
                for (x in region.left until region.right) histogram[gray[y * w + x]]++
                val midpoint = (region.width + 1) / 2
                var accumulated = 0
                var rowBackground = 0
                for (tone in histogram.indices) {
                    accumulated += histogram[tone]
                    if (accumulated >= midpoint) {
                        rowBackground = tone
                        break
                    }
                }

                var shortRuns = 0
                var ink = 0
                var inRun = false
                var runLength = 0
                for (x in region.left until region.right) {
                    val foreground = abs(gray[y * w + x] - rowBackground) >= contrast
                    if (foreground) {
                        ink++
                        if (!inRun) { inRun = true; runLength = 0 }
                        runLength++
                    } else if (inRun) {
                        if (runLength in 1..max(24, region.width / 32)) shortRuns++
                        inRun = false
                    }
                }
                if (inRun && runLength in 1..max(24, region.width / 32)) shortRuns++
                val inkRatio = ink.toFloat() / max(1, region.width)
                rowFlags[y - from] = shortRuns >= 3 && inkRatio in 0.002f..0.30f
            }
            fun hasLine(sideFrom: Int, sideTo: Int): Boolean {
                var groups = 0
                var active = false
                for (y in sideFrom until sideTo) {
                    val flag = rowFlags[y - from]
                    if (flag && !active) groups++
                    active = flag
                }
                return groups >= 1
            }
            return hasLine(from, cut) && hasLine(cut, to)
        }

        // For a vertical cut, look for multiple horizontal lettering rows with
        // small ink runs on both sides of the proposed cut.
        val radius = max(24, region.width / 10)
        val left = max(region.left, cut - radius)
        val right = min(region.right, cut + radius)
        var matchingRows = 0
        for (y in region.top until region.bottom step 2) {
            var leftRuns = 0
            var rightRuns = 0
            fun countRuns(x0: Int, x1: Int): Int {
                var runs = 0
                var inRun = false
                var length = 0
                for (x in x0 until x1) {
                    val foreground = abs(gray[y * w + x] - background) >= contrast
                    if (foreground) {
                        if (!inRun) { inRun = true; length = 0 }
                        length++
                    } else if (inRun) {
                        if (length in 1..max(10, region.width / 60)) runs++
                        inRun = false
                    }
                }
                if (inRun && length in 1..max(10, region.width / 60)) runs++
                return runs
            }
            leftRuns = countRuns(left, cut)
            rightRuns = countRuns(cut, right)
            if (leftRuns >= 2 && rightRuns >= 2 && leftRuns + rightRuns >= 4) matchingRows++
            if (matchingRows >= 3) return true
        }
        return false
    }

    private fun runs(profile: FloatArray, threshold: Float, minGap: Int, source: Int): List<Candidate> {
        val result = mutableListOf<Candidate>()
        var i = 0
        while (i < profile.size) {
            if (profile[i] < threshold) { i++; continue }
            val start = i
            while (i < profile.size && profile[i] >= threshold) i++
            val end = i
            if (end - start >= minGap) {
                val coverage = (start until end).map { profile[it] }.average().toFloat()
                val widthFactor = sqrt((end - start).toFloat() / max(1, profile.size) * 30f).coerceAtMost(1f)
                val score = (coverage * 0.78f + widthFactor * 0.22f).coerceAtMost(0.98f)
                result.add(Candidate(start, end, score, source))
            }
        }
        return result
    }

    private fun connectedCorridors(
        gray: IntArray, w: Int, region: Region, horizontal: Boolean, background: Int
    ): List<Candidate> {
        val axisStart = if (horizontal) region.top else region.left
        val axisEnd = if (horizontal) region.bottom else region.right
        val crossStart = if (horizontal) region.left else region.top
        val crossEnd = if (horizontal) region.right else region.bottom
        val axisSize = axisEnd - axisStart
        val crossSize = crossEnd - crossStart
        val scale = 2
        val aw = (axisSize + scale - 1) / scale
        val cw = (crossSize + scale - 1) / scale
        if (aw * cw > 180_000) return emptyList()
        val mask = BooleanArray(aw * cw)
        for (a in 0 until aw) for (c in 0 until cw) {
            val aa = min(axisEnd - 1, axisStart + a * scale)
            val cc = min(crossEnd - 1, crossStart + c * scale)
            val value = gray[if (horizontal) aa * w + cc else cc * w + aa]
            mask[a * cw + c] = abs(value - background) <= 22
        }
        val visited = BooleanArray(mask.size)
        val queue = IntArray(mask.size)
        val result = mutableListOf<Candidate>()
        for (seed in mask.indices) {
            if (!mask[seed] || visited[seed]) continue
            var head = 0
            var tail = 0
            queue[tail++] = seed
            visited[seed] = true
            var minA = aw; var maxA = -1; var minC = cw; var maxC = -1; var area = 0
            while (head < tail) {
                val p = queue[head++]
                val a = p / cw
                val c = p % cw
                minA = min(minA, a); maxA = max(maxA, a)
                minC = min(minC, c); maxC = max(maxC, c)
                area++
                val up = p - cw
                val down = p + cw
                val left = p - 1
                val right = p + 1
                if (up >= 0 && mask[up] && !visited[up]) { visited[up] = true; queue[tail++] = up }
                if (down < mask.size && mask[down] && !visited[down]) { visited[down] = true; queue[tail++] = down }
                if (c > 0 && mask[left] && !visited[left]) { visited[left] = true; queue[tail++] = left }
                if (c + 1 < cw && mask[right] && !visited[right]) { visited[right] = true; queue[tail++] = right }
            }
            val spanA = maxA - minA + 1
            val spanC = maxC - minC + 1
            val corridor = spanC >= cw * 0.62f && spanA <= aw * 0.12f
            if (corridor && area >= max(4, (spanA * spanC * 0.20f).toInt())) {
                val start = axisStart + minA * scale
                val end = min(axisEnd, axisStart + (maxA + 1) * scale)
                result.add(Candidate(start, end, 0.79f, CC))
            }
        }
        return result
    }

    private fun validChildren(gray: IntArray, w: Int, a: Region, b: Region, background: Int): Boolean {
        fun content(region: Region): Float {
            val sx = max(1, region.width / 48)
            val sy = max(1, region.height / 48)
            var nonBg = 0
            var total = 0
            var y = region.top + region.height / 12
            while (y < region.bottom - region.height / 12) {
                var x = region.left + region.width / 12
                while (x < region.right - region.width / 12) {
                    if (abs(gray[y * w + x] - background) > 24) nonBg++
                    total++
                    x += sx
                }
                y += sy
            }
            return if (total == 0) 0f else nonBg.toFloat() / total
        }
        return a.width >= 12 && a.height >= 12 && b.width >= 12 && b.height >= 12 &&
            content(a) >= 0.025f && content(b) >= 0.025f
    }

    private fun isBorderOnly(gray: IntArray, w: Int, region: Region): Boolean {
        val samples = 64
        var dark = 0
        var sum = 0.0
        var sum2 = 0.0
        var count = 0
        for (iy in 0 until samples) {
            val y = region.top + (iy.toFloat() / samples * region.height).toInt().coerceAtMost(region.height - 1)
            for (ix in 0 until samples) {
                val x = region.left + (ix.toFloat() / samples * region.width).toInt().coerceAtMost(region.width - 1)
                val value = gray[y * w + x]
                if (value <= 24) dark++
                sum += value
                sum2 += value.toDouble() * value
                count++
            }
        }
        val mean = sum / count
        val variance = sum2 / count - mean * mean
        val darkRatio = dark.toFloat() / count
        val aspect = region.width.toFloat() / max(1, region.height)
        val narrow = aspect < 0.10f || aspect > 10.0f
        val tiny = region.area < w.toLong() * (gray.size / w) / 100L
        // Reject only a genuinely tiny, near-uniform border sliver. Narrow artwork
        // panels and small inset panels must remain eligible output regions.
        return narrow && tiny && darkRatio > 0.97f && variance < 55.0
    }
}
