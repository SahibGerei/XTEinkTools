# Changelog

Notable changes are listed here. Versions before the first public release are development snapshots.

## Unreleased

- Add eight Micro eReader presets from Banana Comic Converter, with separate Xteink X4 and X4 Pro entries: Xteink X3, X4, X4 Pro, X4 Ultra, Boox Picco, Metalio E Ink 4, Metalio E Ink 4 Plus and Eegoread A4.
- Add a Custom resolution profile with persisted width and height values (200–5000 px); use the selected dimensions for preview, page sizing and export.
- Clarify that non-Xteink profiles define output dimensions only and do not imply XTC/XTCH compatibility with those devices.
- Include device-catalogue regression checks and preserve the upstream MIT attribution.

## 0.2.0-alpha (2026-12-22)

- Integrate the experimental page-type router into the Android panel-by-panel path.
- Add offline ONNX detection of speech bubbles, inner text regions and standalone text/SFX.
- Pair text regions with enclosing bubbles and estimate text readability on Xteink screen profiles.
- Keep neural bubble detection separate from panel segmentation; it does not alter panel boundaries.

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
