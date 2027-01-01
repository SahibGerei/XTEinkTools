# Changelog

Notable changes are listed here. Versions before the first public release are development snapshots.

## Unreleased

## 0.2.2-alpha (2027-01-02)

- Add the Micro eReader device catalogue across Android, Windows and Web; keep Xteink X4 and X4 Pro separately selectable in XTEinkTools, giving eight app entries.
- Add a Custom resolution profile with persisted width and height values (200–5000 px); use the selected dimensions for preview, page sizing and export.
- Clarify that non-Xteink profiles define output dimensions only and do not imply XTC/XTCH compatibility with those devices.
- Include device-catalogue regression checks and preserve the upstream MIT attribution.
- Publish the browser version at [sahibgerei.github.io/XTEINKTools](https://sahibgerei.github.io/XTEinkTools/).

## 0.2.1-alpha (2026-12-22)

- Align offline ONNX bubble-detection thresholds across Android, Windows and Web: model confidence 0.30, bubble confidence 0.35, minimum detection size 12 px, text-to-bubble overlap 0.30 and NMS IoU 0.55.
- Limit Panel-by-Panel text enlargement to 10 speech bubbles plus 3 separate text/SFX regions per panel (13 total maximum).
- Preserve panel aspect ratio during Android ONNX preprocessing using white letterboxing and map detections back to source coordinates.
- Keep the first page as a complete, unsegmented cover while applying the selected portrait or landscape orientation by default.
- Improve Web bubble recall, preserve source aspect ratio and support local browser-side RAR/CBR extraction.
- Align Windows bubble detection with Web and update the Windows portable package version.
- Document standard CBZ/CBR conversion, Panel-by-Panel segmentation and automatic bubble/text enlargement in the platform READMEs.

## 0.2.0-alpha (2026-12-22)

- Integrate the experimental page-type router into the Android Panel-by-Panel path.
- Restore the verified ONNX model fragments and enforce the assembled model's expected size and Git blob checksum.
- Add offline ONNX detection of speech bubbles, inner text regions and standalone text/SFX.
- Pair text regions with enclosing bubbles and estimate text readability on Xteink screen profiles.
- Replace isolated bubble crops with full-panel context views: dim the panel and enlarge one selected bubble/SFX region at its original relative position.
- Include generated context-zoom views in the actual Panel-by-Panel book output and preview gallery.
- Sort bubbles and SFX together by visual rows, top-to-bottom, with LTR comic and RTL manga order inside each row.
- Add JVM regression tests for staggered bubbles, mixed bubble/SFX rows, manga direction and multi-row layouts.
- Keep neural text detection and reading order separate from panel segmentation; panel boundaries and panel reading order are unchanged.

## 0.1.1-alpha (2026-12-04)

- Detect CBZ/CBR archive formats by file signature rather than filename extension.
- Add clearer error messages for damaged or unsupported archives and file access failures.
- Improve handling of memory and output-writing failures; remove incomplete output files.
- Add technical conversion diagnostics to the Android system log.
- Use readable error messages in batch conversion.

## 0.1.0-alpha

- Android app for CBZ/CBR to XTC/XTCH conversion.
- Xteink X3, X4 and X4 Pro device profiles.
- Comic and image preview with zoom and positioning.
- Panel-by-Panel page segmentation and reading direction.
- Portrait/landscape settings, rotation and cover handling.
- Batch conversion and automatic output to the XTEink folder.
- Russian, English and Simplified Chinese interface.
- System, light and dark appearance modes.
