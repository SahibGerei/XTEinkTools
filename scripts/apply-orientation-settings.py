from pathlib import Path
import re

p = Path("app/src/main/java/com/xteink/tools/MainActivity.kt")
s = p.read_text()

def rep(old, new, count=1):
    global s
    n = s.count(old)
    if n != count:
        raise SystemExit(f"Expected {count} occurrence(s), found {n}: {old[:100]!r}")
    s = s.replace(old, new)

rep('import android.graphics.Bitmap\n', 'import android.graphics.Bitmap\nimport android.graphics.Matrix\n')
rep('    var panelOrder by remember { mutableStateOf("Комикс (слева направо)") }',
    '    var panelOrder by remember { mutableStateOf("Комикс (слева направо)") }\n    var orientation by remember { mutableStateOf("Portrait") }\n    var flipClockwise by remember { mutableStateOf(true) }\n    var keepCoverPortrait by remember { mutableStateOf(true) }')
rep('split, panelOrder, fps, url, imageZoom, imagePanX, imagePanY)',
    'split, panelOrder, orientation, flipClockwise, keepCoverPortrait, fps, url, imageZoom, imagePanX, imagePanY)', 2)
rep('split, panelOrder, screen, comicPageIndex',
    'split, panelOrder, orientation, flipClockwise, keepCoverPortrait, screen, comicPageIndex')
rep('XteinkConverter.comicGallery(activity, uri, mode, dither, scale, split, comicPageIndex)',
    'XteinkConverter.comicGallery(activity, uri, mode, dither, scale, split, comicPageIndex, orientation, flipClockwise, keepCoverPortrait)')
rep('XteinkConverter.panelGallery(activity, uri, mode, dither, panelOrder, panelIndex)',
    'XteinkConverter.panelGallery(activity, uri, mode, dither, panelOrder, panelIndex, orientation, flipClockwise, keepCoverPortrait)')
needle = '                    if (selected.kind == "cbz") item { SettingDropdown("Развороты", split, listOf("Off", "RTL", "LTR", "Manhwa strip")) { split = it; comicPageIndex = 0 } }'
rep(needle, needle + '''
                    if (selected.kind in listOf("cbz", "panel")) item {
                        SettingDropdown("Ориентация чтения", orientation, listOf("Portrait", "Landscape")) {
                            orientation = it; comicPageIndex = 0; panelIndex = 0
                        }
                        if (orientation == "Landscape") {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = flipClockwise, onCheckedChange = { flipClockwise = it })
                                Text("Поворот по часовой стрелке")
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = keepCoverPortrait, onCheckedChange = { keepCoverPortrait = it })
                                Text("Оставить обложку вертикальной")
                            }
                        }
                    }''')
rep('dither: String, scale: String, split: String, panelOrder: String, fps: String, url: String, imageZoom:',
    'dither: String, scale: String, split: String, panelOrder: String, orientation: String, flipClockwise: Boolean, keepCoverPortrait: Boolean, fps: String, url: String, imageZoom:')
rep('XteinkConverter.cbz(activity, uris.first(), it, mode, dither, scale, split)',
    'XteinkConverter.cbz(activity, uris.first(), it, mode, dither, scale, split, orientation, flipClockwise, keepCoverPortrait)')
rep('XteinkConverter.panel(activity, uris.first(), it, mode, dither, panelOrder)',
    'XteinkConverter.panel(activity, uris.first(), it, mode, dither, panelOrder, orientation, flipClockwise, keepCoverPortrait)')
rep('fun cbz(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, scale: String, split: String) {',
    'fun cbz(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, scale: String, split: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true) {')
rep('writeBook(out, pages, mode, dither, scale)\n    }\n\n    fun preview',
    'writeBook(out, pages, mode, dither, scale, orientation, flipClockwise, keepCoverPortrait)\n    }\n\n    fun preview')
rep('fun comicGallery(ctx: Context, uri: Uri, mode: String, dither: String, scale: String, split: String, selectedIndex: Int): ComicGallery {',
    'fun comicGallery(ctx: Context, uri: Uri, mode: String, dither: String, scale: String, split: String, selectedIndex: Int, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true): ComicGallery {')
panel_match = re.search(r'fun panelGallery\(([^)]*)\)', s)
if not panel_match:
    raise SystemExit("Could not locate panelGallery declaration")
