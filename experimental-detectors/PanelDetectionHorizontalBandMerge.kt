package com.xteink.tools

import kotlin.math.max
import kotlin.math.min

/**
 * Joins adjacent crops that belong to the same horizontal reading band.
 *
 * When two or more side-by-side panels can be displayed together, the reader
 * should receive one full-width crop instead of several narrow crops. This is
 * intentionally conservative: only vertically aligned/overlapping regions
 * whose combined horizontal span covers most of the page are joined.
 */
internal object PanelDetectionHorizontalBandMerge {
    fun merge(
        width: Int,
        height: Int,
        regions: List<PanelPageTypeRouter.Region>,
        onMergedGroup: ((members: List<PanelPageTypeRouter.Region>, result: PanelPageTypeRouter.Region) -> Unit)? = null
    ): List<PanelPageTypeRouter.Region> {
        if (width <= 0 || height <= 0 || regions.size !in 2..5) return regions

        data class Group(val members: MutableList<PanelPageTypeRouter.Region>)

        val sorted = regions.sortedWith(compareBy<PanelPageTypeRouter.Region> { it.top }.thenBy { it.left })
        val groups = mutableListOf<Group>()
        for (region in sorted) {
            val matching = groups.firstOrNull { group ->
                group.members.any { existing ->
                    val overlap = max(0, min(existing.bottom, region.bottom) - max(existing.top, region.top))
                    val shorter = min(existing.height, region.height).coerceAtLeast(1)
                    overlap.toFloat() / shorter >= 0.70f
                }
            }
            if (matching == null) groups += Group(mutableListOf(region))
            else matching.members += region
        }

        val output = mutableListOf<PanelPageTypeRouter.Region>()
        var mergedAny = false
        for (group in groups) {
            val members = group.members
            val left = members.minOf { it.left }
            val right = members.maxOf { it.right }
            val top = members.minOf { it.top }
            val bottom = members.maxOf { it.bottom }
            val horizontalCoverage = (right - left).toFloat() / width
            val hasSideBySidePanels = members.size >= 2 &&
                members.any { a -> members.any { b -> a !== b &&
                    min(a.right, b.right) - max(a.left, b.left) < min(a.width, b.width) * 0.55f
                } }
            if (hasSideBySidePanels && horizontalCoverage >= 0.80f &&
                bottom - top >= height * 0.12f) {
                // Use the full page width. Small adjacent-panel gutters and slivers
                // are safer to include than to clip artwork or speech bubbles.
                val mergedRegion = PanelPageTypeRouter.Region(0, top.coerceAtLeast(0), width, bottom.coerceAtMost(height))
                output += mergedRegion
                onMergedGroup?.invoke(members.toList(), mergedRegion)
                mergedAny = true
            } else {
                output += members
            }
        }
        if (!mergedAny) return regions
        return output.sortedWith(compareBy<PanelPageTypeRouter.Region> { it.top }.thenBy { it.left })
    }
}
