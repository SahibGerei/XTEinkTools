# Xteink CBZ & CBR converter

**Languages:** [Русский](README.ru.md) | English | [简体中文](README.zh-CN.md)

[![Android build](https://github.com/SahibGerei/XTEinkTools/actions/workflows/android-ai-studio.yml/badge.svg)](https://github.com/SahibGerei/XTEinkTools/actions/workflows/android-ai-studio.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](LICENSE)

An independent Android app for preparing comic archives for **Xteink e-readers**. It converts CBZ/CBR comics into device-ready XTC/XTCH files and includes page preview, panel-by-panel reading, text/bubble analysis and batch conversion.

> This is an independent community project. It is not affiliated with, endorsed by, or an official application of Xteink.

## Features

- **CBZ and CBR:** open comic archives through the app, Android file picker or supported Android share/open intents.
- **XTC and XTCH output:** create files for compatible Xteink readers.
- **Device profiles:**
  - Xteink X3 — 528 × 792
  - Xteink X4 — 480 × 800
  - Xteink X4 Pro — 480 × 800
- **Page preview:** inspect comic pages and adjust the view before conversion.
- **Panel-by-Panel:** detect page panels and arrange them in comic (LTR) or manga (RTL) reading order.
- **Automatic bubble/text enlargement:** detect speech bubbles and text areas within panels and add contextual full-panel zoom views to the reading sequence. The original panel remains visible as a dimmed background; the app does not OCR or transcribe dialogue.
- **Orientation controls:** portrait or landscape output, optional rotation and portrait-cover handling.
- **Batch conversion:** process multiple comic archives in one task.
- **Offline detection:** the bubble/text detector runs on-device using the bundled ONNX model; no model download is required at runtime.
- **App preferences:** Russian, English and Simplified Chinese interface, with theme options.

Detection is image-based. Unusual gutters, overlapping artwork, borderless panels and complex page layouts can affect the result. Review the preview and test output on the target reader before converting a large collection.

## Download and installation

Open the [GitHub Actions](https://github.com/SahibGerei/XTEinkTools/actions/workflows/android-ai-studio.yml) page and select a successful **Android AI Studio branch** run. Download an APK from its **Artifacts** section:

- **XTEinkTools-debug-apk** — debug build for testing.
- **XTEinkTools-release-unsigned-apk** — unsigned release-variant build for verification; it is not signed for normal distribution.

A signed APK is not currently published by this workflow. See [RELEASING.md](RELEASING.md) for the current release process and limitations.

**Compatibility:** Android 8.0 (API 26) or newer. The app is designed for Xteink e-readers; verify output on your exact reader model and firmware.

## How to use

### Convert a comic

1. Open the app and choose the required conversion workflow.
2. Select a `.cbz` or `.cbr` archive.
3. Review the page preview and available layout settings.
4. Select the output format and device profile.
5. Start conversion. Review the generated XTC/XTCH file on your reader.

### Panel-by-Panel

Panel-by-Panel separates detected comic panels into reading frames. Choose the direction that matches the source:

- **LTR** — left to right, commonly used for western comics.
- **RTL** — right to left, commonly used for Japanese manga.

When text/bubble detection is available, contextual zoom views are generated as part of the Panel-by-Panel sequence. These views retain the full panel as context rather than exporting isolated bubble crops as separate pages.

### Batch conversion

Select multiple CBZ/CBR files or a folder, configure the output format and conversion settings, then start the batch task. Check the resulting files and their reading order before transferring them to the reader.

## Building from source

This branch contains the native Android Studio project directly; it does not use the legacy `project-source.tar.gz` plus patch workflow.

### Requirements

- JDK 21 (the CI workflow uses Eclipse Temurin 21).
- Android SDK Platform 36.
- Android SDK Build-Tools 36.0.0.
- Gradle 8.13.

### Local build

From the repository root:

```bash
gradle --no-daemon :app:testDebugUnitTest
gradle --no-daemon :app:assembleDebug :app:assembleRelease
```

The app uses Android Gradle configuration in `app/build.gradle.kts`. The bundled bubble/text model is located at `app/src/main/assets/models/detector-v4-s_int8.onnx`.

### GitHub Actions

The **Android AI Studio branch** workflow runs on pushes to its configured development branches and can also be started manually from the Actions page. It:

1. Checks out the native Android project.
2. Sets up JDK 21 and Android SDK Platform 36 / Build-Tools 36.0.0.
3. Verifies the bundled ONNX model's expected size and SHA-256.
4. Runs unit tests.
5. Builds debug and release-variant APKs and uploads them as workflow artifacts.

The release-variant APK produced by the current workflow is **unsigned**. CI success confirms that the configured tests and builds pass; it does not replace testing the generated file on a physical Xteink device.

## Project structure

- `app/src/main/` — Android application source and resources.
- `app/src/main/assets/models/` — bundled ONNX bubble/text detector.
- `app/src/test/` — unit and smoke tests.
- `.github/workflows/android-ai-studio.yml` — native Android CI workflow.
- `RELEASING.md` — build artifact, signing and release notes.
- `CHANGELOG.md` — notable project changes.

## Acknowledgements

This Android project builds on the original work by **[srokl](https://github.com/srokl)**:

- **[cbz2xtc](https://github.com/srokl/cbz2xtc)** — the original XTC/XTCH conversion project and the foundation for this port.

A sincere thank-you to srokl for creating and sharing the original project. This Android adaptation retains attribution to the upstream work.

The original project is distributed under the MIT License. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Contributing

Bug reports, reproducible examples and pull requests are welcome. When reporting a problem, include:

- reader model and firmware, if relevant;
- Android version and app version;
- input archive type (CBZ or CBR);
- selected output format and conversion options;
- a short description of the expected and actual result.

Please do not upload copyrighted comic archives. A small self-created test archive or a description of the page layout is usually enough.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

The upstream conversion code is provided under the MIT License by its original author. This repository includes and adapts that work; preserve the copyright and license notices when redistributing. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

---

*Русский интерфейс приложения доступен в настройках.*
