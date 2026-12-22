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
    '    var panelOrder by remember { mutableStateOf("Комикс (слева направо)") }\n    var orientation by remember { mutableStateOf("Portrait") }\n    var flipClockwise by remember { mutableStateOf(true) }\n    var keepCoverPortrait by remember { mutableStateOf(false) }')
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
    'fun cbz(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, scale: String, split: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = false) {')
rep('writeBook(out, pages, mode, dither, scale)\n    }\n\n    fun preview',
    'writeBook(out, pages, mode, dither, scale, orientation, flipClockwise, keepCoverPortrait)\n    }\n\n    fun preview')
rep('fun comicGallery(ctx: Context, uri: Uri, mode: String, dither: String, scale: String, split: String, selectedIndex: Int): ComicGallery {',
    'fun comicGallery(ctx: Context, uri: Uri, mode: String, dither: String, scale: String, split: String, selectedIndex: Int, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = false): ComicGallery {')
panel_match = re.search(r'fun panelGallery\(([^)]*)\)', s)
if not panel_match:
    raise SystemExit("Could not locate panelGallery declaration")
cache_old = 'val cacheKey = "${uri}|${mode}|${dither}|${readingOrder}".hashCode().toUInt().toString(16)'
cache_new = 'val cacheKey = "${uri}|${mode}|${dither}|${readingOrder}|${orientation}|${flipClockwise}|${keepCoverPortrait}|cover-v2".hashCode().toUInt().toString(16)'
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
        'selectedIndex: Int, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = false',
        1,
    )
    s = s[:panel_match.start(1)] + panel_params + s[panel_match.end(1):]
# Both gallery render paths use the same zero-based output order.
s = s.replace('renderPreview(page, mode, dither, scale)', 'renderPreview(page, mode, dither, scale, orientation = if (pageIndex == 0 && keepCoverPortrait) "Portrait" else orientation, flipClockwise = flipClockwise)')
s = s.replace('renderPreview(panel, mode, dither, "Fit / white margins")', 'renderPreview(panel, mode, dither, "Fit / white margins", orientation = if (index == 0 && keepCoverPortrait) "Portrait" else orientation, flipClockwise = flipClockwise)')
rep('fun panel(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, readingOrder: String) {',
    'fun panel(ctx: Context, uri: Uri, out: OutputStream, mode: String, dither: String, readingOrder: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = false) {')
rep('writeBook(out, panels, mode, dither, "Fit / white margins")',
    'writeBook(out, panels, mode, dither, "Fit / white margins", orientation, flipClockwise, keepCoverPortrait)')
rep('private fun renderPreview(page: Bitmap, mode: String, dither: String, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap {\n        val prepared = prepare(page, scale, zoom, panX, panY)',
    'private fun renderPreview(page: Bitmap, mode: String, dither: String, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f, orientation: String = "Portrait", flipClockwise: Boolean = true): Bitmap {\n        val oriented = orientPage(page, orientation, flipClockwise)\n        val prepared = prepare(oriented, scale, zoom, panX, panY)\n        if (oriented !== page) oriented.recycle()')
rep('        prepared.getPixels(pixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)', '        prepared.getPixels(pixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)\n        prepared.recycle()', 2)

# Preview canvases use the actual orientation's aspect ratio. Export encoding keeps
# the device's fixed XTC dimensions; only the on-screen preview is rotated wide.
preview_start = s.find("private fun renderPreview(")
if preview_start < 0:
    raise SystemExit("Could not locate renderPreview for landscape preview sizing")
preview_end = s.find("\n    private fun ", preview_start + 1)
if preview_end < 0:
    raise SystemExit("Could not locate end of renderPreview")
