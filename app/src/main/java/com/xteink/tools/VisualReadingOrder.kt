package com.xteink.tools

/**
 * Geometry-only rectangle used by the shared visual reading-order sorter.
 * Kept independent of Android graphics classes so the algorithm is JVM-testable.
 */
data class ReadingOrderRect(
    val left: Int,
    val top: Int,
    val right: Int,
    val bottom: Int
) {
    val width: Int get() = right - left
    val height: Int get() = bottom - top
}

private data class VisualRow<T>(
    var top: Int,
    var bottom: Int,
    val items: MutableList<T>
)

/**
 * Orders regions top-to-bottom, then left-to-right for comics or right-to-left
 * for manga. Slightly staggered boxes are clustered into the same visual row
 * using vertical overlap and center distance rather than their top coordinate.
 *
 * This is a Kotlin port of the React implementation in src/lib/readingOrder.ts.
 */
object VisualReadingOrder {
    fun <T> sort(
        items: List<T>,
        getRect: (T) -> ReadingOrderRect,
        rtl: Boolean = false
    ): List<T> {
        val sorted = items.sortedWith { a, b ->
            val ar = getRect(a)
            val br = getRect(b)
            val centerCompare = center(ar).compareTo(center(br))
            if (centerCompare != 0) centerCompare
            else {
                val topCompare = ar.top.compareTo(br.top)
                if (topCompare != 0) topCompare
                else if (rtl) br.right.compareTo(ar.right) else ar.left.compareTo(br.left)
            }
        }

        val rows = mutableListOf<VisualRow<T>>()
        for (item in sorted) {
            val rect = getRect(item)
            var bestRow: VisualRow<T>? = null
            var bestScore = Float.NEGATIVE_INFINITY

            for (row in rows) {
                val rowRect = ReadingOrderRect(0, row.top, 1, row.bottom)
                val rowHeight = maxOf(1, row.bottom - row.top)
                val itemHeight = maxOf(1, rect.height)
                val overlap = verticalOverlapRatio(rect, rowRect)
                val centerDistance = kotlin.math.abs(center(rect) - center(rowRect))
                val centerLimit = maxOf(itemHeight, rowHeight) * 0.38f
                if (overlap < 0.28f && centerDistance > centerLimit) continue

                val score = overlap - centerDistance / maxOf(itemHeight, rowHeight).toFloat()
                if (score > bestScore) {
                    bestScore = score
                    bestRow = row
                }
            }

            if (bestRow != null) {
                bestRow.items.add(item)
                bestRow.top = minOf(bestRow.top, rect.top)
                bestRow.bottom = maxOf(bestRow.bottom, rect.bottom)
            } else {
                rows.add(VisualRow(rect.top, rect.bottom, mutableListOf(item)))
            }
        }

        rows.sortWith(compareBy<VisualRow<T>> { it.top }.thenBy { it.bottom })
        val result = mutableListOf<T>()
        for (row in rows) {
            row.items.sortWith { a, b ->
                val ar = getRect(a)
                val br = getRect(b)
                if (rtl) {
                    val horizontal = br.right.compareTo(ar.right)
                    if (horizontal != 0) horizontal else ar.top.compareTo(br.top)
                } else {
                    val horizontal = ar.left.compareTo(br.left)
                    if (horizontal != 0) horizontal else ar.top.compareTo(br.top)
                }
            }
            result.addAll(row.items)
        }
        return result
    }

    private fun center(rect: ReadingOrderRect): Float = (rect.top + rect.bottom) / 2f

    private fun verticalOverlapRatio(a: ReadingOrderRect, b: ReadingOrderRect): Float {
        val overlap = maxOf(0, minOf(a.bottom, b.bottom) - maxOf(a.top, b.top))
        return overlap.toFloat() / minOf(maxOf(1, a.height), maxOf(1, b.height))
    }
}
