#!/usr/bin/env python3
from pathlib import Path
import re

root=Path(".")
src=root/"android-onnx/OnnxBubbleDetector.kt"
test=root/"android-onnx/OnnxBubbleDetectorGeometryTest.kt"
main=root/"app/src/main/java/com/xteink/tools/OnnxBubbleDetector.kt"
unit=root/"app/src/test/java/com/xteink/tools/OnnxBubbleDetectorGeometryTest.kt"
if not src.is_file() or not test.is_file(): raise SystemExit("Missing Android ONNX detector sources")
main.parent.mkdir(parents=True,exist_ok=True); unit.parent.mkdir(parents=True,exist_ok=True)
visual_order=root/"android-onnx/VisualReadingOrder.kt"
visual_order_test=root/"android-onnx/VisualReadingOrderTest.kt"
if not visual_order.is_file() or not visual_order_test.is_file():
    raise SystemExit("Missing visual reading-order source or tests")
(main.parent/"VisualReadingOrder.kt").write_text(visual_order.read_text(encoding="utf-8"),encoding="utf-8")
(unit.parent/"VisualReadingOrderTest.kt").write_text(visual_order_test.read_text(encoding="utf-8"),encoding="utf-8")
main.write_text(src.read_text(encoding="utf-8"),encoding="utf-8")
unit.write_text(test.read_text(encoding="utf-8"),encoding="utf-8")

gradle=root/"app/build.gradle.kts"
g=gradle.read_text(encoding="utf-8")
dep='implementation("com.microsoft.onnxruntime:onnxruntime-android:1.20.0")'
if dep not in g:
    marker='    debugImplementation("androidx.compose.ui:ui-tooling")'
    if marker not in g: raise SystemExit("Gradle dependency insertion point not found")
    g=g.replace(marker,"    "+dep+"\n"+marker)
    gradle.write_text(g,encoding="utf-8")
asset=root/"app/src/main/assets/models/detector-v4-s_int8.onnx"
if not asset.is_file() or asset.stat().st_size!=11120765:
    raise SystemExit("ONNX model asset missing or has unexpected size")

activity=root/"app/src/main/java/com/xteink/tools/MainActivity.kt"
s=activity.read_text(encoding="utf-8")
old='private data class ComicGallery(val thumbnails: List<Bitmap>, val selectedPage: Bitmap?)'
new='private data class ComicGallery(val thumbnails: List<Bitmap>, val selectedPage: Bitmap?, val textZooms: List<Bitmap> = emptyList())'
if old not in s: raise SystemExit("ComicGallery declaration not found")
s=s.replace(old,new,1)
state='    var panelThumbnails by remember { mutableStateOf<List<Bitmap>>(emptyList()) }'
if state not in s: raise SystemExit("Panel thumbnail state not found")
s=s.replace(state,state+'\n    var bubbleThumbnails by remember { mutableStateOf<List<Bitmap>>(emptyList()) }',1)
clear='        panelThumbnails = emptyList()'
if clear not in s: raise SystemExit("Panel thumbnail reset not found")
s=s.replace(clear,clear+'\n        bubbleThumbnails = emptyList()',1)
assign='            panelThumbnails = gallery?.thumbnails.orEmpty()\n            preview = gallery?.selectedPage'
if assign not in s: raise SystemExit("Panel gallery assignment not found")
s=s.replace(assign,'            panelThumbnails = gallery?.thumbnails.orEmpty()\n            bubbleThumbnails = gallery?.textZooms.orEmpty()\n            preview = gallery?.selectedPage',1)

uiAnchor='                                if (selected.kind == "cbz" || selected.kind == "panel") {'
ui='''                                if (selected.kind == "panel" && bubbleThumbnails.isNotEmpty()) {
                                    Text("Увеличение мелкого текста", style = MaterialTheme.typography.labelMedium)
                                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        itemsIndexed(bubbleThumbnails) { index, thumbnail ->
                                            ElevatedCard(onClick = {
                                                preview = thumbnail
                                                previewZoom = 1f
                                                previewPanX = 0f
                                                previewPanY = 0f
                                            }, modifier = Modifier.width(72.dp).height(112.dp)) {
                                                Image(thumbnail.asImageBitmap(), contentDescription = "Увеличенный текст ${index + 1}",
                                                    modifier = Modifier.fillMaxSize().padding(3.dp),
                                                    contentScale = androidx.compose.ui.layout.ContentScale.Fit)
                                            }
                                        }
                                    }
                                }
'''
if uiAnchor not in s: raise SystemExit("Panel preview UI insertion point not found")
s=s.replace(uiAnchor,ui+uiAnchor,1)

