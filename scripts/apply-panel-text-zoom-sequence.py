#!/usr/bin/env python3
"""Integrate ONNX text zoom frames into the actual Panel-by-Panel XTC/XTCH export."""
from pathlib import Path
import re

path = Path("app/src/main/java/com/xteink/tools/MainActivity.kt")
source = path.read_text(encoding="utf-8")

old = '''            val rtl = readingOrder.startsWith("Манга")
            val panels = mutableListOf<Bitmap>()
            images.forEach { page -> panels.addAll(detectPanels(page, rtl)) }
            writeBook(out, panels, mode, dither, "Fit / white margins")'''

new = '''            val rtl = readingOrder.startsWith("Манга")
            val outputFrames = mutableListOf<Bitmap>()
            val generatedZoomFrames = mutableListOf<Bitmap>()
            val detector = runCatching { OnnxBubbleDetector(ctx) }.getOrNull()
            try {
                images.forEach { page ->
                    val pagePanels = detectPanels(page, rtl)
                    pagePanels.forEach { panel ->
                        // Always keep the original panel first.
                        outputFrames.add(panel)
                        if (detector != null) {
                            val zooms = runCatching { createTextZoomFrames(detector, panel, rtl) }
                                .getOrDefault(emptyList())
                            generatedZoomFrames.addAll(zooms)
                            outputFrames.addAll(zooms)
                        }
                    }
                }
                // The repeated zoom frames are real book pages, not preview-only thumbnails.
                writeBook(out, outputFrames, mode, dither, "Fit / white margins")
            } finally {
                runCatching { detector?.close() }
                generatedZoomFrames.forEach { runCatching { it.recycle() } }
            }'''

if source.count(old) != 1:
    raise SystemExit(f"Expected one Panel-by-Panel export block, found {source.count(old)}")
source = source.replace(old, new, 1)

helper_anchor = "    fun compress(ctx: Context, uri: Uri, out: OutputStream) {"
helper = '''    private fun createTextZoomFrames(
        detector: OnnxBubbleDetector,
        panel: Bitmap,
        rtl: Boolean
    ): List<Bitmap> {
        val analysis = detector.detect(panel, 480, 800, minReadableGlyphPx = 11f, includeFreeText = true)
        val candidates = mutableListOf<OnnxBubbleDetector.Rect>()
        analysis.bubbles.filter { it.needsZoom }.forEach { candidates.add(it.rect) }
        analysis.freeText.filter { it.score >= 0.55f }.forEach { candidates.add(it.rect) }

        val ordered = candidates
            .distinctBy { listOf(it.left, it.top, it.right, it.bottom) }
            .sortedWith(compareBy<OnnxBubbleDetector.Rect> { it.top }
                .thenBy { if (rtl) -it.left else it.left })

        return ordered.take(8).mapNotNull { rect ->
            // Preserve the whole bubble plus a margin of surrounding panel artwork.
            val centerX = (rect.left + rect.right) / 2f
            val centerY = (rect.top + rect.bottom) / 2f
            val desiredHeight = maxOf(rect.height * 2.0f, rect.width / 0.60f)
            val desiredWidth = desiredHeight * 0.60f
            val cropWidth = desiredWidth.coerceAtMost(panel.width.toFloat()).toInt().coerceAtLeast(2)
            val cropHeight = desiredHeight.coerceAtMost(panel.height.toFloat()).toInt().coerceAtLeast(2)
            val left = (centerX - cropWidth / 2f).toInt().coerceIn(0, panel.width - cropWidth)
            val top = (centerY - cropHeight / 2f).toInt().coerceIn(0, panel.height - cropHeight)
            if (cropWidth < 2 || cropHeight < 2) null
            else Bitmap.createBitmap(panel, left, top, cropWidth, cropHeight)
        }
    }

'''
if source.count(helper_anchor) != 1:
    raise SystemExit("Could not uniquely locate XteinkConverter.compress() insertion point")
source = source.replace(helper_anchor, helper + helper_anchor, 1)

path.write_text(source, encoding="utf-8")
print("Integrated ONNX bubble/text zoom repeats into the exported Panel-by-Panel page sequence.")
