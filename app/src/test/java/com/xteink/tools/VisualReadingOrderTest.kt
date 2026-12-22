package com.xteink.tools

import org.junit.Assert.assertEquals
import org.junit.Test

class VisualReadingOrderTest {
    private data class Region(val id: String, val rect: ReadingOrderRect)

    private fun region(id: String, left: Int, top: Int, right: Int, bottom: Int) =
        Region(id, ReadingOrderRect(left, top, right, bottom))

    private fun ids(items: List<Region>, rtl: Boolean = false) =
        VisualReadingOrder.sort(items, { it.rect }, rtl).map { it.id }

    @Test fun staggeredBubblesStayInOneVisualRow() {
        val items = listOf(region("right", 220, 24, 300, 82), region("left", 20, 10, 110, 70))
        assertEquals(listOf("left", "right"), ids(items))
    }

    @Test fun mangaUsesRightToLeftInsideVisualRow() {
        val items = listOf(region("left", 20, 10, 110, 70), region("right", 220, 24, 300, 82))
        assertEquals(listOf("right", "left"), ids(items, rtl = true))
    }

    @Test fun rowsAreOrderedTopToBottomBeforeHorizontalPosition() {
        val items = listOf(
            region("lower-left", 10, 140, 90, 190),
            region("upper-right", 220, 10, 300, 60)
        )
        assertEquals(listOf("upper-right", "lower-left"), ids(items))
    }

    @Test fun diagonalStaggerUsesCenterAndOverlapRatherThanTopOnly() {
        val items = listOf(
            region("third", 240, 48, 320, 104),
            region("first", 10, 8, 90, 64),
            region("second", 125, 28, 205, 84)
        )
        assertEquals(listOf("first", "second", "third"), ids(items))
    }

    @Test fun threeShiftedAndTouchingRegionsKeepReadingOrder() {
        val items = listOf(
            region("c", 210, 28, 290, 76),
            region("a", 10, 8, 90, 56),
            region("b", 110, 18, 190, 66)
        )
        assertEquals(listOf("a", "b", "c"), ids(items))
    }

    @Test fun bubblesAndSfxCanBeSortedTogetherInOneMixedList() {
        val mixed = listOf(
            region("SFX", 210, 22, 280, 70),
            region("bubble", 15, 8, 105, 62),
            region("lower-SFX", 20, 130, 100, 175)
        )
        assertEquals(listOf("bubble", "SFX", "lower-SFX"), ids(mixed))
    }

    @Test fun tallBubbleAndStackedColumnRemainDeterministic() {
        val items = listOf(
            region("column-bottom", 210, 88, 270, 130),
            region("tall", 100, 8, 195, 190),
            region("column-top", 210, 18, 270, 60)
        )
        assertEquals(listOf("tall", "column-top", "column-bottom"), ids(items))
    }

    @Test fun overlappingWideBoxesAreGroupedAndSortedByReadingDirection() {
        val items = listOf(
            region("right", 180, 20, 320, 90),
            region("left", 10, 5, 170, 80)
        )
        assertEquals(listOf("left", "right"), ids(items))
        assertEquals(listOf("right", "left"), ids(items, rtl = true))
    }

    @Test fun twoByTwoGridReadsRowsThenColumns() {
        val items = listOf(
            region("bottom-right", 180, 130, 270, 185),
            region("top-left", 10, 10, 100, 65),
            region("bottom-left", 10, 130, 100, 185),
            region("top-right", 180, 10, 270, 65)
        )
        assertEquals(listOf("top-left", "top-right", "bottom-left", "bottom-right"), ids(items))
        assertEquals(listOf("top-right", "top-left", "bottom-right", "bottom-left"), ids(items, rtl = true))
    }

    @Test fun resultDoesNotDependOnInputOrder() {
        val a = region("a", 10, 8, 90, 56)
        val b = region("b", 110, 18, 190, 66)
        val c = region("c", 210, 28, 290, 76)
        val expected = listOf("a", "b", "c")
        listOf(listOf(a, b, c), listOf(c, a, b), listOf(b, c, a), listOf(c, b, a))
            .forEach { assertEquals(expected, ids(it)) }
    }

    @Test fun sameXUsesTopCoordinateAsStableTieBreaker() {
        val items = listOf(
            region("lower", 40, 90, 120, 130),
            region("upper", 40, 20, 120, 60)
        )
        assertEquals(listOf("upper", "lower"), ids(items))
    }

    @Test fun emptyInputReturnsEmptyList() {
        assertEquals(emptyList<String>(), ids(emptyList()))
    }
}
