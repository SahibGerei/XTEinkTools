package com.xteink.tools

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Multi-factor confidence estimate for a proposed panel layout.
 *
 * It cannot understand story semantics, but it can detect common geometric
 * failures: missing page areas, unsupported crop edges, duplicate/overlapping
 * boxes and unusable slivers. The score is used as a conservative rejection
 * signal, not as proof that a crop is semantically perfect.
 */
internal object PanelDetectionQualityEvaluator {
    data class Assessment(
        val score: Float,
        val coverage: Float,
        val largestHole: Float,
        val borderSupport: Float,
        val boundaryContinuity: Float,
        val sharedBoundarySupport: Float,
        val gutterSupport: Float,
        val internalBoundaryContinuity: Float,
        val strongInternalEdgeFraction: Float,
        val internalEdgeCount: Int,
        val weakInternalEdgeCount: Int,
        val topologySeamSupport: Float,
        val topologyJunctionSupport: Float,
        val topologySeamCount: Int,
        val selfIntersectingRegionCount: Int,
        val crossRegionBoundaryCrossingCount: Int,
        val geometry: Float,
        val overlap: Float,
        val readability: Float,
        val uncoveredContent: Float,
        val accepted: Boolean,
        val reasons: List<String>
    )

    fun assess(
        width: Int,
        height: Int,
        argb: IntArray,
        regions: List<PanelPageTypeRouter.Region>
    ): Assessment {
        require(width > 0 && height > 0 && argb.size >= width * height)
        val cover = PanelDetectionCoverageGuard.assess(width, height, regions)
        if (regions.size < 2) {
            return Assessment(
                score = 0f,
                coverage = cover.coverage,
                largestHole = cover.largestHole,
                borderSupport = 0f,
                boundaryContinuity = 0f,
                sharedBoundarySupport = 0f,
                gutterSupport = 0f,
                internalBoundaryContinuity = 0f,
                strongInternalEdgeFraction = 0f,
                internalEdgeCount = 0,
                weakInternalEdgeCount = 0,
                topologySeamSupport = 0f,
                topologyJunctionSupport = 0f,
                topologySeamCount = 0,
                selfIntersectingRegionCount = 0,
                crossRegionBoundaryCrossingCount = 0,
                geometry = 0f,
                overlap = 0f,
                readability = 1f,
                uncoveredContent = 1f,
                accepted = false,
                reasons = listOf("fewer_than_two_regions")
            )
        }

        fun gray(x: Int, y: Int): Int {
            val c = argb[y.coerceIn(0, height - 1) * width + x.coerceIn(0, width - 1)]
            return ((c ushr 16 and 255) * 299 + (c ushr 8 and 255) * 587 + (c and 255) * 114) / 1000
        }

        // Score each proposed crop edge by coherent contrast along its length.
        // Unlike a single local gradient hit, continuity rewards long border-like
        // runs and penalizes edges that merely cross arbitrary artwork.
        var edgeHits = 0
        var edgeSamples = 0
        var coherentSideScore = 0.0
        var sideCount = 0
        for (r in regions) {
            val corners = if (r.polygon.size >= 4) r.polygon else listOf(
                PanelDetectionQuadrilateralEngine.Point(r.left, r.top),
                PanelDetectionQuadrilateralEngine.Point(r.right, r.top),
                PanelDetectionQuadrilateralEngine.Point(r.right, r.bottom),
                PanelDetectionQuadrilateralEngine.Point(r.left, r.bottom)
            )
            for (i in corners.indices) {
                val p0 = corners[i]
                val p1 = corners[(i + 1) % corners.size]
                val dx = (p1.x - p0.x).toDouble()
                val dy = (p1.y - p0.y).toDouble()
                val length = kotlin.math.sqrt(dx * dx + dy * dy)
                if (length < 12.0) continue
                val nx = -dy / length
                val ny = dx / length
                val samples = max(12, min(160, (length / 5.0).toInt()))
                var run = 0
                var longestRun = 0
                var sideHits = 0
                for (s in 0 until samples) {
                    val f = (s + 0.5) / samples
                    val x = (p0.x + dx * f).toInt()
                    val y = (p0.y + dy * f).toInt()
                    val ax = (x + nx * 2.0).toInt().coerceIn(0, width - 1)
                    val ay = (y + ny * 2.0).toInt().coerceIn(0, height - 1)
                    val bx = (x - nx * 2.0).toInt().coerceIn(0, width - 1)
                    val by = (y - ny * 2.0).toInt().coerceIn(0, height - 1)
                    val hit = abs(gray(ax, ay) - gray(bx, by)) >= 28
                    edgeSamples++
                    if (hit) {
                        edgeHits++
                        sideHits++
                        run++
                        longestRun = max(longestRun, run)
                    } else run = 0
                }
                val hitRatio = sideHits.toFloat() / samples
                val runRatio = longestRun.toFloat() / samples
                // Ignore page perimeter edges; they are not evidence of an internal panel border.
                val isPageEdge = (p0.x <= 2 && p1.x <= 2) ||
                    (p0.x >= width - 3 && p1.x >= width - 3) ||
                    (p0.y <= 2 && p1.y <= 2) ||
                    (p0.y >= height - 3 && p1.y >= height - 3)
                if (!isPageEdge) {
                    coherentSideScore += (runRatio * 0.7f + hitRatio * 0.3f)
                    sideCount++
                }
            }
        }
        val borderSupport = if (edgeSamples == 0) 0.5f else edgeHits.toFloat() / edgeSamples
        val boundaryContinuity = if (sideCount == 0) 0.5f else (coherentSideScore / sideCount).toFloat()

        // Diagnostic-only: measure whether internal crop edges have matching
        // edges on neighboring regions, and whether the seam pixel is neutral.
        // These metrics do not affect acceptance or modify any detector output.
        var internalEdgeLength = 0.0
        var matchedEdgeLength = 0.0
        var gutterSamples = 0
        var neutralGutterSamples = 0
        val edgeTolerance = 6
        for (i in regions.indices) {
            val a = regions[i]
            data class Edge(val horizontal: Boolean, val start: Int, val fixed: Int, val length: Int)
            val edges = listOf(
                Edge(true, a.left, a.top, a.right - a.left),
                Edge(true, a.left, a.bottom, a.right - a.left),
                Edge(false, a.top, a.left, a.bottom - a.top),
                Edge(false, a.top, a.right, a.bottom - a.top)
            )
            for ((horizontal, start, fixed, length) in edges) {
                if (length <= 0) continue
                val outer = if (horizontal) fixed <= 2 || fixed >= height - 3
                    else fixed <= 2 || fixed >= width - 3
                if (outer) continue
                internalEdgeLength += length.toDouble()
                var bestOverlap = 0
                var bestRegion: PanelPageTypeRouter.Region? = null
                for (j in regions.indices) {
                    if (i == j) continue
                    val b = regions[j]
                    val otherFixed = if (horizontal) {
                        minOf(abs(b.top - fixed), abs(b.bottom - fixed))
                    } else {
                        minOf(abs(b.left - fixed), abs(b.right - fixed))
                    }
                    if (otherFixed > edgeTolerance) continue
                    val bStart = if (horizontal) b.left else b.top
                    val bEnd = if (horizontal) b.right else b.bottom
                    val overlap = max(0, min(start + length, bEnd) - max(start, bStart))
                    if (overlap > bestOverlap) {
                        bestOverlap = overlap
                        bestRegion = b
                    }
                }
                if (bestRegion != null && bestOverlap >= (length * 0.25).toInt()) {
                    matchedEdgeLength += bestOverlap.toDouble()
                    val b = bestRegion
                    val bStart = if (horizontal) b.left else b.top
                    val bEnd = if (horizontal) b.right else b.bottom
                    val from = max(start, bStart)
                    val until = min(start + length, bEnd)
                    val step = max(1, (until - from) / 80)
                    var pos = from
                    while (pos < until) {
                        val x = if (horizontal) pos else fixed
                        val y = if (horizontal) fixed else pos
                        val seam = gray(x, y)
                        gutterSamples++
                        if (seam >= 220 || seam <= 45) neutralGutterSamples++
                        pos += step
                    }
                }
            }
        }
        val sharedBoundarySupport = if (internalEdgeLength <= 0.0) 0f
            else (matchedEdgeLength / internalEdgeLength).toFloat().coerceIn(0f, 1f)
        val gutterSupport = if (gutterSamples == 0) 0f
            else neutralGutterSamples.toFloat() / gutterSamples

        // Diagnostic-only audit of actual internal crop seams. A seam counts only
        // where another region shares a collinear edge over a meaningful extent.
        // For each shared segment, measure contrast across its normal and the
        // longest uninterrupted run. This separates a long coherent panel rule
        // from isolated artwork edges that happen to touch a crop boundary.
        data class InternalEdge(val horizontal: Boolean, val fixed: Int, val start: Int, val end: Int)
        var internalEdgeCount = 0
        var weakInternalEdgeCount = 0
        var auditedEdgeLength = 0
        var continuityLengthSum = 0.0
        var strongEdgeLength = 0
        for (i in regions.indices) {
            val a = regions[i]
            val sides = listOf(
                InternalEdge(true, a.top, a.left, a.right),
                InternalEdge(true, a.bottom, a.left, a.right),
                InternalEdge(false, a.left, a.top, a.bottom),
                InternalEdge(false, a.right, a.top, a.bottom)
            )
            for (edge in sides) {
                val pageEdge = if (edge.horizontal) edge.fixed <= 2 || edge.fixed >= height - 3
                    else edge.fixed <= 2 || edge.fixed >= width - 3
                if (pageEdge) continue
                var bestStart = edge.start
                var bestEnd = edge.start
                for (j in regions.indices) {
                    if (i == j) continue
                    val b = regions[j]
                    val fixedGap = if (edge.horizontal)
                        min(abs(b.top - edge.fixed), abs(b.bottom - edge.fixed))
                    else min(abs(b.left - edge.fixed), abs(b.right - edge.fixed))
                    if (fixedGap > edgeTolerance) continue
                    val otherStart = if (edge.horizontal) b.left else b.top
                    val otherEnd = if (edge.horizontal) b.right else b.bottom
                    val overlapStart = max(edge.start, otherStart)
                    val overlapEnd = min(edge.end, otherEnd)
                    if (overlapEnd - overlapStart > bestEnd - bestStart) {
                        bestStart = overlapStart
                        bestEnd = overlapEnd
                    }
                }
                val span = bestEnd - bestStart
                if (span < max(12, ((edge.end - edge.start) * 0.25).toInt())) continue
                val samples = max(12, min(160, (span / 5.0).toInt()))
                var hits = 0
                var run = 0
                var longestRun = 0
                for (sampleIndex in 0 until samples) {
                    val f = (sampleIndex + 0.5) / samples
                    val position = (bestStart + span * f).toInt()
                    val x1 = if (edge.horizontal) position else edge.fixed - 2
                    val y1 = if (edge.horizontal) edge.fixed - 2 else position
                    val x2 = if (edge.horizontal) position else edge.fixed + 2
                    val y2 = if (edge.horizontal) edge.fixed + 2 else position
                    val hit = abs(gray(x1, y1) - gray(x2, y2)) >= 28
                    if (hit) { hits++; run++; longestRun = max(longestRun, run) } else run = 0
                }
                val hitRatio = hits.toFloat() / samples
                val runRatio = longestRun.toFloat() / samples
                internalEdgeCount++
                auditedEdgeLength += span
                continuityLengthSum += runRatio * span
                if (hitRatio >= 0.22f && runRatio >= 0.16f) strongEdgeLength += span
                else weakInternalEdgeCount++
            }
        }
        val internalBoundaryContinuity = if (auditedEdgeLength == 0) 0f
            else (continuityLengthSum / auditedEdgeLength).toFloat()
        val strongInternalEdgeFraction = if (auditedEdgeLength == 0) 0f
            else strongEdgeLength.toFloat() / auditedEdgeLength

        // Diagnostic-only topology audit: match coincident sides across regions,
        // then test whether shared seam endpoints meet other seams (including T-junctions).
        data class Seam(val ax: Double, val ay: Double, val bx: Double, val by: Double)
        data class Side(val x1: Double, val y1: Double, val x2: Double, val y2: Double, val region: Int)
        val sides = mutableListOf<Side>()
        for ((regionIndex, region) in regions.withIndex()) {
            val points = if (region.polygon.size >= 4) region.polygon else listOf(
                PanelDetectionQuadrilateralEngine.Point(region.left, region.top),
                PanelDetectionQuadrilateralEngine.Point(region.right, region.top),
                PanelDetectionQuadrilateralEngine.Point(region.right, region.bottom),
                PanelDetectionQuadrilateralEngine.Point(region.left, region.bottom)
            )
            for (k in points.indices) {
                val p = points[k]; val q = points[(k + 1) % points.size]
                val pageEdge = (p.x <= 2 && q.x <= 2) || (p.x >= width - 3 && q.x >= width - 3) ||
                    (p.y <= 2 && q.y <= 2) || (p.y >= height - 3 && q.y >= height - 3)
                if (!pageEdge && kotlin.math.hypot((q.x-p.x).toDouble(), (q.y-p.y).toDouble()) >= 12.0)
                    sides += Side(p.x.toDouble(), p.y.toDouble(), q.x.toDouble(), q.y.toDouble(), regionIndex)
            }
        }
        fun pointSegmentDistance(px: Double, py: Double, s: Side): Double {
            val dx=s.x2-s.x1; val dy=s.y2-s.y1; val d=dx*dx+dy*dy
            val t=if (d<=0.0) 0.0 else (((px-s.x1)*dx+(py-s.y1)*dy)/d).coerceIn(0.0,1.0)
            return kotlin.math.hypot(px-(s.x1+t*dx), py-(s.y1+t*dy))
        }
        val seams = mutableListOf<Seam>()
        var totalInternalSideLength = 0.0
        for (s in sides) totalInternalSideLength += kotlin.math.hypot(s.x2-s.x1, s.y2-s.y1)
        for (i in sides.indices) for (j in i+1 until sides.size) {
            val a=sides[i]; val b=sides[j]; if (a.region==b.region) continue
            val dx=a.x2-a.x1; val dy=a.y2-a.y1; val al=kotlin.math.hypot(dx,dy)
            val bx=b.x2-b.x1; val by=b.y2-b.y1; val bl=kotlin.math.hypot(bx,by)
            if (al<12.0 || bl<12.0 || abs(dx*by-dy*bx)/(al*bl)>0.14) continue
            if (abs(dx*(b.y1-a.y1)-dy*(b.x1-a.x1))/al > 8.0) continue
            val ux=dx/al; val uy=dy/al
            val p0=(b.x1-a.x1)*ux+(b.y1-a.y1)*uy
            val p1=(b.x2-a.x1)*ux+(b.y2-a.y1)*uy
            val lo=max(0.0,min(p0,p1)); val hi=min(al,max(p0,p1))
            if (hi-lo < max(12.0,min(al,bl)*0.22)) continue
            seams += Seam(a.x1+ux*lo,a.y1+uy*lo,a.x1+ux*hi,a.y1+uy*hi)
        }
        // Audit actual corner/T-junction contacts between boundaries belonging
        // to different regions. Do not restrict the search to endpoints of
        // collinear shared seams: a panel divider commonly terminates against
        // the middle of another divider (a T-junction).
        var connectedBoundaryEndpoints = 0
        var eligibleBoundaryEndpoints = 0
        for (i in sides.indices) {
            val a = sides[i]
            val ax = a.x2 - a.x1
            val ay = a.y2 - a.y1
            val aLength = kotlin.math.hypot(ax, ay)
            for ((px, py) in listOf(a.x1 to a.y1, a.x2 to a.y2)) {
                if (px <= 2.0 || px >= width - 3.0 || py <= 2.0 || py >= height - 3.0) continue
                eligibleBoundaryEndpoints++
                val connected = sides.indices.any { j ->
                    if (i == j || sides[j].region == a.region) false
                    else {
                        val b = sides[j]
                        val bx = b.x2 - b.x1
                        val by = b.y2 - b.y1
                        val bLength = kotlin.math.hypot(bx, by)
                        val nonParallel = aLength > 0.0 && bLength > 0.0 &&
                            abs(ax * by - ay * bx) / (aLength * bLength) >= 0.20
                        nonParallel && pointSegmentDistance(px, py, b) <= 10.0
                    }
                }
                if (connected) connectedBoundaryEndpoints++
            }
        }
        val topologyJunctionSupport = if (eligibleBoundaryEndpoints == 0) 0f
            else connectedBoundaryEndpoints.toFloat() / eligibleBoundaryEndpoints
        val topologySeamSupport=if (totalInternalSideLength<=0.0) 0f else
            (seams.sumOf { kotlin.math.hypot(it.bx-it.ax,it.by-it.ay) }/totalInternalSideLength).toFloat().coerceIn(0f,1f)
        val topologySeamCount=seams.size

        // Diagnostic-only contour integrity audit. Count self-crossings inside
        // each proposed polygon and proper crossings between different regions.
        // Endpoint touches and collinear shared gutters are intentionally not
        // counted as crossings: those are valid panel junctions.
        fun properSegmentCrossing(
            ax: Double, ay: Double, bx: Double, by: Double,
            cx: Double, cy: Double, dx: Double, dy: Double
        ): Boolean {
            fun orient(px: Double, py: Double, qx: Double, qy: Double, rx: Double, ry: Double) =
                (qx - px) * (ry - py) - (qy - py) * (rx - px)
            val o1 = orient(ax, ay, bx, by, cx, cy)
            val o2 = orient(ax, ay, bx, by, dx, dy)
            val o3 = orient(cx, cy, dx, dy, ax, ay)
            val o4 = orient(cx, cy, dx, dy, bx, by)
            val eps = 1e-6
            return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
                ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
        }
        val regionContours = regions.map { region ->
            if (region.polygon.size >= 3) region.polygon
            else listOf(
                PanelDetectionQuadrilateralEngine.Point(region.left, region.top),
                PanelDetectionQuadrilateralEngine.Point(region.right, region.top),
                PanelDetectionQuadrilateralEngine.Point(region.right, region.bottom),
                PanelDetectionQuadrilateralEngine.Point(region.left, region.bottom)
            )
        }
        var selfIntersectingRegionCount = 0
        for (points in regionContours) {
            var selfCrossings = 0
            for (i in points.indices) {
                val a = points[i]
                val b = points[(i + 1) % points.size]
                for (j in i + 1 until points.size) {
                    // Adjacent edges share a legitimate vertex; skip them.
                    if (j == i || j == (i + 1) % points.size || (j + 1) % points.size == i) continue
                    val c = points[j]
                    val d = points[(j + 1) % points.size]
                    if (properSegmentCrossing(a.x.toDouble(), a.y.toDouble(), b.x.toDouble(), b.y.toDouble(),
                            c.x.toDouble(), c.y.toDouble(), d.x.toDouble(), d.y.toDouble())) selfCrossings++
                }
            }
            if (selfCrossings > 0) selfIntersectingRegionCount++
        }
        var crossRegionBoundaryCrossingCount = 0
        for (i in regionContours.indices) for (j in i + 1 until regionContours.size) {
            val aPoints = regionContours[i]
            val bPoints = regionContours[j]
            for (ai in aPoints.indices) {
                val a0 = aPoints[ai]
                val a1 = aPoints[(ai + 1) % aPoints.size]
                for (bi in bPoints.indices) {
                    val b0 = bPoints[bi]
                    val b1 = bPoints[(bi + 1) % bPoints.size]
                    if (properSegmentCrossing(a0.x.toDouble(), a0.y.toDouble(), a1.x.toDouble(), a1.y.toDouble(),
                            b0.x.toDouble(), b0.y.toDouble(), b1.x.toDouble(), b1.y.toDouble())) {
                        crossRegionBoundaryCrossingCount++
                    }
                }
            }
        }
        // Geometric coverage alone can mistake a missing panel for a harmless
        // white gutter. Measure dense image content that falls outside all crops.
        // Sparse, thin separator lines are ignored so real gutters do not count
        // as lost artwork.
        val gridColumns = 32
        val gridRows = 44
        var denseInk = 0
        var denseUncoveredInk = 0
        fun insideCrop(x: Int, y: Int): Boolean =
            regions.any { x >= it.left && x < it.right && y >= it.top && y < it.bottom }
        fun besideCropEdge(x: Int, y: Int): Boolean {
            val margin = 4
            return regions.any { r ->
                val inX = x >= r.left - margin && x < r.right + margin
                val inY = y >= r.top - margin && y < r.bottom + margin
                inX && inY && (
                    abs(x - r.left) <= margin || abs(x - r.right) <= margin ||
                    abs(y - r.top) <= margin || abs(y - r.bottom) <= margin
                )
            }
        }
        // Sample a compact grid instead of allocating a page-sized mask. The
        // evaluator runs repeatedly while ranking candidate layouts, so this
        // keeps the added content check cheap enough for Android.
        for (gy in 0 until gridRows) {
            val y0 = gy * height / gridRows
            val y1 = (gy + 1) * height / gridRows
            for (gx in 0 until gridColumns) {
                val x0 = gx * width / gridColumns
                val x1 = (gx + 1) * width / gridColumns
                var ink = 0
                var outside = 0
                var sampled = 0
                for (y in y0 until y1 step 4) for (x in x0 until x1 step 4) {
                    sampled++
                    if (gray(x, y) < 185) {
                        ink++
                        if (!insideCrop(x, y) && !besideCropEdge(x, y)) outside++
                    }
                }
                if (sampled > 0 && ink.toFloat() / sampled >= 0.10f) {
                    denseInk += ink
                    denseUncoveredInk += outside
                }
            }
        }
        val uncoveredContent = if (denseInk == 0) 0f else denseUncoveredInk.toFloat() / denseInk

        val pageArea = width.toDouble() * height
        val aspectScores = regions.map { r ->
            val rw = max(1, r.right - r.left).toDouble()
            val rh = max(1, r.bottom - r.top).toDouble()
            val ratio = max(rw / rh, rh / rw)
            when {
                ratio <= 3.8 -> 1f
                ratio >= 7.0 -> 0f
                else -> (7.0 - ratio).toFloat() / 3.2f
            }
        }
        val areaScores = regions.map { r ->
            val fraction = ((r.right - r.left).coerceAtLeast(0).toDouble() *
                (r.bottom - r.top).coerceAtLeast(0)) / pageArea
            when {
                fraction >= 0.018 -> 1f
                fraction <= 0.004 -> 0f
                else -> ((fraction - 0.004) / 0.014).toFloat()
            }
        }
        val geometry = ((aspectScores.average() + areaScores.average()) / 2.0).toFloat()

        var overlapPenalty = 0f
        var comparisons = 0
        for (i in regions.indices) for (j in i + 1 until regions.size) {
            val a = regions[i]
            val b = regions[j]
            val iw = max(0, min(a.right, b.right) - max(a.left, b.left))
            val ih = max(0, min(a.bottom, b.bottom) - max(a.top, b.top))
            val intersection = iw.toDouble() * ih
            val areaA = max(1, a.right - a.left).toDouble() * max(1, a.bottom - a.top)
            val areaB = max(1, b.right - b.left).toDouble() * max(1, b.bottom - b.top)
            overlapPenalty += (intersection / min(areaA, areaB)).toFloat()
            comparisons++
        }
        val overlap = if (comparisons == 0) 0f else (overlapPenalty / comparisons).coerceIn(0f, 1f)

        val tinyCount = regions.count { r ->
            (r.right - r.left).coerceAtLeast(0).toDouble() *
                (r.bottom - r.top).coerceAtLeast(0) < pageArea * 0.008
        }
        val readability = (1f - tinyCount.toFloat() / regions.size).coerceIn(0f, 1f)
        val score = (cover.coverage * 0.30f +
            borderSupport * 0.10f +
            boundaryContinuity * 0.15f +
            geometry * 0.15f +
            (1f - overlap) * 0.15f +
            readability * 0.15f).coerceIn(0f, 1f)

        val reasons = mutableListOf<String>()
        if (cover.coverage < 0.42f) reasons += "low_page_coverage"
        if (cover.largestHole > 0.20f) reasons += "large_uncovered_area"
        if (uncoveredContent > 0.24f) reasons += "dense_content_outside_crops"
        if (overlap > 0.40f) reasons += "excessive_region_overlap"
        if (readability < 0.50f) reasons += "too_many_small_regions"
        if (borderSupport < 0.06f) reasons += "weak_crop_boundary_evidence"
        if (boundaryContinuity < 0.12f) reasons += "no_coherent_panel_border"
        if (score < 0.40f) reasons += "low_combined_score"

        val accepted = cover.coverage >= 0.42f &&
            cover.largestHole <= 0.20f &&
            overlap <= 0.40f &&
            readability >= 0.50f &&
            boundaryContinuity >= 0.12f &&
            uncoveredContent <= 0.24f &&
            score >= 0.40f
        return Assessment(score, cover.coverage, cover.largestHole, borderSupport,
            boundaryContinuity, sharedBoundarySupport, gutterSupport,
            internalBoundaryContinuity, strongInternalEdgeFraction, internalEdgeCount, weakInternalEdgeCount,
            topologySeamSupport, topologyJunctionSupport, topologySeamCount, selfIntersectingRegionCount, crossRegionBoundaryCrossingCount, geometry, overlap, readability, uncoveredContent, accepted, reasons)
    }
}