preview_block = s[preview_start:preview_end]
preview_block = preview_block.replace(
    """val oriented = orientPage(page, orientation, flipClockwise)
        val prepared = prepare(oriented, scale, zoom, panX, panY)""",
    """val oriented = orientPage(page, orientation, flipClockwise)
        val previewW = if (orientation == "Landscape") OUT_H else OUT_W
        val previewH = if (orientation == "Landscape") OUT_W else OUT_H
        val prepared = preparePreview(oriented, scale, zoom, panX, panY, previewW, previewH)"""
)
preview_block = preview_block.replace("IntArray(OUT_W * OUT_H)", "IntArray(previewW * previewH)")
preview_block = preview_block.replace("prepared.getPixels(pixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)", "prepared.getPixels(pixels, 0, previewW, 0, 0, previewW, previewH)")
preview_block = preview_block.replace("diffuse(gray, OUT_W, OUT_H,", "diffuse(gray, previewW, previewH,")
preview_block = preview_block.replace("Bitmap.createBitmap(OUT_W, OUT_H,", "Bitmap.createBitmap(previewW, previewH,")
preview_block = preview_block.replace("setPixels(outputPixels, 0, OUT_W, 0, 0, OUT_W, OUT_H)", "setPixels(outputPixels, 0, previewW, 0, 0, previewW, previewH)")
if "previewW = if (orientation" not in preview_block or "preparePreview(oriented" not in preview_block:
    raise SystemExit("Landscape preview dimensions were not installed in renderPreview")
s = s[:preview_start] + preview_block + s[preview_end:]

# Keep the preview gallery thumbnails in the same portrait/landscape shape as the page.
s = s.replace(
    "Bitmap.createScaledBitmap(rendered, 72, 120, true)",
    "Bitmap.createScaledBitmap(rendered, if (rendered.width > rendered.height) 120 else 72, if (rendered.width > rendered.height) 72 else 120, true)"
)
rep('private fun writeBook(out: OutputStream, source: List<Bitmap>, mode: String, dither: String, scale: String) {\n        require(source.isNotEmpty()) { "Нет страниц для записи" }\n        val blobs = source.map { encodePage(prepare(it, scale), mode, dither) }',
    'private fun writeBook(out: OutputStream, source: List<Bitmap>, mode: String, dither: String, scale: String, orientation: String = "Portrait", flipClockwise: Boolean = true, keepCoverPortrait: Boolean = false) {\n        require(source.isNotEmpty()) { "Нет страниц для записи" }\n        val blobs = source.mapIndexed { index, page ->\n            val pageOrientation = if (index == 0 && keepCoverPortrait) "Portrait" else orientation\n            val oriented = orientPage(page, pageOrientation, flipClockwise)\n            val prepared = prepare(oriented, scale)\n            if (oriented !== page) oriented.recycle()\n            try { encodePage(prepared, mode, dither) } finally { prepared.recycle() }\n        }')
rep('    private fun prepare(src: Bitmap, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap {',
    '    private fun orientPage(src: Bitmap, orientation: String, clockwise: Boolean): Bitmap {\n        if (orientation != "Landscape") return src\n        val matrix = Matrix().apply { postRotate(if (clockwise) 90f else -90f) }\n        return Bitmap.createBitmap(src, 0, 0, src.width, src.height, matrix, true)\n    }\n\n    private fun preparePreview(src: Bitmap, scale: String, zoom: Float, panX: Float, panY: Float, targetW: Int, targetH: Int): Bitmap {\n        val output = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)\n        val canvas = android.graphics.Canvas(output)\n        canvas.drawColor(Color.WHITE)\n        val z = zoom.coerceIn(0.5f, 4f)\n        val factor = when (scale) {\n            "Fill / crop" -> maxOf(targetW.toFloat() / src.width, targetH.toFloat() / src.height)\n            "Stretch" -> 1f\n            else -> minOf(targetW.toFloat() / src.width, targetH.toFloat() / src.height)\n        }\n        val width = (if (scale == "Stretch") targetW.toFloat() else src.width * factor) * z\n        val height = (if (scale == "Stretch") targetH.toFloat() else src.height * factor) * z\n        val left = (targetW - width) / 2f + panX\n        val top = (targetH - height) / 2f + panY\n        val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG or android.graphics.Paint.FILTER_BITMAP_FLAG)\n        canvas.drawBitmap(src, null, android.graphics.RectF(left, top, left + width, top + height), paint)\n        return output\n    }\n\n    private fun prepare(src: Bitmap, scale: String, zoom: Float = 1f, panX: Float = 0f, panY: Float = 0f): Bitmap {')

p.write_text(s)
