package com.xteink.tools

import android.content.Context
import android.graphics.Bitmap
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.io.File
import java.lang.reflect.Array
import java.nio.FloatBuffer
import java.nio.LongBuffer
import kotlin.math.max
import kotlin.math.min

/** Offline ONNX detector. Classes: 0=bubble, 1=inner text, 2=free text/SFX. */
class OnnxBubbleDetector(context: Context) : AutoCloseable {
    data class Rect(val left:Int,val top:Int,val right:Int,val bottom:Int) {
        val width get()=right-left
        val height get()=bottom-top
        val area get()=width.toLong()*height
    }
    data class Detection(val classId:Int,val score:Float,val rect:Rect)
    data class Bubble(
        val rect:Rect,val textRect:Rect,val confidence:Float,val medianGlyphHeightPx:Float,
        val renderedGlyphHeightPx:Float,val needsZoom:Boolean,val kind:String
    )
    data class PageResult(val bubbles:List<Bubble>,val freeText:List<Detection>,val inferenceMs:Long)

    private val env=OrtEnvironment.getEnvironment()
    private val model=File(context.cacheDir,"detector-v4-s_int8.onnx")
    private val session:OrtSession

    init {
        if(!model.exists() || model.length()==0L) {
            context.assets.open("models/detector-v4-s_int8.onnx").use { input ->
                model.outputStream().use { output -> input.copyTo(output) }
            }
        }
        val options=OrtSession.SessionOptions().apply {
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            setIntraOpNumThreads(2)
        }
        session=env.createSession(model.absolutePath,options)
        options.close()
        check(session.inputNames.containsAll(listOf("images","orig_target_sizes"))) { "Unexpected ONNX inputs" }
        check(session.outputNames.containsAll(listOf("labels","boxes","scores"))) { "Unexpected ONNX outputs" }
    }

    fun detect(bitmap:Bitmap,deviceWidth:Int,deviceHeight:Int,minReadableGlyphPx:Float=11f,includeFreeText:Boolean=false):PageResult {
        require(deviceWidth>0 && deviceHeight>0)
        val n=640
        // Match the Web/Windows detector preprocessing: preserve aspect ratio and letterbox.
        val scale=min(n.toFloat()/bitmap.width,n.toFloat()/bitmap.height)
        val targetW=max(1,(bitmap.width*scale).toInt())
        val targetH=max(1,(bitmap.height*scale).toInt())
        val padX=(n-targetW)/2f
        val padY=(n-targetH)/2f
        val modelBitmap=Bitmap.createBitmap(n,n,Bitmap.Config.ARGB_8888)
        android.graphics.Canvas(modelBitmap).apply {
            drawColor(android.graphics.Color.WHITE)
            val paint=android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG or android.graphics.Paint.FILTER_BITMAP_FLAG)
            drawBitmap(bitmap,null,android.graphics.RectF(padX,padY,padX+targetW,padY+targetH),paint)
        }
        val pixels=IntArray(n*n)
        modelBitmap.getPixels(pixels,0,n,0,0,n,n)
        modelBitmap.recycle()
        val plane=n*n
        val chw=FloatArray(plane*3)
        for(i in pixels.indices) {
            val c=pixels[i]
            chw[i]=((c ushr 16) and 255)/255f
            chw[plane+i]=((c ushr 8) and 255)/255f
            chw[2*plane+i]=(c and 255)/255f
        }
        val image=OnnxTensor.createTensor(env,FloatBuffer.wrap(chw),longArrayOf(1,3,n.toLong(),n.toLong()))
        val originalSize=OnnxTensor.createTensor(env,LongBuffer.wrap(longArrayOf(n.toLong(),n.toLong())),longArrayOf(1,2))
        val started=System.nanoTime()
        val result=try { session.run(mapOf("images" to image,"orig_target_sizes" to originalSize)) }
        finally { image.close(); originalSize.close() }
        val elapsed=(System.nanoTime()-started)/1_000_000L
        val raw=try {
            val labels=flatten(result.get("labels").get().value).map { it.toInt() }
            val boxes=flatten(result.get("boxes").get().value).map { it.toFloat() }
            val scores=flatten(result.get("scores").get().value).map { it.toFloat() }
            val count=min(scores.size,min(labels.size,boxes.size/4))
            val found=ArrayList<Detection>()
            for(i in 0 until count) {
                if(scores[i]<0.30f || labels[i] !in 0..2) continue
                val r=clamp(Rect(
                    ((boxes[i*4]-padX)/scale).toInt(),((boxes[i*4+1]-padY)/scale).toInt(),
                    ((boxes[i*4+2]-padX)/scale).toInt(),((boxes[i*4+3]-padY)/scale).toInt()
                ),bitmap.width,bitmap.height)
                if(r.width>=12 && r.height>=12) found.add(Detection(labels[i],scores[i],r))
            }
            suppress(found)
        } finally { result.close() }

