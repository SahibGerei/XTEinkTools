package com.xteink.tools

import kotlin.math.max
import kotlin.math.min

/**
 * Experimental recovery pass for pages whose panel borders are local to a
 * portion of the page rather than continuous across its full width.
 *
 * The page is analyzed in two overlapping vertical zones. The existing
 * topology detector is run independently in each zone; candidates touching
 * an artificial inner crop edge are discarded, then overlapping detections
 * are deduplicated in page coordinates. The full-page quality evaluator
 * remains the final authority before these crops can be selected.
 */
internal object PanelDetectionLocalZoneEngine {
    fun detect(width: Int, height: Int, argb: IntArray, rtl: Boolean): List<PanelPageTypeRouter.Region>? {
        if (width < 240 || height < 300 || argb.size < width * height) return null

        val zones = listOf(
            (0f to 0.60f),
            (0.40f to 1f)
        )
        val found = mutableListOf<PanelPageTypeRouter.Region>()
        for ((leftFraction, rightFraction) in zones) {
            val left = (width * leftFraction).toInt()
            val right = (width * rightFraction).toInt()
            val cropWidth = right - left
            if (cropWidth < width * 0.45f) continue
            val crop = IntArray(cropWidth * height)
            for (y in 0 until height) {
                System.arraycopy(argb, y * width + left, crop, y * cropWidth, cropWidth)
            }
            val candidates = PanelDetectionTopologyContactEngine.detect(cropWidth, height, crop, rtl)
            if (candidates.size < 2) continue

            for (r in candidates) {
                // A crop edge is not a real panel boundary. Discard boxes cut
                // by the artificial overlap seam; the neighboring zone may
                // recover the same panel with its full extent.
                val touchesArtificialEdge =
                    (left > 0 && r.left <= 3) || (right < width && r.right >= cropWidth - 3)
                if (touchesArtificialEdge) continue
                if (r.width < width * 0.12f || r.height < height * 0.07f) continue
                found += PanelPageTypeRouter.Region(left + r.left, r.top, left + r.right, r.bottom)
            }
        }
        if (found.size < 2) return null

        val unique = mutableListOf<PanelPageTypeRouter.Region>()
        for (candidate in found.sortedByDescending {
            (it.right - it.left).toLong() * (it.bottom - it.top)
        }) {
            val duplicate = unique.any { existing ->
                val iw = max(0, min(existing.right, candidate.right) - max(existing.left, candidate.left))
                val ih = max(0, min(existing.bottom, candidate.bottom) - max(existing.top, candidate.top))
                val intersection = iw.toDouble() * ih
                val a = max(1, existing.right - existing.left).toDouble() *
                    max(1, existing.bottom - existing.top)
                val b = max(1, candidate.right - candidate.left).toDouble() *
                    max(1, candidate.bottom - candidate.top)
                intersection / min(a, b) >= 0.72
            }
            if (!duplicate) unique += candidate
        }
        if (unique.size !in 2..18) return null

        // Require broad vertical coverage: isolated speech balloons or artwork
        // fragments in one zone must not become a page layout by themselves.
        val coveredRows = unique.map { (it.top + it.bottom) / 2 }.sorted()
        if (coveredRows.last() - coveredRows.first() < height * 0.24f) return null
        return unique.sortedWith(
            compareBy<PanelPageTypeRouter.Region> { it.top }
                .thenBy { if (rtl) -it.left else it.left }
        )
    }
}
