# XTEink Tools

Client-side React + TypeScript web application for preparing comics, PDFs, images, and videos for XTEink e-ink readers (`X3`, `X4`, and `X4 Pro`), rewritten from the original Android app (`SahibGerei/XTEinkTools`).

All file processing runs locally in the browser—no files are uploaded to a server.

## Features

- **Device Profiles**: `X3` (528×792), `X4` (480×800), and `X4 Pro` (480×800).
- **Conversion Tools**:
  - **CBZ / ZIP**: Extract and convert comic archives with spread splitting (`Off`, `RTL`, `LTR`, `Manhwa strip`).
  - **Panel by Panel**: Automated page-type routing and multi-engine manga/comic panel segmentation (`PanelPageTypeRouter` port) with optional offline ONNX speech-bubble / text zoom detection via Web Worker.
  - **PDF**: Render PDF pages via `pdfjs-dist` with orientation, scaling, dithering, and output format controls.
  - **Images**: Convert single or multiple images to `XTC`, `XTCH`, or 1-bit `BMP`.
  - **Video**: Extract frames from local videos at a configurable FPS into `XTC` / `XTCH`.
  - **XTC → XTCZ Compression**: Pure TypeScript LZ4 block compressor (`XTZ4` container).
  - **Web URL**: UI shell preserved (see browser limitations below).
- **Output Encoders & Dithering**:
  - `XTG` (1-bit) and `XTH` (2-bit) vertical column-reversed bitplanes with MD5 hashes.
  - `XTC` / `XTCH` book containers and 1-bit `BMP`.
  - Stucki, Atkinson, Floyd-Steinberg, and None dithering modes.
- **Batch Conversion**: Multi-file and folder (`webkitdirectory`) CBZ/CBR queue with live progress log and graceful stop-after-current-file control.
- **File Saving**: Uses the File System Access API (`showDirectoryPicker` creating an `XTEink` subfolder) when supported, with automatic browser download fallback.
- **Localization & Theme**: Russian (`ru`), English (`en`), and Chinese (`zh`) UI with `System`, `Light`, and `Dark` theme modes persisted in `localStorage`.

## Offline ONNX Bubble / Text Zoom Model

The bubble detector Web Worker (`src/lib/bubbleDetector.worker.ts`) uses `onnxruntime-web/wasm` and ships with:

- `public/ort/ort-wasm-simd-threaded.wasm`
- `public/models/detector-v4-s_int8.onnx` (from `ogkalu/comic-text-and-bubble-detector`)

All bubble and text zoom detection runs offline in the browser.

## Browser Limitations

- **RAR / CBR archives**: Pure-browser RAR extraction is not bundled. RAR/CBR files are detected by signature and prompt the user to repack as CBZ/ZIP.
- **Web URL capture**: Direct fetching and screenshotting of arbitrary HTTPS URLs is restricted by browser CORS policies.

## Development

```bash
npm install
npm run dev
npm run lint
npm run build
```

## License

See [LICENSE](LICENSE) and [NOTICE](NOTICE).
