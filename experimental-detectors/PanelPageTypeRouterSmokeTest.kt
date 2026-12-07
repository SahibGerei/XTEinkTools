package com.xteink.tools

import org.junit.Assert.assertTrue
import org.junit.Test

class PanelPageTypeRouterSmokeTest {
    @Test fun routerProducesOnlyInBoundsRegions() {
        val width = 320
        val height = 480
        val pixels = IntArray(width * height) { 0xffffffff.toInt() }
        // Two clearly separated, dark-framed comic rows.
        fun frame(left: Int, top: Int, right: Int, bottom: Int) {
            for (y in top until bottom) for (x in left until right) {
                val border = x < left + 5 || x >= right - 5 || y < top + 5 || y >= bottom - 5
                pixels[y * width + x] = if (border) 0xff111111.toInt() else 0xffbbbbbb.toInt()
            }
        }
        frame(8, 8, 312, 230)
        frame(8, 250, 312, 472)
        val result = PanelPageTypeRouter.detect(width, height, pixels, false)
        assertTrue("router must return at least one usable crop", result.regions.isNotEmpty())
        result.regions.forEach { region ->
            assertTrue(region.left >= 0 && region.top >= 0)
            assertTrue(region.right <= width && region.bottom <= height)
            assertTrue(region.right > region.left && region.bottom > region.top)
        }
    }
}