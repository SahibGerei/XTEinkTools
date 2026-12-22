# Windows Desktop edition roadmap

## Goal

Add a native Windows 10/11 desktop application for Xteink comic preparation while keeping the existing Android application stable. The first desktop milestone is Windows x64; Linux and macOS are explicitly out of scope for the first release.

## Product scope for the first Windows build

- Open individual CBZ/CBR archives and process folders or multiple selected files.
- Convert to XTC/XTCH using the existing device profiles (X3, X4 and X4 Pro).
- Preserve reading-direction, orientation and panel-by-panel settings.
- Preview pages and detected panels with zoom and pan.
- Show detected speech bubbles/text regions and offer automatic text-zoom previews.
- Select an output directory, show per-file progress and report conversion errors.
- Run fully offline; comic files and the ONNX model stay on the user's computer.

## Architecture direction

Prefer a Kotlin/JVM desktop application using Compose Multiplatform for the Windows UI. Before extracting code, inspect the canonical source archive and map the existing conversion pipeline, panel detector, image operations, archive readers and ONNX integration.

The long-term structure should separate:

1. **converter-core** — format rules, conversion orchestration, reading order, device profiles and platform-neutral panel/text analysis contracts.
2. **desktop-app** — Compose Desktop UI, Windows file/folder dialogs, filesystem access, image decoding/rendering and desktop ONNX Runtime provider.
3. **android-app** — existing Android UI and Android-specific adapters, consuming the shared core where practical.

Do not force Android APIs (Context, Bitmap, Android storage APIs) into the shared core. Introduce a small image/pixel abstraction and platform adapters only after identifying the exact call graph. Keep Android ONNX Runtime and desktop ONNX Runtime dependencies platform-specific while sharing model contracts and post-processing where possible.

## Implementation sequence

### D0 — source and dependency audit

- Restore project-source.tar.gz exactly as the Android workflow does.
- Record Kotlin, Compose, Gradle and dependency versions.
- Identify code that is pure Kotlin/JVM versus Android-specific.
- Trace CBZ/CBR reading, XTC/XTCH writing, panel segmentation, ONNX preprocessing/inference/post-processing and image cropping.
- Establish golden test inputs and expected XTC/XTCH outputs from the existing test corpus.

### D1 — desktop proof of concept

- Create a Windows-runnable Compose Desktop shell.
- Open a CBZ file and display its page list and selected-page preview.
- Verify image decoding and zoom/pan without changing Android code.
- Build a Windows x64 distributable in CI.

### D2 — shared conversion engine

- Extract the smallest platform-neutral conversion units into a JVM library.
- Add byte-for-byte or structural parity tests against Android output.
- Keep Android integration behind a separate adapter and run the existing Android suite after every extraction.

### D3 — panel and text analysis

- Port panel detector inputs/outputs and crop geometry.
- Add desktop ONNX Runtime with the same model bytes and equivalent preprocessing.
- Compare Android and Windows results on the approved regression pages (including pages 05, 06, 08, 10, 11, 12, 13 and 20).
- Confirm text zoom crops and estimated glyph readability are consistent.

### D4 — usable Windows release

- Add batch conversion, destination selection, progress/cancellation and useful error reporting.
- Package a signed Windows installer or portable distribution.
- Document minimum Windows version, architecture, model size and offline behavior.

## Quality gates

- Do not modify the Android production path merely to make the desktop port easier.
- Preserve the currently approved Android regression expectations.
- Require Android unit tests and release build to pass after shared-core changes.
- Require Windows tests for CBZ/CBR, XTC/XTCH, panel ordering, output naming, large archives and malformed inputs.
- Compare outputs across platforms using identical input files and settings.
- Do not claim feature parity until real Windows conversion and ONNX inference tests pass.

## Current status

Planning branch created from the Android main branch. The D0 source/dependency audit is complete; see [DESKTOP-SOURCE-AUDIT.md](DESKTOP-SOURCE-AUDIT.md). The panel detection subsystem is pure Kotlin and can be reused directly in a JVM module. The conversion and UI pipeline remains coupled to Android APIs and needs staged extraction. No Android production files or conversion behavior have been changed by this roadmap.

Next: create a desktop-only JVM test harness for the unchanged panel detector sources, then establish golden tests for XTC/XTCH encoding before extracting it.