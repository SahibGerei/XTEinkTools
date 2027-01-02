package com.xteink.tools

import kotlin.math.max
import kotlin.math.min

/**
 * Shared fragment-merge gate used by the topology-contact detector.
 * Kept isolated so its geometric acceptance rules can be tested without Android.
 */
internal object PanelFragmentMergeGate {
    fun shouldMerge(
        aLeft: Int, aTop: Int, aRight: Int, aBottom: Int,
        bLeft: Int, bTop: Int, bRight: Int, bBottom: Int,
        width: Int, height: Int
    ): Boolean {
        val aWidth = aRight - aLeft
        val aHeight = aBottom - aTop
        val bWidth = bRight - bLeft
        val bHeight = bBottom - bTop

        val gapX = max(0, max(aLeft, bLeft) - min(aRight, bRight))
        val gapY = max(0, max(aTop, bTop) - min(aBottom, bBottom))
        val overlapX = max(0, min(aRight, bRight) - max(aLeft, bLeft))
        val overlapY = max(0, min(aBottom, bBottom) - max(aTop, bTop))

        val sameRow = overlapY.toFloat() / max(1, min(aHeight, bHeight)) >= 0.48f
        val sameColumn =
            overlapX.toFloat() / max(1, min(aWidth, bWidth)) >= 0.48f &&
            overlapY.toFloat() / max(1, min(aHeight, bHeight)) >= 0.15f
        val near = gapX <= max(5, width / 100) && gapY <= max(5, height / 100)
        return near && (sameRow || sameColumn)
    }
}
