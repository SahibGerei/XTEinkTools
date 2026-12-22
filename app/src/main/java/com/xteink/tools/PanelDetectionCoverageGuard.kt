package com.xteink.tools

import kotlin.math.max
import kotlin.math.min

/**
 * Rejects multi-frame results that cover too little of the page or leave one
 * unusually large uncovered interior area. It is intentionally a coarse
 * sanity-check, not a panel detector: accepted regions are never modified.
 */
internal object PanelDetectionCoverageGuard {
    data class Assessment(
        val coverage: Float,
        val largestHole: Float,
        val accepted: Boolean
    )

    fun assess(width: Int, height: Int, regions: List<PanelPageTypeRouter.Region>): Assessment {
        require(width > 0 && height > 0)
        if (regions.isEmpty()) return Assessment(0f, 1f, false)

        val columns = 48
        val rows = 48
        val covered = BooleanArray(columns * rows)
        for (region in regions) {
            val left = (region.left.coerceIn(0, width) * columns / width).coerceIn(0, columns)
            val right = ((region.right.coerceIn(0, width) * columns + width - 1) / width).coerceIn(0, columns)
            val top = (region.top.coerceIn(0, height) * rows / height).coerceIn(0, rows)
            val bottom = ((region.bottom.coerceIn(0, height) * rows + height - 1) / height).coerceIn(0, rows)
            for (y in top until bottom) for (x in left until right) covered[y * columns + x] = true
        }

        // Ignore the outer 5%: page margins are not expected to belong to a frame.
        val x0 = columns / 20
        val x1 = columns - x0
        val y0 = rows / 20
        val y1 = rows - y0
        val total = (x1 - x0) * (y1 - y0)
        val coveredCount = (y0 until y1).sumOf { y ->
            (x0 until x1).count { x -> covered[y * columns + x] }
        }
        val coverage = coveredCount.toFloat() / total

        val visited = BooleanArray(columns * rows)
        val queue = IntArray(total)
        var largest = 0
        for (y in y0 until y1) for (x in x0 until x1) {
            val seed = y * columns + x
            if (covered[seed] || visited[seed]) continue
            var head = 0
            var tail = 0
            queue[tail++] = seed
            visited[seed] = true
            while (head < tail) {
                val p = queue[head++]
                val px = p % columns
                val py = p / columns
                val neighbors = intArrayOf(
                    if (px > x0) p - 1 else -1,
                    if (px + 1 < x1) p + 1 else -1,
                    if (py > y0) p - columns else -1,
                    if (py + 1 < y1) p + columns else -1
                )
                for (n in neighbors) {
                    if (n >= 0 && !covered[n] && !visited[n]) {
                        visited[n] = true
                        queue[tail++] = n
                    }
                }
            }
            largest = max(largest, tail)
        }
        val largestHole = largest.toFloat() / total
        return Assessment(coverage, largestHole, coverage >= 0.42f && largestHole <= 0.28f)
    }
}