marker="fun panelGallery("
pos=s.find(marker)
if pos<0: raise SystemExit("panelGallery method not found")
lineStart=s.rfind("\n",0,pos)+1
helper='''    private var onnxBubbleDetector: OnnxBubbleDetector? = null

    private fun detectTextZooms(ctx: Context, panel: Bitmap, rtl: Boolean): List<Bitmap> = runCatching {
        val detector = synchronized(this) {
            onnxBubbleDetector ?: OnnxBubbleDetector(ctx.applicationContext).also { onnxBubbleDetector = it }
        }
        val analysis = detector.detect(panel, OUT_W, OUT_H, includeFreeText = true)
        data class ZoomTarget(val rect: OnnxBubbleDetector.Rect, val scale: Float)

        val bubbleTargets = analysis.bubbles
            .filter { it.kind == "bubble" && it.needsZoom }
            .take(10)
            .map { ZoomTarget(it.rect, (18f / it.renderedGlyphHeightPx.coerceAtLeast(1f)).coerceIn(1.5f, 3.2f)) }

        val freeTargets = analysis.freeText
            .filter { text ->
                val area = max(1L, text.rect.area).toFloat()
                analysis.bubbles.none { bubble ->
                    val overlapW = max(0, min(bubble.rect.right, text.rect.right) - max(bubble.rect.left, text.rect.left))
                    val overlapH = max(0, min(bubble.rect.bottom, text.rect.bottom) - max(bubble.rect.top, text.rect.top))
                    overlapW * overlapH / area > 0.30f
                }
            }
            .map { ZoomTarget(it.rect, 2f) }

        val orphanTextTargets = analysis.bubbles
            .filter { it.kind == "text" && it.needsZoom }
            .map { ZoomTarget(it.rect, (18f / it.renderedGlyphHeightPx.coerceAtLeast(1f)).coerceIn(1.5f, 3.2f)) }

        val textTargets = VisualReadingOrder.sort(
            orphanTextTargets + freeTargets,
            { target ->
                ReadingOrderRect(
                    target.rect.left, target.rect.top,
                    target.rect.right, target.rect.bottom
                )
            },
            rtl
        ).take(3)

        val orderedTargets = VisualReadingOrder.sort(
            bubbleTargets + textTargets,
            { target ->
                ReadingOrderRect(
                    target.rect.left, target.rect.top,
                    target.rect.right, target.rect.bottom
                )
            },
            rtl
        )
        orderedTargets.take(13).mapNotNull { target ->
            createPanelContextZoom(panel, target.rect, target.scale)
        }
    }.getOrDefault(emptyList())

    private fun createPanelContextZoom(panel: Bitmap, sourceRect: OnnxBubbleDetector.Rect, requestedScale: Float): Bitmap? {
        val left = sourceRect.left.coerceIn(0, panel.width - 1)
        val top = sourceRect.top.coerceIn(0, panel.height - 1)
        val right = sourceRect.right.coerceIn(left + 1, panel.width)
        val bottom = sourceRect.bottom.coerceIn(top + 1, panel.height)
        val cropRect = Rect(left, top, right, bottom)
        val cropWidth = cropRect.width()
        val cropHeight = cropRect.height()
        if (cropWidth < 2 || cropHeight < 2) return null

        val view = Bitmap.createBitmap(panel.width, panel.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(view)
        canvas.drawColor(Color.WHITE)

        val contextPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { alpha = 88 }
        canvas.drawBitmap(panel, null, Rect(0, 0, panel.width, panel.height), contextPaint)

        val maxScale = min(panel.width.toFloat() / cropWidth, panel.height.toFloat() / cropHeight)
        val scale = requestedScale.coerceAtMost(maxScale).coerceAtLeast(1f)
        val dstWidth = (cropWidth * scale).toInt().coerceIn(1, panel.width)
        val dstHeight = (cropHeight * scale).toInt().coerceIn(1, panel.height)
        val centerX = (left + right) / 2f
        val centerY = (top + bottom) / 2f
        val dstLeft = (centerX - dstWidth / 2f).coerceIn(0f, (panel.width - dstWidth).toFloat()).toInt()
        val dstTop = (centerY - dstHeight / 2f).coerceIn(0f, (panel.height - dstHeight).toFloat()).toInt()
        val dstRect = Rect(dstLeft, dstTop, dstLeft + dstWidth, dstTop + dstHeight)
        val bubblePaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(panel, cropRect, dstRect, bubblePaint)
        return view
    }

'''

