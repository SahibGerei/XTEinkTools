package com.xteink.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeNotNull
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.floor
import kotlin.math.roundToInt

class PanelRouterMergeAblationTest {
    @Test fun recordsBubbleControlRowLocalBeforeAndAfterMerge() {
        val fixtureDir = System.getenv("XTEINK_ROUTER_FIXTURE_DIR")
        val outputDir = System.getenv("XTEINK_ROUTER_TRACE_OUTPUT_DIR")
        assumeNotNull("CI must provide regression fixtures", fixtureDir)
        assumeNotNull("CI must provide trace output directory", outputDir)

        val source = File(fixtureDir!!, "bubble-control-1684348777.rgba")
        val bytes = source.readBytes()
        assertTrue("fixture is truncated", bytes.size >= 8)
        val header = ByteBuffer.wrap(bytes, 0, 8).order(ByteOrder.LITTLE_ENDIAN)
        val originalWidth = header.int
        val originalHeight = header.int
        assertTrue("invalid fixture dimensions", originalWidth > 0 && originalHeight > 0)
        assertEquals(8L + originalWidth.toLong() * originalHeight.toLong() * 4L, bytes.size.toLong())

        val sourcePixels = IntArray(originalWidth * originalHeight) { index ->
            val offset = 8 + index * 4
            val red = bytes[offset].toInt() and 0xff
            val green = bytes[offset + 1].toInt() and 0xff
            val blue = bytes[offset + 2].toInt() and 0xff
            val alpha = bytes[offset + 3].toInt() and 0xff
            (alpha shl 24) or (red shl 16) or (green shl 8) or blue
        }
        val width = minOf(originalWidth, 900)
        val height = minOf(originalHeight, 1600)
        val pixels = if (width == originalWidth && height == originalHeight) sourcePixels
            else scaleBilinear(sourcePixels, originalWidth, originalHeight, width, height)

        val out = File(outputDir!!, "merge-ablation")
        assertTrue("cannot create ablation output directory", out.mkdirs() || out.isDirectory)

        for (rtl in listOf(false, true)) {
            val direction = if (rtl) "rtl" else "ltr"
            val diagnostics = linkedMapOf<String, String>()
            val before = PanelDetectionRowLocalEngine.detect(width, height, pixels, rtl, diagnostics)
            assertNotNull("RowLocal did not produce the candidate on " + direction, before)
            val candidate = before!!
            assertEquals("Unexpected RowLocal input count on " + direction, 5, candidate.size)

            val mergedGroups = mutableListOf<Pair<List<PanelPageTypeRouter.Region>, PanelPageTypeRouter.Region>>()
            val after = PanelDetectionHorizontalBandMerge.merge(width, height, candidate) { members, result ->
                mergedGroups += members to result
            }
            assertEquals("Expected the suspected 5-to-2 merge on " + direction, 2, after.size)
            assertTrue("Expected at least one merged group on " + direction, mergedGroups.isNotEmpty())

            val json = buildString {
                append("{\n")
                append("  \"schema_version\": \"merge-ablation.v1\",\n")
                append("  \"fixture_id\": \"bubble-control-1684348777\",\n")
                append("  \"reading_direction\": \"").append(if (rtl) "RTL" else "LTR").append("\",\n")
                append("  \"width\": ").append(width).append(",\n")
                append("  \"height\": ").append(height).append(",\n")
                append("  \"engine\": \"PanelDetectionRowLocalEngine.detect\",\n")
                append("  \"merge\": \"PanelDetectionHorizontalBandMerge.merge\",\n")
                append("  \"before_regions\": ").append(regionsJson(candidate)).append(",\n")
                append("  \"after_regions\": ").append(regionsJson(after)).append(",\n")
                append("  \"merged_groups\": [")
                append(mergedGroups.joinToString(",") { pair ->
                    "{\"source_regions\":" + regionsJson(pair.first) +
                        ",\"result_region\":" + regionJson(pair.second) + "}"
                })
                append("],\n")
                append("  \"diagnostics\": {")
                append(diagnostics.entries.joinToString(",") { entry ->
                    "\"" + escapeJson(entry.key) + "\":\"" + escapeJson(entry.value) + "\""
                })
                append("}\n")
                append("}\n")
            }
            File(out, "bubble-control-" + direction + ".json").writeText(json, Charsets.UTF_8)
        }
    }

    private fun regionsJson(regions: List<PanelPageTypeRouter.Region>): String =
        regions.joinToString(prefix = "[", postfix = "]") { regionJson(it) }

    private fun regionJson(region: PanelPageTypeRouter.Region): String =
        "{\"left\":" + region.left + ",\"top\":" + region.top +
            ",\"right\":" + region.right + ",\"bottom\":" + region.bottom + "}"

    private fun escapeJson(value: String): String =
        value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n")

    private fun scaleBilinear(
        source: IntArray, sourceWidth: Int, sourceHeight: Int,
        targetWidth: Int, targetHeight: Int
    ): IntArray {
        val output = IntArray(targetWidth * targetHeight)
        val scaleX = sourceWidth.toDouble() / targetWidth
        val scaleY = sourceHeight.toDouble() / targetHeight
        for (y in 0 until targetHeight) {
            val sy = (y + 0.5) * scaleY - 0.5
            val yf = floor(sy).toInt()
            val y0 = yf.coerceIn(0, sourceHeight - 1)
            val y1 = (yf + 1).coerceIn(0, sourceHeight - 1)
            val fy = (sy - yf).coerceIn(0.0, 1.0)
            for (x in 0 until targetWidth) {
                val sx = (x + 0.5) * scaleX - 0.5
                val xf = floor(sx).toInt()
                val x0 = xf.coerceIn(0, sourceWidth - 1)
                val x1 = (xf + 1).coerceIn(0, sourceWidth - 1)
                val fx = (sx - xf).coerceIn(0.0, 1.0)
                val c00 = source[y0 * sourceWidth + x0]
                val c10 = source[y0 * sourceWidth + x1]
                val c01 = source[y1 * sourceWidth + x0]
                val c11 = source[y1 * sourceWidth + x1]
                output[y * targetWidth + x] =
                    (blend(c00, c10, c01, c11, 24, fx, fy) shl 24) or
                    (blend(c00, c10, c01, c11, 16, fx, fy) shl 16) or
                    (blend(c00, c10, c01, c11, 8, fx, fy) shl 8) or
                    blend(c00, c10, c01, c11, 0, fx, fy)
            }
        }
        return output
    }

    private fun blend(
        c00: Int, c10: Int, c01: Int, c11: Int,
        shift: Int, fx: Double, fy: Double
    ): Int {
        val a = ((c00 ushr shift) and 0xff).toDouble()
        val b = ((c10 ushr shift) and 0xff).toDouble()
        val c = ((c01 ushr shift) and 0xff).toDouble()
        val d = ((c11 ushr shift) and 0xff).toDouble()
        val top = a * (1.0 - fx) + b * fx
        val bottom = c * (1.0 - fx) + d * fx
        return (top * (1.0 - fy) + bottom * fy).roundToInt().coerceIn(0, 255)
    }
}
