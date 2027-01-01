package com.xteink.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PanelRouterTraceSmokeTest {
    @Test fun traceIsPassiveAndEmitsRouterTraceV11() {
        val width = 320
        val height = 480
        val pixels = IntArray(width * height) { 0xffffffff.toInt() }
        fun frame(left: Int, top: Int, right: Int, bottom: Int) {
            for (y in top until bottom) for (x in left until right) {
                val border = x < left + 5 || x >= right - 5 || y < top + 5 || y >= bottom - 5
                pixels[y * width + x] = if (border) 0xff111111.toInt() else 0xffbbbbbb.toInt()
            }
        }
        frame(8, 8, 312, 230)
        frame(8, 250, 312, 472)

        val baseline = PanelPageTypeRouter.detect(width, height, pixels, false)
        val recorder = PanelRouterTraceRecorder(
            runId = "trace-smoke-001",
            fixtureId = "synthetic-two-framed-rows",
            variant = "A",
            runtimePath = "android-unit-test-panelpagetyperouter",
            readingDirection = "LTR",
            width = width,
            height = height
        )
        val traced = PanelPageTypeRouter.detect(width, height, pixels, false, recorder)

        assertEquals("trace must not alter detector choice", baseline.detector, traced.detector)
        assertEquals("trace must not alter region geometry", baseline.regions, traced.regions)

        val json = recorder.toJson()
        assertTrue(json.contains("\"schema_version\":\"1.1\""))
        assertTrue(json.contains("\"mutates_scoring_or_order\":false"))
        assertTrue(json.contains("\"candidates_lineage\""))
        assertTrue(json.contains("\"quality_evaluations\""))
        assertTrue(json.contains("\"horizontal_band_merge\""))
        assertTrue(json.contains("\"final_result\""))
        assertTrue(json.contains("\"logical_panel_count\":" + traced.regions.size))
    }
}