s=s[:lineStart]+helper+s[lineStart:]
start=lineStart+len(helper)
end=s.find('    private fun renderPreview',start)
if end<0: raise SystemExit("panelGallery end marker not found")
block=s[start:end]
thumbs='        val thumbnails = mutableListOf<Bitmap>()'
if thumbs not in block: raise SystemExit("panelGallery thumbnail list not found")
block=block.replace(thumbs,thumbs+'\n        val textZooms = mutableListOf<Bitmap>()',1)
files_loop = 'files.forEachIndexed { fileIndex, file ->'
loop_pos = block.find(files_loop)
if loop_pos < 0: raise SystemExit("Archive page loop not found in panelGallery")
loop_tail = block[loop_pos:]
loop_anchor = 'val panels = detectPanels(source, readingOrder.startsWith("Манга"))'
if loop_tail.count(loop_anchor) != 1: raise SystemExit("Expected one panel detection call in archive page loop")
loop_tail = loop_tail.replace(loop_anchor, 'val panels = if (index == 0) listOf(source) else detectPanels(source, readingOrder.startsWith("Манга"))', 1)
block = block[:loop_pos] + loop_tail
cache='return ComicGallery(thumbs, if (page.exists()) BitmapFactory.decodeFile(page.absolutePath) else null)'
if cache in block:
    block=block.replace(cache,'val cachedPage = if (page.exists()) BitmapFactory.decodeFile(page.absolutePath) else null\n            val cachedZooms = if (selectedIndex > 0) cachedPage?.let { detectTextZooms(ctx, it, readingOrder.startsWith("Манга")) }.orEmpty() else emptyList()\n            return ComicGallery(thumbs, cachedPage, cachedZooms)',1)
pattern=r'(?m)^(\s*)if \(index == selectedIndex\) selected = rendered else rendered.recycle\(\)$'
def replace_selected(m):
    indent=m.group(1)
    return indent+'if (index == selectedIndex) {\n'+indent+'    selected = rendered\n'+indent+'    if (index > 0) textZooms.addAll(detectTextZooms(ctx, panel, readingOrder.startsWith("Манга")))\n'+indent+'} else rendered.recycle()'
block,n=re.subn(pattern,replace_selected,block)
if n<1: raise SystemExit("Could not locate selected-panel rendering branches")
block=block.replace('return ComicGallery(thumbnails, selected)','return ComicGallery(thumbnails, selected, textZooms)')
if 'textZooms.addAll(detectTextZooms(ctx, panel, readingOrder.startsWith("Манга")))' not in block: raise SystemExit("ONNX inference was not inserted into panel gallery")
s=s[:start]+block+s[end:]
panel_anchor='''            val rtl = readingOrder.startsWith("Манга")
            val panels = mutableListOf<Bitmap>()
            images.forEach { page -> panels.addAll(detectPanels(page, rtl)) }
            writeBook(out, panels, mode, dither, "Fit / white margins", orientation, flipClockwise, keepCoverPortrait)'''
panel_replacement='''            val rtl = readingOrder.startsWith("Манга")
            val readingPages = mutableListOf<Bitmap>()
            val ownedBitmaps = mutableListOf<Bitmap>()
            images.forEachIndexed { pageIndex, page ->
                val pagePanels = if (pageIndex == 0) listOf(page) else detectPanels(page, rtl)
                pagePanels.forEach { panel ->
                    if (panel !== page) ownedBitmaps.add(panel)
                    readingPages.add(panel)
                    if (pageIndex > 0) {
                        val zoomViews = detectTextZooms(ctx, panel, rtl)
                        ownedBitmaps.addAll(zoomViews)
                        readingPages.addAll(zoomViews)
                    }
                }
            }
            try {
                writeBook(out, readingPages, mode, dither, "Fit / white margins", orientation, flipClockwise, keepCoverPortrait)
            } finally {
                ownedBitmaps.forEach { bitmap -> if (!bitmap.isRecycled) bitmap.recycle() }
            }'''
if s.count(panel_anchor) != 1:
    raise SystemExit("Expected one panel conversion block before installing automatic zoom pages")
s=s.replace(panel_anchor,panel_replacement)
activity.write_text(s,encoding="utf-8")
print("Installed ONNX detector, full-panel text zoom pages and visual reading order.")
