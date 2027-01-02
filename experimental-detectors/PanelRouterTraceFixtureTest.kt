package com.xteink.tools

import org.junit.Assert.assertTrue
import org.junit.Assume.assumeNotNull
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.floor
import kotlin.math.roundToInt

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

            val sourcePixels = IntArray(width * height) { index ->
                val offset = 8 + index * 4
                val red = bytes[offset].toInt() and 0xff
                val green = bytes[offset + 1].toInt() and 0xff
                val blue = bytes[offset + 2].toInt() and 0xff
                val alpha = bytes[offset + 3].toInt() and 0xff
                (alpha shl 24) or (red shl 16) or (green shl 8) or blue
            }

            // Match MainActivity.detectPanels sample bounds before invoking the router.
            val sampleWidth = minOf(width, 900)
            val sampleHeight = minOf(height, 1600)
            val pixels = if (sampleWidth == width && sampleHeight == height) sourcePixels
                else scaleBilinear(sourcePixels, width, height, sampleWidth, sampleHeight)

            for (rtl in listOf(false, true)) {
                val direction = if (rtl) "RTL" else "LTR"
                val recorder = PanelRouterTraceRecorder(
                    runId = "A-" + fixtureId + "-" + direction,
                    fixtureId = fixtureId,
                    variant = "A",
                    runtimePath = "android-mainactivity-sample-size-router-harness",
                    readingDirection = direction,
                    width = sampleWidth,
                    height = sampleHeight
                )
                val result = PanelPageTypeRouter.detect(sampleWidth, sampleHeight, pixels, rtl, recorder)
                assertTrue("router returned no regions for " + fixtureId, result.regions.isNotEmpty())
                result.regions.forEach { region ->
                    assertTrue(region.left >= 0 && region.top >= 0)
                    assertTrue(region.right <= sampleWidth && region.bottom <= sampleHeight)
                    assertTrue(region.right > region.left && region.bottom > region.top)
                }

                val traceFile = File(output, fixtureId + "-" + direction.lowercase() + ".json")
                traceFile.writeText(recorder.toJson(), Charsets.UTF_8)
                assertTrue("trace file is empty: " + traceFile, traceFile.length() > 0L)
            }
        }
    }

    @Test fun writesCustomOrderCounterfactualEngineCandidates() {
        val fixtureDir = System.getenv("XTEINK_ROUTER_FIXTURE_DIR")
        val outputDir = System.getenv("XTEINK_ROUTER_TRACE_OUTPUT_DIR")
        assumeNotNull("CI must provide the private regression fixture directory", fixtureDir)
        assumeNotNull("CI must provide a trace output directory", outputDir)

        val source = File(fixtureDir!!, "custom-order-1684348802.rgba")
        val bytes = source.readBytes()
        assertTrue("fixture data is truncated: " + source, bytes.size >= 8)
        val header = ByteBuffer.wrap(bytes, 0, 8).order(ByteOrder.LITTLE_ENDIAN)
        val width = header.int
        val height = header.int
        assertTrue("invalid fixture dimensions", width > 0 && height > 0)
        assertTrue("fixture RGBA payload has an invalid size",
            bytes.size.toLong() == 8L + width.toLong() * height.toLong() * 4L)

        val sourcePixels = IntArray(width * height) { index ->
            val offset = 8 + index * 4
            val red = bytes[offset].toInt() and 0xff
            val green = bytes[offset + 1].toInt() and 0xff
            val blue = bytes[offset + 2].toInt() and 0xff
            val alpha = bytes[offset + 3].toInt() and 0xff
            (alpha shl 24) or (red shl 16) or (green shl 8) or blue
        }
        val sampleWidth = minOf(width, 900)
        val sampleHeight = minOf(height, 1600)
        val pixels = if (sampleWidth == width && sampleHeight == height) sourcePixels
            else scaleBilinear(sourcePixels, width, height, sampleWidth, sampleHeight)

        val counterfactualDir = File(outputDir!!, "counterfactual")
        assertTrue("counterfactual output directory must be creatable",
            counterfactualDir.mkdirs() || counterfactualDir.isDirectory)

        for (rtl in listOf(false, true)) {
            val direction = if (rtl) "rtl" else "ltr"
            val classification = PanelPageTypeClassifier.classify(sampleWidth, sampleHeight, pixels)
            val baseline = PanelPageTypeRouter.detect(sampleWidth, sampleHeight, pixels, rtl)

            // Invoke only the three candidate families skipped by the recorded
            // REGULAR_GRID route. These calls are diagnostic and do not feed back
            // into the router or change its selected result.
            val hybrid = PanelDetectionHybridTopologyEngine.detect(
                sampleWidth, sampleHeight, pixels, rtl
            ).map { PanelPageTypeRouter.Region(it.left, it.top, it.right, it.bottom) }
            val threeBand = PanelDetectionThreeBandEngine.detect(
                sampleWidth, sampleHeight, pixels, rtl
            )?.map { PanelPageTypeRouter.Region(it.left, it.top, it.right, it.bottom) } ?: emptyList()
            val localZone = PanelDetectionLocalZoneEngine.detect(
                sampleWidth, sampleHeight, pixels, rtl
            ) ?: emptyList()

            fun candidateJson(name: String, regions: List<PanelPageTypeRouter.Region>): String {
                val quality = PanelDetectionQualityEvaluator.assess(
                    sampleWidth, sampleHeight, pixels, regions
                )
                val regionJson = regions.joinToString(",") { region ->
                    """{"left":${region.left},"top":${region.top},"right":${region.right},"bottom":${region.bottom}}"""
                }
                val reasons = quality.reasons.joinToString(",") {
                    "\"" + it.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
                }
                return "\"$name\":{\"region_count\":${regions.size},\"regions\":[${regionJson}],\"quality\":{\"score\":${quality.score},\"accepted\":${quality.accepted},\"coverage\":${quality.coverage},\"boundary_continuity\":${quality.boundaryContinuity},\"internal_boundary_continuity\":${quality.internalBoundaryContinuity},\"reasons\":[${reasons}]}}"
            }

            val features = classification.features
            val json = """
                {
                  "schema_version": "router-counterfactual.v1",
                  "fixture_id": "custom-order-1684348802",
                  "width": $sampleWidth,
                  "height": $sampleHeight,
                  "reading_direction": "$direction",
                  "classifier": {
                    "page_type": "${classification.type.name}",
                    "horizontal_gutters": ${features.horizontalGutters},
                    "vertical_gutters": ${features.verticalGutters},
                    "coherent_horizontal_lines": ${features.coherentHorizontalLines},
                    "coherent_vertical_lines": ${features.coherentVerticalLines},
                    "coherent_diagonal_lines": ${features.coherentDiagonalLines},
                    "longest_diagonal_fraction": ${features.longestDiagonalFraction},
                    "confidence": ${features.confidence}
                  },
                  "baseline": {
                    "source": "${baseline.detector}",
                    "region_count": ${baseline.regions.size},
                    "regions": [${baseline.regions.joinToString(",") { r ->
                        """{"left":${r.left},"top":${r.top},"right":${r.right},"bottom":${r.bottom}}"""
                    }}]
                  },
                  "counterfactual_candidates": {
                    ${candidateJson("hybrid_topology", hybrid)},
                    ${candidateJson("three_band", threeBand)},
                    ${candidateJson("local_zone", localZone)}
                  },
                  "note": "Counterfactual engines were invoked independently; outputs did not alter the baseline router result."
                }
            """.trimIndent()
            val file = File(counterfactualDir, "custom-order-$direction.json")
            file.writeText(json, Charsets.UTF_8)
            assertTrue("counterfactual trace is empty: " + file, file.length() > 0L)
        }
    }

    @Test fun writesTopologyContactStageTracesForCustomOrderAndControl() {
        val fixtureDir = System.getenv("XTEINK_ROUTER_FIXTURE_DIR")
        val outputDir = System.getenv("XTEINK_ROUTER_TRACE_OUTPUT_DIR")
        assumeNotNull("CI must provide the private regression fixture directory", fixtureDir)
        assumeNotNull("CI must provide a trace output directory", outputDir)
        val out = File(outputDir!!, "topology-contact")
        assertTrue("topology trace directory must be creatable", out.mkdirs() || out.isDirectory)
        val fixtures = listOf("custom-order-1684348802", "M7_Bleach_Ch278_06")
        for (fixtureId in fixtures) {
            val bytes = File(fixtureDir!!, fixtureId + ".rgba").readBytes()
            assertTrue("fixture data is truncated: " + fixtureId, bytes.size >= 8)
            val header = ByteBuffer.wrap(bytes, 0, 8).order(ByteOrder.LITTLE_ENDIAN)
            val width = header.int
            val height = header.int
            assertTrue("invalid fixture dimensions", width > 0 && height > 0)
            assertTrue("fixture RGBA payload has an invalid size", bytes.size.toLong() == 8L + width.toLong() * height.toLong() * 4L)
            val sourcePixels = IntArray(width * height) { index ->
                val offset = 8 + index * 4
                val red = bytes[offset].toInt() and 0xff
                val green = bytes[offset + 1].toInt() and 0xff
                val blue = bytes[offset + 2].toInt() and 0xff
                val alpha = bytes[offset + 3].toInt() and 0xff
                (alpha shl 24) or (red shl 16) or (green shl 8) or blue
            }
            val sampleWidth = minOf(width, 900)
            val sampleHeight = minOf(height, 1600)
            val pixels = if (sampleWidth == width && sampleHeight == height) sourcePixels
                else scaleBilinear(sourcePixels, width, height, sampleWidth, sampleHeight)
            for (rtl in listOf(false, true)) {
                val direction = if (rtl) "rtl" else "ltr"
                val events = mutableListOf<String>()
                val maskDir = File(out, "masks")
                assertTrue("mask output directory must be creatable", maskDir.mkdirs() || maskDir.isDirectory)
                val traceSink = object : PanelDetectionTopologyContactEngine.TraceSink {
                    override fun record(stage: String, payloadJson: String) {
                        events += "{\"stage\":\"" + stage + "\",\"data\":" + payloadJson + "}"
                    }
                    override fun recordBinary(name: String, bytes: ByteArray) {
                        // LTR and RTL use the same barrier mask; retain one copy per fixture.
                        if (!rtl) {
                            val maskFile = File(maskDir, fixtureId + "-barriers.png")
                            maskFile.writeBytes(bytes)
                            events += "{\"stage\":\"barrier_mask_export\",\"data\":{\"file\":\"" +
                                maskFile.name + "\",\"format\":\"png-grayscale-8bit\",\"barriers\":\"black\",\"background\":\"white\"}}"
                        }
                    }
                }
                val result = PanelDetectionTopologyContactEngine.detect(
                    sampleWidth, sampleHeight, pixels, rtl, traceSink
                )
                val finalRegions = result.joinToString(",") { region ->
                    "{\"left\":${region.left},\"top\":${region.top},\"right\":${region.right},\"bottom\":${region.bottom}}"
                }
                val json = "{\"schema_version\":\"topology-contact-stage-trace.v1\",\"fixture_id\":\"" + fixtureId +
                    "\",\"width\":" + sampleWidth + ",\"height\":" + sampleHeight +
                    ",\"reading_direction\":\"" + direction + "\",\"final_regions\":[" + finalRegions +
                    "],\"events\":[" + events.joinToString(",") + "]}"
                val file = File(out, fixtureId + "-" + direction + ".json")
                file.writeText(json, Charsets.UTF_8)
                assertTrue("topology stage trace is empty: " + file, file.length() > 0L)
            }
        }
    }
    /**
     * Regression guard for the three source components that form the lower-left
     * merged region on custom-order-1684348802.
     *
     * Code: SahibGerei/XTEinkTools @ diagnostics/router-trace-v1.1
     * Fixture data: SahibGerei/XTEinkTools-test-data @ experiment/topology-gate-ab-runner
     * Fixture snapshot: 6f91caccbc1c84eaf3eb77775bceb37fc159f972
     * The fixture branch is kept separate; no dataset is copied into this repository.
     */
    @Test fun assertsCustomOrderFragmentMergeLineage() {
        val fixtureDir = System.getenv("XTEINK_ROUTER_FIXTURE_DIR")
        assumeNotNull("CI must provide XTEINK_ROUTER_FIXTURE_DIR for custom-order-1684348802", fixtureDir)
        val fixture = File(fixtureDir!!, "custom-order-1684348802.rgba")
        assertTrue(
            "Missing required fixture custom-order-1684348802.rgba in XTEINK_ROUTER_FIXTURE_DIR " +
                "(expected from XTEinkTools-test-data branch experiment/topology-gate-ab-runner)",
            fixture.isFile
        )
        val bytes = fixture.readBytes()
        assertTrue("fixture data is truncated: " + fixture, bytes.size >= 8)
        val header = ByteBuffer.wrap(bytes, 0, 8).order(ByteOrder.LITTLE_ENDIAN)
        val width = header.int
        val height = header.int
        assertTrue("invalid fixture dimensions: " + fixture, width > 0 && height > 0)
        assertTrue(
            "fixture RGBA payload has an invalid size: " + fixture,
            bytes.size.toLong() == 8L + width.toLong() * height.toLong() * 4L
        )

        val sourcePixels = IntArray(width * height) { index ->
            val offset = 8 + index * 4
            val red = bytes[offset].toInt() and 0xff
            val green = bytes[offset + 1].toInt() and 0xff
            val blue = bytes[offset + 2].toInt() and 0xff
            val alpha = bytes[offset + 3].toInt() and 0xff
            (alpha shl 24) or (red shl 16) or (green shl 8) or blue
        }
        val sampleWidth = minOf(width, 900)
        val sampleHeight = minOf(height, 1600)
        val pixels = if (sampleWidth == width && sampleHeight == height) sourcePixels
            else scaleBilinear(sourcePixels, width, height, sampleWidth, sampleHeight)

        val expectedSources = setOf("source-5", "source-7", "source-8")
        val expectedBox = listOf(100, 623, 409, 1254)
        val regionPattern = Regex(
            """\{"region_id":"[^"]+","source_region_ids":\[([^\]]*)\],"bbox":\{"left":(\d+),"top":(\d+),"right":(\d+),"bottom":(\d+)\}\}"""
        )

        for (rtl in listOf(false, true)) {
            val direction = if (rtl) "RTL" else "LTR"
            val lineagePayloads = mutableListOf<String>()
            val traceSink = object : PanelDetectionTopologyContactEngine.TraceSink {
                override fun record(stage: String, payloadJson: String) {
                    if (stage == "fragment_merge_lineage_final") lineagePayloads += payloadJson
                }
            }
            PanelDetectionTopologyContactEngine.detect(
                sampleWidth, sampleHeight, pixels, rtl, traceSink
            )
            assertTrue(
                "fragment_merge_lineage_final missing for custom-order-1684348802 ($direction)",
                lineagePayloads.size == 1
            )

            val matching = regionPattern.findAll(lineagePayloads.single()).firstOrNull { match ->
                (2..5).map { match.groupValues[it].toInt() } == expectedBox
            }
            assertTrue(
                "Expected merged bbox $expectedBox not found in final lineage ($direction)",
                matching != null
            )
            val actualSources = matching!!.groupValues[1]
                .split(",")
                .map { it.trim().removeSurrounding("\"") }
                .filter { it.isNotEmpty() }
                .toSet()
            assertTrue(
                "Lineage for bbox $expectedBox was $actualSources, expected exactly $expectedSources ($direction)",
                actualSources == expectedSources
            )
        }
    }

    private fun scaleBilinear(
        source: IntArray,
        sourceWidth: Int,
        sourceHeight: Int,
        targetWidth: Int,
        targetHeight: Int
    ): IntArray {
        val output = IntArray(targetWidth * targetHeight)
        val scaleX = sourceWidth.toDouble() / targetWidth
        val scaleY = sourceHeight.toDouble() / targetHeight

        for (y in 0 until targetHeight) {
            val sy = (y + 0.5) * scaleY - 0.5
            val yFloor = floor(sy).toInt()
            val y0 = yFloor.coerceIn(0, sourceHeight - 1)
            val y1 = (yFloor + 1).coerceIn(0, sourceHeight - 1)
            val fy = (sy - yFloor).coerceIn(0.0, 1.0)

            for (x in 0 until targetWidth) {
                val sx = (x + 0.5) * scaleX - 0.5
                val xFloor = floor(sx).toInt()
                val x0 = xFloor.coerceIn(0, sourceWidth - 1)
                val x1 = (xFloor + 1).coerceIn(0, sourceWidth - 1)
                val fx = (sx - xFloor).coerceIn(0.0, 1.0)

                val c00 = source[y0 * sourceWidth + x0]
                val c10 = source[y0 * sourceWidth + x1]
                val c01 = source[y1 * sourceWidth + x0]
                val c11 = source[y1 * sourceWidth + x1]

                output[y * targetWidth + x] =
                    (blendChannel(c00, c10, c01, c11, 24, fx, fy) shl 24) or
                    (blendChannel(c00, c10, c01, c11, 16, fx, fy) shl 16) or
                    (blendChannel(c00, c10, c01, c11, 8, fx, fy) shl 8) or
                    blendChannel(c00, c10, c01, c11, 0, fx, fy)
            }
        }
        return output
    }

    private fun blendChannel(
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
