package com.xteink.tools

import kotlin.math.roundToInt

/**
 * Last-resort reader fallback for pages where no panel boundaries can be trusted.
 *
 * Horizontal slices are sized from the target display aspect ratio. The defaults
 * match the 800x480 landscape display used by the test device; callers can pass
 * the actual display dimensions when they are available.
 */
internal object ScreenRatioHorizontalFallback {
    data class Region(val left: Int, val top: Int, val right: Int, val bottom: Int)

    fun detect(
        pageWidth: Int,
        pageHeight: Int,
        screenWidth: Int = 800,
        screenHeight: Int = 480
    ): List<Region> {
        require(pageWidth > 0 && pageHeight > 0)
        require(screenWidth > 0 && screenHeight > 0)

        val screenAspect = screenWidth.toDouble() / screenHeight
        val estimatedSlices = (pageHeight.toDouble() * screenAspect / pageWidth).roundToInt()
        val count = estimatedSlices.coerceIn(3, 4)

        return (0 until count).map { index ->
            // Integer proportional boundaries ensure complete coverage with no gaps
            // or accumulated rounding drift.
            val top = (pageHeight.toLong() * index / count).toInt()
            val bottom = (pageHeight.toLong() * (index + 1) / count).toInt()
            Region(0, top, pageWidth, bottom)
        }
    }
}