cache_old = 'val cacheKey = "${uri}|${mode}|${dither}|${readingOrder}".hashCode().toUInt().toString(16)'
cache_new = 'val cacheKey = "${uri}|${mode}|${dither}|${readingOrder}|${orientation}|${flipClockwise}|${keepCoverPortrait}".hashCode().toUInt().toString(16)'
if cache_old in s:
    s = s.replace(cache_old, cache_new, 1)

panel_match = re.search(r'fun panelGallery\(([^)]*)\)', s)
if not panel_match:
    raise SystemExit("Could not relocate panelGallery declaration")
panel_params = panel_match.group(1)
if "orientation: String" not in panel_params:
    if "selectedIndex: Int" not in panel_params:
        raise SystemExit("panelGallery has no selectedIndex parameter")
    panel_params = panel_params.replace(
        "selectedIndex: Int",
        'selectedIndex: Int, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true',
        1,
    )
    s = s[:panel_match.start(1)] + panel_params + s[panel_match.end(1):]
# Both gallery render paths use the same zero-based output order.
s = s.replace('renderPreview(page, mode, dither, scale)', 'renderPreview(page, mode, dither, scale, orientation = if (pageIndex == 0 && keepCoverPortrait) "Portrait" else orientation, flipClockwise = flipClockwise)')
s = s.replace('renderPreview(panel, mode, dither, "Fit / white margins")', 'renderPreview(panel, mode, dither, "Fit / white margins", orientation = if (index == 0 && keepCoverPortrait) "Portrait" else orientation, flipClockwise = flipClockwise)')
rep('fun panel(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, readingOrder: String) {',
    'fun panel(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, readingOrder: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true) {')
# Preserve compatibility with the panel archive exporter, which now writes
# original panels plus ONNX-derived contextual text zoom frames.
old_export = 'writeBook(out, panels, mode, dither, "Fit / white margins")'
new_export = 'writeBook(out, outputFrames, mode, dither, "Fit / white margins")'
if s.count(old_export) == 1:
    s = s.replace(old_export, 'writeBook(out, panels, mode, dither, "Fit / white margins", orientation, flipClockwise, keepCoverPortrait)')
elif s.count(new_export) == 1:
    s = s.replace(new_export, 'writeBook(out, outputFrames, mode, dither, "Fit / white margins", orientation, flipClockwise, keepCoverPortrait)')
else:
    raise SystemExit(
        "Could not locate a unique panel export call for orientation settings "
        f"(legacy={s.count(old_export)}, zoom={s.count(new_export)})"
    )
rep('private fun renderPreview(page: Bitmap, mode: String, dither: String, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap {\n        val prepared = prepare(page, scale, zoom, panX, panY)',
    'private fun renderPreview(page: Bitmap, mode: String, dither: String, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f, orientation: String = "Portrait", flipClockwise: Boolean = true): Bitmap {\n        val oriented = orientPage(page, orientation, flipClockwise)\n        val prepared = prepare(oriented, scale, zoom, panX, panY)\n        if (oriented !== page) oriented.recycle()')
rep('        prepared.getPixels(pixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)', '        prepared.getPixels(pixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)\n        prepared.recycle()', 2)
rep('private fun writeBook(out: OutputStream, source: List<Bitmap>, mode: String, dither: String, scale: String) {\n        require(source.isNotEmpty()) { "Нет страниц для записи" }\n        val blobs = source.map { encodePage(prepare(it, scale), mode, dither) }',
    'private fun writeBook(out: OutputStream, source: List<Bitmap>, mode: String, dither: String, scale: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = true) {\n        require(source.isNotEmpty()) { "Нет страниц для записи" }\n        val blobs = source.mapIndexed { index, page ->\n            val pageOrientation = if (index == 0 && keepCoverPortrait) "Portrait" else orientation\n            val oriented = orientPage(page, pageOrientation, flipClockwise)\n            val prepared = prepare(oriented, scale)\n            if (oriented !== page) oriented.recycle()\n            try { encodePage(prepared, mode, dither) } finally { prepared.recycle() }\n        }')
rep('    private fun prepare(src: Bitmap, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap {',
    '    private fun orientPage(src: Bitmap, orientation: String, clockwise: Boolean): Bitmap {\n        if (orientation != "Landscape") return src\n        val matrix = Matrix().apply { postRotate(if (clockwise) 90f else -90f) }\n        return Bitmap.createBitmap(src, 0, 0, src.width, src.height, matrix, true)\n    }\n\n    private fun prepare(src: Bitmap, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap {')

p.write_text(s)
