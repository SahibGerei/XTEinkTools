# XTEink Tools for Android — 0.1.0-alpha

Android Studio project targeting Android 17 / API 37. This is an independent Android adaptation of the MIT-licensed `srokl/cbz2xtc` project.

## Included in this alpha
- CBZ import, image extraction, landscape split (RTL/LTR), simple overlapping long-strip slicing.
- PDF page rasterization via Android `PdfRenderer`.
- Batch image conversion.
- Video frame extraction via `MediaMetadataRetriever`.
- HTTPS page capture entry point (WebView-based; currently a viewport capture, not Playwright full-page crawling).
- XTC/XTCH container writer, XTG/XTH page payloads, 1-bit BMP export, and XTCZ/XTZ4 LZ4 block compression.
- Experimental gutter-based panel segmentation (heuristic; not the source YOLO/OpenCV pipeline).
- Basic Floyd-Steinberg, Atkinson and Stucki-like error diffusion; no-dither mode.

## Important limitations of this alpha
- The original OpenCV contour-based and YOLO panel detector is not ported. `Panel-by-panel` uses a basic white-gutter heuristic and will miss panels without clear gutters; the supplied `.pt` model is not used.
- Web mode currently captures a viewport only. Playwright's full-page capture, dynamic chapter crawling, cookies, mobile/desktop emulation and parallel links are not ported.
- Advanced original dithering methods (Ostromoukhov, Zhoufang, stochastic, contrast-aware), chapter/bookmark metadata, original advanced splitting and PDF Poppler path are not yet ported.
- The Android XTC writer follows the repository's visible v1.0 layout and XTG/XTH payload structures; validate on a real XTEink X4 before relying on the files. The 1-bit XTG packing order should be checked against device firmware/reference fixtures.
- Android API 37 / Android 17 SDK availability depends on the installed Android SDK channel. CI uses the requested API level; it may need adjustment if the SDK package is not yet published by Google.

## Build
Open in Android Studio with JDK 17 and Android SDK Platform 37, then run `:app:assembleDebug`.

The GitHub Actions workflow builds a debug APK on push / manual dispatch. This environment did not contain Android SDK/Gradle, so no APK is claimed as built here.

## License
Original project license: MIT. Copyright (c) 2026 srokl. This port includes a notice and attribution; see `LICENSE`.
