#!/usr/bin/env python3
from pathlib import Path

root = Path(".")
source_dir = root / "experimental-detectors"
target_dir = root / "app/src/main/java/com/xteink/tools"
test_dir = root / "app/src/test/java/com/xteink/tools"
target_dir.mkdir(parents=True, exist_ok=True)
test_dir.mkdir(parents=True, exist_ok=True)

sources = [
    "PanelPageTypeRouter.kt",
    "PanelRouterTrace.kt",
    "PanelDetectionTopologyContactEngine.kt",
    "PanelDetectionThreeBandEngine.kt",
    "PanelDetectionRowLocalEngine.kt",
    "PanelDetectionHybridTopologyEngine.kt",
    "PanelDetectionLocalZoneEngine.kt",
    "PanelDetectionQualityEvaluator.kt",
    "PanelDetectionAmbiguityEvaluator.kt",
    "PanelDetectionCandidateSelector.kt",
    "PanelDetectionCoverageGuard.kt",
    "PanelDetectionHorizontalBandMerge.kt",
    "PanelDetectionQuadrilateralEngine.kt",
    "ScreenRatioHorizontalFallback.kt",
]
for name in sources:
    source = source_dir / name
    if not source.is_file():
        raise SystemExit(f"Missing experimental detector source: {source}")
    (target_dir / name).write_text(source.read_text(encoding="utf-8"), encoding="utf-8")

# Route the app's existing bitmap pipeline through the experimental page-type router.
main = target_dir / "MainActivity.kt"
source = main.read_text(encoding="utf-8")
fn = source.find("    private fun detectPanels(")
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

        val regions = PanelPageTypeRouter.detect(width, height, pixels, rtl).regions
        if (regions.size <= 1) return listOf(src)

        val result = mutableListOf<Bitmap>()
        for (region in regions) {
            val left = (region.left.toFloat() / width * src.width).toInt().coerceIn(0, src.width - 1)
            val top = (region.top.toFloat() / height * src.height).toInt().coerceIn(0, src.height - 1)
            val right = (region.right.toFloat() / width * src.width).toInt().coerceIn(left + 1, src.width)
            val bottom = (region.bottom.toFloat() / height * src.height).toInt().coerceIn(top + 1, src.height)
            // The current app cropper is rectangular; polygon bounds are used for now.
            result.add(Bitmap.createBitmap(src, left, top, right - left, bottom - top))
        }
        return if (result.size > 1) result else listOf(src)
    }"""
source = source[:fn] + replacement + source[end:]
main.write_text(source, encoding="utf-8")

test_source = source_dir / "PanelPageTypeRouterSmokeTest.kt"
if not test_source.is_file():
    raise SystemExit(f"Missing router smoke test: {test_source}")
(test_dir / "PanelPageTypeRouterSmokeTest.kt").write_text(
    test_source.read_text(encoding="utf-8"), encoding="utf-8"
)

trace_test = source_dir / "PanelRouterTraceSmokeTest.kt"
if not trace_test.is_file():
    raise SystemExit(f"Missing router trace smoke test: {trace_test}")
(test_dir / "PanelRouterTraceSmokeTest.kt").write_text(
    trace_test.read_text(encoding="utf-8"), encoding="utf-8"
)

fixture_test = source_dir / "PanelRouterTraceFixtureTest.kt"
if not fixture_test.is_file():
    raise SystemExit(f"Missing router trace fixture test: {fixture_test}")
(test_dir / "PanelRouterTraceFixtureTest.kt").write_text(
    fixture_test.read_text(encoding="utf-8"), encoding="utf-8"
)

selector_test = source_dir / "PanelDetectionCandidateSelectorSmokeTest.kt"
if not selector_test.is_file():
    raise SystemExit(f"Missing candidate selector smoke test: {selector_test}")
(test_dir / "PanelDetectionCandidateSelectorSmokeTest.kt").write_text(
    selector_test.read_text(encoding="utf-8"), encoding="utf-8"
)

gradle = root / "app/build.gradle.kts"
g = gradle.read_text(encoding="utf-8")
if 'testImplementation("junit:junit:4.13.2")' not in g:
    marker = '    debugImplementation("androidx.compose.ui:ui-tooling")'
    if marker not in g:
        raise SystemExit("Could not locate Gradle dependency insertion point")
    g = g.replace(marker, '    testImplementation("junit:junit:4.13.2")\n' + marker)
    gradle.write_text(g, encoding="utf-8")

print("Experimental page-type router and smoke test installed.")
