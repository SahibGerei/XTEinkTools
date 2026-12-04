#!/usr/bin/env python3
from pathlib import Path
import re

root = Path(".")
main = root / "app/src/main/java/com/xteink/tools/MainActivity.kt"
source = main.read_text(encoding="utf-8")

start = source.find("    private data class PanelRegion(")
if start < 0:
    raise SystemExit("Could not locate the old PanelRegion detector")

# Find the complete detectPanels function using balanced braces.
fn = source.find("    private fun detectPanels(", start)
if fn < 0:
    raise SystemExit("Could not locate detectPanels")
brace = source.find("{", fn)
depth = 0
end = None
for i in range(brace, len(source)):
    if source[i] == "{":
        depth += 1
    elif source[i] == "}":
        depth -= 1
        if depth == 0:
            end = i + 1
            break
if end is None:
    raise SystemExit("Unbalanced detectPanels function")

replacement = r"""    private fun detectPanels(src: Bitmap, rtl: Boolean): List<Bitmap> {
        if (src.width < 120 || src.height < 120) return listOf(src)
        val sample = Bitmap.createScaledBitmap(src, min(src.width, 900), min(src.height, 1600), true)
        val width = sample.width
        val height = sample.height
        val pixels = IntArray(width * height)
        sample.getPixels(pixels, 0, width, 0, 0, width, height)
        if (sample !== src && !sample.isRecycled) sample.recycle()

        val regions = PanelDetectionEngine.detect(width, height, pixels, rtl)
        if (regions.size <= 1) return listOf(src)

        val result = mutableListOf<Bitmap>()
        for (region in regions) {
            val left = (region.left.toFloat() / width * src.width).toInt().coerceIn(0, src.width - 1)
            val top = (region.top.toFloat() / height * src.height).toInt().coerceIn(0, src.height - 1)
            val right = (region.right.toFloat() / width * src.width).toInt().coerceIn(left + 1, src.width)
            val bottom = (region.bottom.toFloat() / height * src.height).toInt().coerceIn(top + 1, src.height)
            result.add(Bitmap.createBitmap(src, left, top, right - left, bottom - top))
        }
        return if (result.size > 1) result else listOf(src)
    }"""
source = source[:start] + replacement + source[end:]
main.write_text(source, encoding="utf-8")

engine_src = root / "hybrid/PanelDetectionEngine.kt"
test_src = root / "hybrid/PanelDetectionEngineTest.kt"
target = root / "app/src/main/java/com/xteink/tools/PanelDetectionEngine.kt"
test_target = root / "app/src/test/java/com/xteink/tools/PanelDetectionEngineTest.kt"
target.parent.mkdir(parents=True, exist_ok=True)
test_target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(engine_src.read_text(encoding="utf-8"), encoding="utf-8")
test_target.write_text(test_src.read_text(encoding="utf-8"), encoding="utf-8")

gradle = root / "app/build.gradle.kts"
g = gradle.read_text(encoding="utf-8")
if 'testImplementation("junit:junit:4.13.2")' not in g:
    marker = '    debugImplementation("androidx.compose.ui:ui-tooling")'
    if marker not in g:
        raise SystemExit("Could not locate Gradle dependency insertion point")
    g = g.replace(marker, '    testImplementation("junit:junit:4.13.2")\n' + marker)
    gradle.write_text(g, encoding="utf-8")

print("Hybrid panel detection engine and unit tests installed.")
