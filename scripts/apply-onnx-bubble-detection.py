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
main.write_text(src.read_text(encoding="utf-8"),encoding="utf-8")
unit.write_text(test.read_text(encoding="utf-8"),encoding="utf-8")

gradle=root/"app/build.gradle.kts"
g=gradle.read_text(encoding="utf-8")
dep='implementation("com.microsoft.onnxruntime:onnxruntime-android:1.20.0")'
if dep not in g:
    marker='    debugImplementation("androidx.compose.ui:ui-tooling")'
    if marker not in g: raise SystemExit("Gradle dependency insertion point not found")
    g=g.replace(marker,"    "+dep+"\\n"+marker)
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
s=s.replace(state,state+'\\n    var bubbleThumbnails by remember { mutableStateOf<List<Bitmap>>(emptyList()) }',1)
clear='        panelThumbnails = emptyList()'
if clear not in s: raise SystemExit("Panel thumbnail reset not found")
s=s.replace(clear,clear+'\\n        bubbleThumbnails = emptyList()',1)
assign='            panelThumbnails = gallery?.thumbnails.orEmpty()\\n            preview = gallery?.selectedPage'
if assign not in s: raise SystemExit("Panel gallery assignment not found")
s=s.replace(assign,'            panelThumbnails = gallery?.thumbnails.orEmpty()\\n            bubbleThumbnails = gallery?.textZooms.orEmpty()\\n            preview = gallery?.selectedPage',1)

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
lineStart=s.rfind("\\n",0,pos)+1
helper='''    private var onnxBubbleDetector: OnnxBubbleDetector? = null

    private fun detectTextZooms(ctx: Context, panel: Bitmap): List<Bitmap> = runCatching {
        val detector = synchronized(this) {
            onnxBubbleDetector ?: OnnxBubbleDetector(ctx.applicationContext).also { onnxBubbleDetector = it }
        }
        val analysis = detector.detect(panel, 480, 800, includeFreeText = true)
        val crops = analysis.bubbles.filter { it.needsZoom }.take(6).mapNotNull { item ->
            val r = item.textRect
            if (r.width < 2 || r.height < 2) null else Bitmap.createBitmap(panel, r.left, r.top, r.width, r.height)
        }.toMutableList()
        analysis.freeText.take(2).forEach { item ->
            val r = item.rect
            if (r.width >= 2 && r.height >= 2) crops.add(Bitmap.createBitmap(panel, r.left, r.top, r.width, r.height))
        }
        crops
    }.getOrDefault(emptyList())

'''
s=s[:lineStart]+helper+s[lineStart:]
start=lineStart+len(helper)
end=s.find('    private fun renderPreview',start)
if end<0: raise SystemExit("panelGallery end marker not found")
block=s[start:end]
thumbs='        val thumbnails = mutableListOf<Bitmap>()'
if thumbs not in block: raise SystemExit("panelGallery thumbnail list not found")
block=block.replace(thumbs,thumbs+'\\n        val textZooms = mutableListOf<Bitmap>()',1)
cache='return ComicGallery(thumbs, if (page.exists()) BitmapFactory.decodeFile(page.absolutePath) else null)'
if cache in block:
    block=block.replace(cache,'val cachedPage = if (page.exists()) BitmapFactory.decodeFile(page.absolutePath) else null\\n            val cachedZooms = cachedPage?.let { detectTextZooms(ctx, it) }.orEmpty()\\n            return ComicGallery(thumbs, cachedPage, cachedZooms)',1)
pattern=r'(?m)^(\\s*)if \\(index == selectedIndex\\) selected = rendered else rendered.recycle\\(\\)$'
def replace_selected(m):
    indent=m.group(1)
    return indent+'if (index == selectedIndex) {\\n'+indent+'    selected = rendered\\n'+indent+'    textZooms.addAll(detectTextZooms(ctx, panel))\\n'+indent+'} else rendered.recycle()'
block,n=re.subn(pattern,replace_selected,block)
if n<1: raise SystemExit("Could not locate selected-panel rendering branches")
block=block.replace('return ComicGallery(thumbnails, selected)','return ComicGallery(thumbnails, selected, textZooms)')
if 'textZooms.addAll(detectTextZooms(ctx, panel))' not in block: raise SystemExit("ONNX inference was not inserted into panel gallery")
s=s[:start]+block+s[end:]
activity.write_text(s,encoding="utf-8")
print("Installed ONNX detector and integrated selected-panel text zooms into preview.")
