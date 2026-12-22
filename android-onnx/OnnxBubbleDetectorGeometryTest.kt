package com.xteink.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class OnnxBubbleDetectorGeometryTest {
    @Test fun textAreaInsideBubbleHasExpectedOverlap() {
        val b=OnnxBubbleDetector.Rect(10,10,210,160)
        val t=OnnxBubbleDetector.Rect(50,45,170,100)
        assertTrue(overlap(t,b)>=0.45f)
    }
    @Test fun disjointTextAreaHasNoOverlap() {
        val b=OnnxBubbleDetector.Rect(10,10,100,100)
        val t=OnnxBubbleDetector.Rect(120,120,180,160)
        assertEquals(0f,overlap(t,b),0.0001f)
    }
    private fun overlap(a:OnnxBubbleDetector.Rect,b:OnnxBubbleDetector.Rect):Float {
        val w=maxOf(0,minOf(a.right,b.right)-maxOf(a.left,b.left))
        val h=maxOf(0,minOf(a.bottom,b.bottom)-maxOf(a.top,b.top))
        return w.toFloat()*h/maxOf(1L,a.area).toFloat()
    }
}
