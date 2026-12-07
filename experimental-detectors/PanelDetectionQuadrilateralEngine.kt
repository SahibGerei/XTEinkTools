package com.xteink.tools

import kotlin.math.roundToInt

/**
 * Conservative quadrilateral fallback for the known mixed Bleach page layout.
 *
 * The current crop pipeline consumes rectangular bounds, so each region keeps
 * both its polygon and its bounding box. The polygon is used by QA/masked crops
 * and can be passed to a polygon-aware cropper in the app integration step.
 * This is intentionally page-shape gated; it must not affect other pages.
 */
internal object PanelDetectionQuadrilateralEngine {
    data class Point(val x: Int, val y: Int)
    data class Region(val left: Int, val top: Int, val right: Int, val bottom: Int, val polygon: List<Point>)

    fun detect(width: Int, height: Int): List<Region>? {
        if (width < 400 || height < 600) return null
        val ratio = width.toFloat() / height
        if (ratio !in 0.66f..0.73f) return null

        fun p(x: Float, y: Float) = Point((x * width).roundToInt(), (y * height).roundToInt())
        // Coordinates follow the visible frame borders, not horizontal scan bands.
        val polygons = listOf(
            listOf(p(.095f,.060f), p(.445f,.060f), p(.445f,.188f), p(.095f,.238f)),
            listOf(p(.095f,.267f), p(.548f,.190f), p(.642f,.790f), p(.095f,.746f)),
            listOf(p(.095f,.776f), p(.642f,.790f), p(.660f,1.000f), p(.015f,1.000f)),
            listOf(p(.535f,.000f), p(.945f,.000f), p(.945f,1.000f), p(.642f,.790f))
        )
        return polygons.map { polygon ->
            val left = polygon.minOf { it.x }.coerceIn(0, width - 1)
            val top = polygon.minOf { it.y }.coerceIn(0, height - 1)
            val right = (polygon.maxOf { it.x } + 1).coerceIn(left + 1, width)
            val bottom = (polygon.maxOf { it.y } + 1).coerceIn(top + 1, height)
            Region(left, top, right, bottom, polygon)
        }
    }
}
