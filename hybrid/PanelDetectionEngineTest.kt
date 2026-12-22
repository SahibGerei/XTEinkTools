package com.xteink.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PanelDetectionEngineTest {
    private class Canvas(val width: Int, val height: Int, bg: Int) {
        val pixels = IntArray(width * height) { 0xff000000.toInt() or (bg shl 16) or (bg shl 8) or bg }
        fun rect(l: Int, t: Int, r: Int, b: Int, value: Int) {
            val c = 0xff000000.toInt() or (value shl 16) or (value shl 8) or value
            for (y in t until b) for (x in l until r) pixels[y * width + x] = c
        }
        fun art(l: Int, t: Int, r: Int, b: Int, seed: Int) {
            for (y in t + 5 until b - 5) for (x in l + 5 until r - 5) {
                val v = 30 + ((x * 17 + y * 31 + seed * 47 + x / 7 * 13) % 150)
                val c = 0xff000000.toInt() or (v shl 16) or (v shl 8) or v
                pixels[y * width + x] = c
            }
        }
    }

    @Test fun detectsFourPanelsOnWhiteGutters() {
        val c = Canvas(240, 320, 255)
        c.art(8, 8, 116, 156, 1); c.art(124, 8, 232, 156, 2)
        c.art(8, 164, 116, 312, 3); c.art(124, 164, 232, 312, 4)
        assertEquals(4, PanelDetectionEngine.detect(c.width, c.height, c.pixels, false).size)
    }

    @Test fun detectsFourPanelsOnDarkGutters() {
        val c = Canvas(240, 320, 0)
        c.art(8, 8, 116, 156, 5); c.art(124, 8, 232, 156, 6)
        c.art(8, 164, 116, 312, 7); c.art(124, 164, 232, 312, 8)
        assertEquals(4, PanelDetectionEngine.detect(c.width, c.height, c.pixels, false).size)
    }

    @Test fun doesNotSplitOnShortInternalStripe() {
        val c = Canvas(240, 320, 255)
        c.art(8, 8, 232, 312, 9)
        c.rect(60, 158, 180, 161, 255)
        assertEquals(1, PanelDetectionEngine.detect(c.width, c.height, c.pixels, false).size)
    }

    @Test fun doesNotSplitDialogueLinesIntoSeparatePanels() {
        val c = Canvas(240, 320, 255)
        c.art(0, 0, 240, 320, 21)
        c.rect(0, 100, 240, 220, 255)
        val starts = listOf(20, 42, 64, 86, 108, 130)
        for (line in listOf(118, 142, 166, 190)) {
            for (dy in 0 until 5) {
                for (x in starts) c.rect(x, line + dy, x + 7, line + dy + 1, 20)
            }
        }
        val panels = PanelDetectionEngine.detect(c.width, c.height, c.pixels, false)
        println("DIALOGUE_TEST_PANELS=${panels.joinToString { "[${it.left},${it.top},${it.right},${it.bottom}]" }}")
        assertEquals("Dialogue lettering was split into panels: $panels", 1, panels.size)
    }

    @Test fun handlesAsymmetricOnePlusTwoLayout() {
        val c = Canvas(240, 320, 255)
        c.art(8, 8, 232, 150, 10)
        c.art(8, 166, 116, 312, 11)
        c.art(124, 166, 232, 312, 12)
        assertEquals(3, PanelDetectionEngine.detect(c.width, c.height, c.pixels, false).size)
    }

    @Test fun readingDirectionChangesVerticalPanelOrder() {
        val c = Canvas(240, 160, 255)
        c.art(8, 8, 112, 152, 1)
        c.art(128, 8, 232, 152, 2)
        val ltr = PanelDetectionEngine.detect(c.width, c.height, c.pixels, false)
        val rtl = PanelDetectionEngine.detect(c.width, c.height, c.pixels, true)
        assertTrue(ltr.first().left < ltr.last().left)
        assertTrue(rtl.first().left > rtl.last().left)
    }

    @Test fun keepsSingleDarkSplashPage() {
        val c = Canvas(240, 320, 0)
        c.art(5, 5, 235, 315, 3)
        assertEquals(1, PanelDetectionEngine.detect(c.width, c.height, c.pixels, false).size)
    }

    @Test fun preservesTopToBottomThenLeftToRightOrder() {
        val c = Canvas(240, 320, 255)
        c.art(8, 8, 116, 156, 1); c.art(124, 8, 232, 156, 2)
        c.art(8, 164, 116, 312, 3); c.art(124, 164, 232, 312, 4)
        val panels = PanelDetectionEngine.detect(c.width, c.height, c.pixels, false)
        assertEquals(4, panels.size)
        assertTrue(panels[0].top < panels[2].top)
        assertTrue(panels[0].left < panels[1].left)
        assertTrue(panels[1].top < panels[2].top)
    }

    @Test fun detectsPanelsWithColoredArtwork() {
        val c = Canvas(240, 320, 255)
        val colors = listOf(0xffff4444.toInt(), 0xff44aaee.toInt(),
            0xff44cc77.toInt(), 0xffffcc33.toInt())
        val boxes = listOf(8 to 8, 124 to 8, 8 to 164, 124 to 164)
        for (i in boxes.indices) {
            val (l, t) = boxes[i]
            val color = colors[i]
            for (y in t + 5 until t + 143) for (x in l + 5 until l + 103)
                c.pixels[y * c.width + x] = color
        }
        assertEquals(4, PanelDetectionEngine.detect(c.width, c.height, c.pixels, false).size)
    }

    @Test fun splitCoordinatesStayInsideWideWhiteGutters() {
        val c = Canvas(240, 320, 255)
        c.art(8, 8, 116, 156, 31); c.art(124, 8, 232, 156, 32)
        c.art(8, 164, 116, 312, 33); c.art(124, 164, 232, 312, 34)

        val panels = PanelDetectionEngine.detect(c.width, c.height, c.pixels, false)
        assertEquals(4, panels.size)
        // A left panel may end anywhere in the 8px vertical gutter; a right
        // panel may start anywhere in it. The same applies to the horizontal gutter.
        assertTrue("Vertical gutter crossed: $panels",
            panels.all { it.right <= 124 || it.left >= 116 })
        assertTrue("Horizontal gutter crossed: $panels",
            panels.all { it.bottom <= 164 || it.top >= 156 })
        assertTrue("Unexpected panel dimensions: $panels",
            panels.all { it.width >= 100 && it.height >= 140 })
    }

    @Test fun darkGutterLayoutKeepsFourDistinctPanelBounds() {
        val c = Canvas(240, 320, 0)
        c.art(8, 8, 116, 156, 41); c.art(124, 8, 232, 156, 42)
        c.art(8, 164, 116, 312, 43); c.art(124, 164, 232, 312, 44)

        val panels = PanelDetectionEngine.detect(c.width, c.height, c.pixels, false)
        assertEquals(4, panels.size)
        assertTrue(panels.all { it.left >= 0 && it.top >= 0 && it.right <= 240 && it.bottom <= 320 })
        assertTrue(panels.all { it.width >= 100 && it.height >= 140 })
        assertTrue(panels[0].top < panels[2].top)
        assertTrue(panels[0].left < panels[1].left)
    }
}
