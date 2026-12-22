package com.xteink.tools

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** Geometric ambiguity estimate used only when a rejected router result needs a rescue candidate. */
internal object PanelDetectionAmbiguityEvaluator {
    data class Assessment(
        val gutterIntegrity: Float,
        val frameBreakRisk: Float,
        val fragmentationRisk: Float,
        val ambiguityScore: Float
    )

    fun assess(
        width: Int,
        height: Int,
        argb: IntArray,
        regions: List<PanelPageTypeRouter.Region>,
        boundaryContinuity: Float
    ): Assessment {
        require(width > 0 && height > 0 && argb.size >= width * height)
        if (regions.isEmpty()) return Assessment(0f, 1f, 1f, 1f)
        fun gray(x: Int, y: Int): Int {
            val c = argb[y.coerceIn(0, height - 1) * width + x.coerceIn(0, width - 1)]
            return ((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 + (c and 255) * 114) / 1000
        }
        var crossingInk = 0
        var tested = 0
        for (r in regions) {
            data class Edge(val vertical: Boolean, val fixed: Int, val start: Int, val end: Int)
            val edges = listOf(
                Edge(true, r.left, r.top, r.bottom),
                Edge(true, r.right - 1, r.top, r.bottom),
                Edge(false, r.top, r.left, r.right - 1),
                Edge(false, r.bottom - 1, r.left, r.right - 1)
            )
            for (edge in edges) {
                val isPageEdge = if (edge.vertical) edge.fixed <= 1 || edge.fixed >= width - 2
                    else edge.fixed <= 1 || edge.fixed >= height - 2
                if (isPageEdge || edge.end - edge.start < 8) continue
                val samples = min(96, max(8, (edge.end - edge.start) / 5))
                for (i in 0 until samples) {
                    val p = edge.start + ((i + 0.5f) * (edge.end - edge.start) / samples).toInt()
                    val x = if (edge.vertical) edge.fixed else p
                    val y = if (edge.vertical) p else edge.fixed
                    val a = if (edge.vertical) gray(x - 3, y) else gray(x, y - 3)
                    val b = if (edge.vertical) gray(x + 3, y) else gray(x, y + 3)
                    tested++
                    if (a < 190 && b < 190 && abs(a - b) < 38) crossingInk++
                }
            }
        }
        val frameBreakRisk = if (tested == 0) 0.5f else (crossingInk.toFloat() / tested).coerceIn(0f, 1f)
        val pageArea = width.toDouble() * height
        val tiny = regions.count {
            max(0, it.width).toDouble() * max(0, it.height) < pageArea * 0.012
        }
        val countRisk = ((regions.size - 6).coerceAtLeast(0) / 10f).coerceIn(0f, 1f)
        val tinyRisk = tiny.toFloat() / regions.size
        val fragmentationRisk = (countRisk * 0.55f + tinyRisk * 0.45f).coerceIn(0f, 1f)
        val gutterIntegrity = boundaryContinuity.coerceIn(0f, 1f)
        val ambiguity = ((1f - gutterIntegrity) * 0.30f +
            frameBreakRisk * 0.40f + fragmentationRisk * 0.30f).coerceIn(0f, 1f)
        return Assessment(gutterIntegrity, frameBreakRisk, fragmentationRisk, ambiguity)
    }
}
