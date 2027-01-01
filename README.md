# Xteink CBZ & CBR converter

**Languages:** [Русский](README.ru.md) | English | [简体中文](README.zh-CN.md)

[![Android build](https://github.com/SahibGerei/XTEinkTools/actions/workflows/android.yml/badge.svg)](https://github.com/SahibGerei/XTEinkTools/actions/workflows/android.yml)
[![Latest release](https://img.shields.io/github/v/release/SahibGerei/XTEinkTools?display_name=tag)](https://github.com/SahibGerei/XTEinkTools/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](LICENSE)

An Android app for preparing comic archives and images for **Xteink e-readers**. It converts CBZ/CBR comics into device-ready XTC/XTCH files, with preview, page layout controls and batch processing.

> This is an independent community project. It is not affiliated with, endorsed by, or an official application of Xteink.

## Features

- **CBZ and CBR:** open comic archives from the device, file picker or Android share/open intents.
- **XTC and XTCH output:** prepare monochrome and grayscale files for compatible Xteink readers.
- **Micro eReader profiles:** Xteink X3 (528 × 792), X4 (480 × 800), X4 Pro (480 × 800), X4 Ultra (688 × 1144), Boox Picco (480 × 800), Metalio E Ink 4 (480 × 800), Metalio E Ink 4 Plus (684 × 1216) and Eegoread A4 (552 × 768).
- **Custom resolution:** enter width and height from 200 to 5000 px; the values are saved in app preferences.
- Non-Xteink profiles set output dimensions only and do not guarantee XTC/XTCH compatibility with those readers.
- **Preview and image positioning:** inspect comic pages, zoom and pan images before conversion.
- **Panel-by-Panel:** automatically analyse comic and manga pages and split detected panels into individual reading frames, with configurable reading direction (LTR / RTL).
- **Automatic bubble and text enlargement:** offline ONNX detection adds up to 10 speech-bubble views and up to 3 separate text/SFX views per panel (13 views maximum). Each zoom keeps the complete panel visible as a dimmed context and enlarges one target in place. This feature is enabled by default in Panel-by-Panel mode; it detects regions but does not OCR or transcribe dialogue.
- **Bubble and text analysis:** offline ONNX detection of speech bubbles, text areas and SFX, with estimated readability for Xteink screens. It detects regions; it does not perform OCR or transcribe dialogue.
- **Orientation controls:** portrait or landscape output, optional clockwise rotation and portrait cover handling.
- **Batch conversion:** process several archives or a folder of comics, choose output format and conversion options, and monitor progress.
- **Automatic output folder:** converted files are saved in an `XTEink` subfolder.
- **App preferences:** Russian, English and Simplified Chinese interface; system, light and dark themes.

Some conversion options depend on the source page layout and the selected reader profile. Always review the preview before converting a large collection.

## Other platforms

- **Android APK:** [Download the signed v0.2.2-alpha APK](https://github.com/SahibGerei/XTEinkTools/releases/download/v0.2.2-alpha/Xteink-CBZ-CBR-converter-0.2.2-alpha.apk).
- **Windows desktop:** [Download the v0.2.2-alpha portable EXE](https://github.com/SahibGerei/XTEinkTools/releases/download/v0.2.2-alpha/XteinkTools-0.2.2-alpha-x64.exe).
- **Web version:** [Open XTEink Tools in your browser](https://sahibgerei.github.io/XTEinkTools/). No installation required.

## Download and installation

1. Open the [Releases](https://github.com/SahibGerei/XTEinkTools/releases) page.
2. Download the APK attached to the release.
3. On Android, allow installation from the browser or file manager if prompted.
4. Install the APK and open **Xteink CBZ & CBR converter**.

If Android reports that the package cannot be installed, check whether an older build with a different signature is already installed. Uninstalling the old build may be required; back up any files stored inside the app first.

**Compatibility:** Android 8.0 (API 26) or newer. The app is designed for Xteink e-readers; output compatibility should be verified on the exact reader model and firmware.

## How to use

### Convert one comic

1. Open the app and choose the comic conversion option.
2. Select a `.cbz` or `.cbr` archive.
3. Review the page gallery and preview.
4. Choose the output format and any required layout options.
5. Start conversion. The result is saved in the `XTEink` folder.

### Panel-by-Panel

Panel-by-Panel analyses comic pages and separates detected panels into individual reading frames. Choose the reading direction that matches the source:

- **LTR** — left to right, commonly used for western comics.
- **RTL** — right to left, commonly used for Japanese manga.

Panel detection is image-based. Pages with unusual gutters, overlapping artwork, borderless panels or complex layouts may need manual review.

### Batch conversion

Use Batch Conversion to select multiple CBZ/CBR files or a folder containing comics. Choose the output format and conversion settings, select the destination folder, then start the queue. Files are processed sequentially. Stopping the task prevents the next file from starting; the current conversion may finish first.

## Building from source

The repository keeps the Android project source in `project-source.tar.gz`. The GitHub Actions workflow restores that source, applies the maintained patches and builds the APK.

### Requirements

- JDK 17
- Android SDK with platform 36 and build-tools 36.0.0
- Gradle 8.13

### GitHub Actions

1. Fork or clone this repository.
2. Open **Actions → Android APK**.
3. Run the workflow manually, or push a commit to `main`.
4. Download the APK and source snapshot from the completed workflow run's **Artifacts** section.

The workflow builds a debug APK for testing and a release-variant APK artifact. The release-variant artifact is **unsigned** unless release signing is configured; it is intended for build verification and must be signed before normal distribution. See [RELEASING.md](RELEASING.md).

### Local build

The source archive is restored and patched by the workflow. To reproduce the CI build locally:

```bash
tar -xzf project-source.tar.gz -C /tmp
cp -a /tmp/XTEinkTools/. .
git apply patches/cbr-support.patch
git apply patches/open-intent.patch
# Apply the remaining transformations in .github/workflows/android.yml
gradle --no-daemon :app:assembleDebug
```

For the exact, maintained build sequence, use the workflow rather than manually applying patches.

## Project structure

- `project-source.tar.gz` — upstream Android project snapshot used as the build base.
- `patches/` — maintained source patches.
- `scripts/` — deterministic source transformations used by CI.
- `.github/workflows/android.yml` — Android build pipeline.
- `RELEASING.md` — release and signing notes.
- `CHANGELOG.md` — notable project changes.

## Acknowledgements

This Android project builds on the original work by **[srokl](https://github.com/srokl)**:

- **[cbz2xtc](https://github.com/srokl/cbz2xtc)** — the original XTC/XTCH conversion project and the foundation for this port.

A sincere thank-you to srokl for creating and sharing the original project. This Android adaptation adds a native mobile workflow, previews, device profiles, batch conversion and other interface features while retaining attribution to the upstream work.

The original project is distributed under the MIT License. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Contributing

Bug reports, reproducible examples and pull requests are welcome. Before opening an issue, include:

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
