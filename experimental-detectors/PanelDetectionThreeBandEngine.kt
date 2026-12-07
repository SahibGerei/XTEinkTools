package com.xteink.tools

import kotlin.math.max
import kotlin.math.min

/**
 * Experimental three-band route for mixed/skewed pages.
 *
 * It first looks for two page-wide horizontal gutters, then runs the validated
 * topology detector independently inside each band. If the result degenerates
 * into very wide, shallow strips, the band is kept intact instead of producing
 * screen-unfriendly micro-panels.
 */
internal object PanelDetectionThreeBandEngine {
    data class Region(val left: Int, val top: Int, val right: Int, val bottom: Int) {
        val width: Int get() = right - left
        val height: Int get() = bottom - top
    }

    /**
     * Return the three page-wide reading bands without splitting their contents
     * into columns. This is appropriate when two strong, page-spanning gutters
     * divide the page into three similarly sized horizontal reading strips.
     */
    fun detectFullWidthReadingBands(width: Int, height: Int, argb: IntArray): List<Region>? {
        if (width < 200 || height < 300 || argb.size < width * height) return null
        val separators = findHorizontalGutters(width, height, argb)
        if (separators.size != 2) return null
        val bounds = listOf(0) + separators + listOf(height)
        val heights = bounds.zipWithNext().map { it.second - it.first }
        // Reading bands need not be equal: a large upper frame may sit above
        // two shorter full-width rows. Require plausible band sizes, but do not
        // reject useful layouts merely because their proportions differ.
        if (heights.any { it < height * 0.09f || it > height * 0.62f }) return null
        return bounds.zipWithNext().map { (top, bottom) -> Region(0, top, width, bottom) }
    }

    fun detect(width: Int, height: Int, argb: IntArray, rtl: Boolean): List<Region>? {
        if (width < 200 || height < 300 || argb.size < width * height) return null
        val separators = findHorizontalGutters(width, height, argb)
        if (separators.size != 2) return null

        val bounds = listOf(0) + separators + listOf(height)
        val output = mutableListOf<Region>()
        for (i in 0 until 3) {
            val top = bounds[i]
            val bottom = bounds[i + 1]
            val bandHeight = bottom - top
            if (bandHeight < height * 0.18f || bandHeight > height * 0.56f) return null
            val crop = IntArray(width * bandHeight)
            System.arraycopy(argb, top * width, crop, 0, crop.size)
            val detected = PanelDetectionTopologyContactEngine.detect(width, bandHeight, crop, rtl)
            val mapped = detected.map { Region(it.left, it.top + top, it.right, it.bottom + top) }

            // Do not turn a full-width horizontal strip into a tiny panoramic frame.
            // A strip wider than 2.35:1 is not useful as an independent reading panel
            // on common e-reader aspect ratios; preserve the complete band instead.
            val safe = if (mapped.size > 1 && mapped.all {
                    it.width >= width * 0.88f && it.width.toFloat() / max(1, it.height) >= 2.35f
                }) listOf(Region(0, top, width, bottom)) else mapped
            output += safe
        }
        if (output.size < 3 || output.size > 18) return null
        if (output.any { it.width < width * 0.10f || it.height < height * 0.07f }) return null

        // A three-band result that contains two or more full-width panoramic
        // strips is usually an artificial screen-ratio split, not panel geometry.
        // Reject the whole split so the original page remains intact.
        val panoramic = output.count {
            it.width >= width * 0.88f && it.width.toFloat() / max(1, it.height) >= 2.20f
        }
        if (panoramic >= 2) return null
        return output
    }

    private fun findHorizontalGutters(w: Int, h: Int, argb: IntArray): List<Int> {
        val x0 = (w * 0.035f).toInt()
        val x1 = (w * 0.965f).toInt()
        val span = max(1, x1 - x0)
        val scores = FloatArray(h)
        for (y in (h * 0.10f).toInt() until (h * 0.90f).toInt()) {
            var light = 0
            var lowEdge = 0
            var sampled = 0
            val step = max(1, w / 420)
            var x = x0
            while (x < x1) {
                val p = y * w + x
                val c = argb[p]
                val gray = (((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 +
                    (c and 255) * 114) / 1000)
                val above = argb[(y - 1) * w + x]
                val below = argb[(y + 1) * w + x]
                fun grayOf(v: Int) = (((v ushr 16 and 255) * 299 + (v ushr 8 and 255) * 587 +
                    (v and 255) * 114) / 1000)
                if (gray >= 205) light++
                if (kotlin.math.abs(grayOf(above) - grayOf(below)) <= 28) lowEdge++
                sampled++
                x += step
            }
            val lightRatio = light.toFloat() / max(1, sampled)
            val calmRatio = lowEdge.toFloat() / max(1, sampled)
            scores[y] = 0.58f * lightRatio + 0.42f * calmRatio
        }

        val peaks = mutableListOf<Pair<Int, Float>>()
        val start = (h * 0.12f).toInt()
        val end = (h * 0.88f).toInt()
        for (y in start + 2 until end - 2) {
            val s = scores[y]
            if (s < 0.68f || s < scores[y - 1] || s < scores[y + 1]) continue
            peaks += y to s
        }
        val selected = mutableListOf<Pair<Int, Float>>()
        for (peak in peaks.sortedByDescending { it.second }) {
            if (selected.none { kotlin.math.abs(it.first - peak.first) < h * 0.09f }) {
                selected += peak
            }
            if (selected.size == 2) break
        }
        if (selected.size != 2) return emptyList()
        val rows = selected.map { it.first }.sorted()
        if (rows[1] - rows[0] < h * 0.09f) return emptyList()
        if (rows[0] < h * 0.18f || rows[1] > h * 0.82f) return emptyList()
        return rows
    }
}
