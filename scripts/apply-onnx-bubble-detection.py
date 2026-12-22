#!/usr/bin/env python3
from pathlib import Path
root=Path(".")
src=root/"android-onnx/OnnxBubbleDetector.kt"
test=root/"android-onnx/OnnxBubbleDetectorGeometryTest.kt"
if not src.is_file() or not test.is_file():
    raise SystemExit("Missing Android ONNX detector source")
main=root/"app/src/main/java/com/xteink/tools/OnnxBubbleDetector.kt"
unit=root/"app/src/test/java/com/xteink/tools/OnnxBubbleDetectorGeometryTest.kt"
main.parent.mkdir(parents=True,exist_ok=True)
unit.parent.mkdir(parents=True,exist_ok=True)
main.write_text(src.read_text(encoding="utf-8"),encoding="utf-8")
unit.write_text(test.read_text(encoding="utf-8"),encoding="utf-8")
gradle=root/"app/build.gradle.kts"
text=gradle.read_text(encoding="utf-8")
dep='implementation("com.microsoft.onnxruntime:onnxruntime-android:1.20.0")'
if dep not in text:
    marker='    debugImplementation("androidx.compose.ui:ui-tooling")'
    if marker not in text: raise SystemExit("Gradle dependency insertion point not found")
    text=text.replace(marker,"    "+dep+"\\n"+marker)
    gradle.write_text(text,encoding="utf-8")
asset=root/"app/src/main/assets/models/detector-v4-s_int8.onnx"
if not asset.is_file() or asset.stat().st_size<10_000_000:
    raise SystemExit("ONNX model asset missing or smaller than expected")
print("Android ONNX detector installed; model asset verified.")