        val bubbles=raw.filter { it.classId==0 && it.score>=0.35f }
        val text=raw.filter { it.classId==1 }
        val free=raw.filter { it.classId==2 && it.score>=0.55f }
        // Each inner text box is assigned to only its best-overlap speech bubble.
        val assigned=HashMap<Int,MutableList<Detection>>()
        text.forEach { t ->
            val owner=bubbles.mapIndexedNotNull { i,b ->
                val overlap=intersection(t.rect,b.rect)/max(1L,t.rect.area).toFloat()
                if(overlap>=0.30f) i to overlap else null
            }.maxByOrNull { it.second }?.first
            if(owner!=null) assigned.getOrPut(owner){ mutableListOf() }.add(t)
        }
        val foundBubbles=bubbles.mapIndexedNotNull { i,b ->
            val inner=assigned[i].orEmpty()
            if(inner.isEmpty() && b.score<0.60f) return@mapIndexedNotNull null
            val tr=if(inner.isEmpty()) b.rect else clamp(Rect(
                inner.minOf{it.rect.left}-10,inner.minOf{it.rect.top}-10,
                inner.maxOf{it.rect.right}+10,inner.maxOf{it.rect.bottom}+10
            ),bitmap.width,bitmap.height).let { q ->
                Rect(max(b.rect.left,q.left),max(b.rect.top,q.top),min(b.rect.right,q.right),min(b.rect.bottom,q.bottom))
            }
            makeBubble(bitmap,b.rect,tr,b.score,"bubble",deviceWidth,deviceHeight,minReadableGlyphPx)
        }
        val orphan=text.filter { t -> assigned.values.none { list -> list.any { it===t } } && t.score>=0.55f }
            .map { t ->
                val r=clamp(Rect(t.rect.left-14,t.rect.top-14,t.rect.right+14,t.rect.bottom+14),bitmap.width,bitmap.height)
                makeBubble(bitmap,r,t.rect,t.score,"text",deviceWidth,deviceHeight,minReadableGlyphPx)
            }
        return PageResult((foundBubbles+orphan).sortedWith(compareBy<Bubble>{it.rect.top}.thenBy{it.rect.left}),
            if(includeFreeText) free else emptyList(),elapsed)
    }

    private fun makeBubble(bitmap:Bitmap,box:Rect,text:Rect,score:Float,kind:String,dw:Int,dh:Int,minGlyph:Float):Bubble {
        val glyph=estimateGlyph(bitmap,text)
        val fit=min(dw.toFloat()/bitmap.width,dh.toFloat()/bitmap.height)
        val rendered=glyph*fit
        return Bubble(box,text,score,glyph,rendered,rendered<minGlyph,kind)
    }
    private fun estimateGlyph(bitmap:Bitmap,r0:Rect):Float {
        val r=clamp(r0,bitmap.width,bitmap.height)
        if(r.width<6 || r.height<6) return max(7f,min(r.width,r.height)*0.45f)
        val p=IntArray(r.width*r.height)
        bitmap.getPixels(p,0,r.width,r.left,r.top,r.width,r.height)
        val lum=IntArray(p.size){i -> val c=p[i]; (((c ushr 16 and 255)*299+(c ushr 8 and 255)*587+(c and 255)*114)/1000)}
        val lo=lum.minOrNull()?:0
        val hi=lum.maxOrNull()?:255
        val threshold=lo+(hi-lo)*0.45f
        val rows=IntArray(r.height)
        for(y in 0 until r.height) for(x in 0 until r.width) if(lum[y*r.width+x]<=threshold) rows[y]++
        val floor=max(2,((rows.maxOrNull()?:0)*0.14f).toInt())
        val bands=ArrayList<Int>(); var start=-1
        for(y in rows.indices) {
            if(rows[y]>=floor && start<0) start=y
            if((rows[y]<floor || y==rows.lastIndex) && start>=0) {
                val end=if(rows[y]<floor) y else y+1
                if(end-start>=4) bands.add(end-start)
                start=-1
            }
        }
        return if(bands.isNotEmpty()) bands.sorted()[bands.size/2].toFloat().coerceIn(7f,48f)
        else (min(r.width,r.height)*0.45f).coerceIn(8f,32f)
    }
    private fun suppress(input:List<Detection>):List<Detection> {
        val kept=ArrayList<Detection>()
        input.sortedByDescending{it.score}.forEach { d ->
            if(kept.none{it.classId==d.classId && iou(it.rect,d.rect)>=0.55f}) kept.add(d)
        }
        return kept
    }
    private fun clamp(r:Rect,w:Int,h:Int):Rect {
        val l=r.left.coerceIn(0,w-1); val t=r.top.coerceIn(0,h-1)
        return Rect(l,t,r.right.coerceIn(l+1,w),r.bottom.coerceIn(t+1,h))
    }
    private fun intersection(a:Rect,b:Rect):Float {
        return max(0,min(a.right,b.right)-max(a.left,b.left)).toFloat()*
            max(0,min(a.bottom,b.bottom)-max(a.top,b.top))
    }
    private fun iou(a:Rect,b:Rect):Float {
        val x=intersection(a,b)
        val union=(a.area+b.area).toFloat()-x
        return if(x<=0f) 0f else x/union.coerceAtLeast(1f)
    }
    private fun flatten(v:Any?):List<Number> {
        if(v==null) return emptyList()
        if(v is Number) return listOf(v)
        if(!v.javaClass.isArray) return emptyList()
        val out=ArrayList<Number>()
        for(i in 0 until Array.getLength(v)) out.addAll(flatten(Array.get(v,i)))
        return out
    }
    override fun close(){ session.close() }
}
