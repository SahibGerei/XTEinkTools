package com.xteink.tools

import org.junit.Assert.assertTrue
import org.junit.Assume.assumeNotNull
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

class PanelRouterTraceFixtureTest {
    @Test fun writesRealFixtureTracesForLtrAndRtl() {
        val fixtureDir = System.getenv("XTEINK_ROUTER_FIXTURE_DIR")
        val outputDir = System.getenv("XTEINK_ROUTER_TRACE_OUTPUT_DIR")
        assumeNotNull("CI must provide the private regression fixture directory", fixtureDir)
        assumeNotNull("CI must provide a trace output directory", outputDir)

        val fixtures = listOf(
            "bleach_278_05",
            "bleach_278_08",
            "page_20",
            "M7_Bleach_Ch278_06",
            "M7_Bleach_Ch278_12",
            "complex-1493356440",
            "custom-order-1684348802",
            "bubble-control-1684348777",
            "bleach-278-01",
            "bleach-278-17"
        )
        val output = File(outputDir!!)
        assertTrue("trace output directory must be creatable", output.mkdirs() || output.isDirectory)

        for (fixtureId in fixtures) {
            val source = File(fixtureDir!!, fixtureId + ".rgba")
            val bytes = source.readBytes()
            assertTrue("fixture data is truncated: " + source, bytes.size >= 8)
            val header = ByteBuffer.wrap(bytes, 0, 8).order(ByteOrder.LITTLE_ENDIAN)
            val width = header.int
            val height = header.int
            assertTrue("invalid fixture dimensions: " + source, width > 0 && height > 0)
            assertTrue("fixture RGBA payload has an invalid size: " + source,
                bytes.size.toLong() == 8L + width.toLong() * height.toLong() * 4L)

            val pixels = IntArray(width * height) { index ->
                val offset = 8 + index * 4
                val red = bytes[offset].toInt() and 0xff
                val green = bytes[offset + 1].toInt() and 0xff
                val blue = bytes[offset + 2].toInt() and 0xff
                val alpha = bytes[offset + 3].toInt() and 0xff
                (alpha shl 24) or (red shl 16) or (green shl 8) or blue
            }

            for (rtl in listOf(false, true)) {
                val direction = if (rtl) "RTL" else "LTR"
                val recorder = PanelRouterTraceRecorder(
                    runId = "A-" + fixtureId + "-" + direction,
                    fixtureId = fixtureId,
                    variant = "A",
                    runtimePath = "android-ci-router-direct-fixture-harness",
                    readingDirection = direction,
                    width = width,
                    height = height
                )
                val result = PanelPageTypeRouter.detect(width, height, pixels, rtl, recorder)
                assertTrue("router returned no regions for " + fixtureId, result.regions.isNotEmpty())
                result.regions.forEach { region ->
                    assertTrue(region.left >= 0 && region.top >= 0)
                    assertTrue(region.right <= width && region.bottom <= height)
                    assertTrue(region.right > region.left && region.bottom > region.top)
                }

                val traceFile = File(output, fixtureId + "-" + direction.lowercase() + ".json")
                traceFile.writeText(recorder.toJson(), Charsets.UTF_8)
                assertTrue("trace file is empty: " + traceFile, traceFile.length() > 0L)
            }
        }
    }
}
