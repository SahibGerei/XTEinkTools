# XTEink Tools

Cross-platform tools for preparing comics and images for Xteink X3, X4 and X4 Pro e-ink readers. The project has three implementations: Android, Windows desktop (Electron), and Web.

## Three core comic workflows

1. **Standard conversion** — convert CBZ/CBR comic archives to device-ready XTC/XTCH files.
2. **Panel-by-Panel** — automatically analyse comic and manga pages and split detected panels into individual reading frames, preserving the selected comic (LTR) or manga (RTL) reading order.
3. **Automatic bubble and text enlargement** — offline ONNX detection adds up to 10 speech-bubble views and up to 3 separate text/SFX views per panel (13 total maximum). Each zoom keeps the complete panel visible as a dimmed context and enlarges one target in place. It is enabled by default in Panel-by-Panel mode. The detector locates regions; it does not OCR or transcribe dialogue.

The first page is kept as a complete cover and is not panel-segmented. Portrait or landscape output can be selected; the cover follows the selected orientation by default, with an option to keep it portrait.

## Platform features

- **Micro eReader profiles:** Xteink X3 (528×792), X4 (480×800), X4 Pro (480×800), X4 Ultra (688×1144), Boox Picco (480×800), Metalio E Ink 4 (480×800), Metalio E Ink 4 Plus (684×1216), and Eegoread A4 (552×768).
- **Custom resolution:** set width and height from 200 to 5000 px; values persist between launches.
- Non-Xteink profiles define output dimensions only and do not guarantee XTC/XTCH compatibility with those readers.
- XTC (1-bit) and XTCH (2-bit) output, with Stucki, Atkinson, Floyd–Steinberg and no-dithering options.
- Preview, page positioning, orientation controls and reading-direction settings.
- Batch conversion of multiple archives or folders.
- English, Russian and Simplified Chinese interface; system, light and dark themes.
- Local processing: comic files are processed on the user's device and are not uploaded to a conversion server.

### Windows desktop

The Electron application uses native archive extraction for CBZ/ZIP and CBR/RAR files and can save converted output to a selected folder.

### Web

**[Open the Web version](https://sahibgerei.github.io/XTEinkTools/)** — no installation required.

The browser application supports CBZ/ZIP and CBR/RAR archives using local WebAssembly extraction. Files remain in the browser. Multi-volume and password-protected RAR archives are not supported. Direct capture of arbitrary external HTTPS pages remains subject to browser CORS restrictions.

## Downloads

- **Android:** [Download the signed v0.2.2-alpha APK](https://github.com/SahibGerei/XTEinkTools/releases/download/v0.2.2-alpha/Xteink-CBZ-CBR-converter-0.2.2-alpha.apk).
- **Windows:** [Download the v0.2.2-alpha portable EXE](https://github.com/SahibGerei/XTEinkTools/releases/download/v0.2.2-alpha/XteinkTools-0.2.2-alpha-x64.exe).
- **Web:** [Open XTEink Tools in your browser](https://sahibgerei.github.io/XTEinkTools/).

## Device compatibility

The application targets Xteink readers. Always check the preview and verify generated files on the exact reader model and firmware before converting a large collection. Complex, borderless, overlapping or skewed panel layouts may require review; panel detection is image-based and cannot guarantee perfect segmentation on every page.

## Development

```bash
npm install
npm run dev
npm run lint
npm run build
```

Windows desktop builds are produced by the GitHub Actions workflow. Web is deployed through GitHub Pages.

## License

See [LICENSE](LICENSE) and [NOTICE](NOTICE).
