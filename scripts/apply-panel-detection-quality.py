from pathlib import Path

path = Path("app/src/main/java/com/xteink/tools/MainActivity.kt")
source = path.read_text()

old = """        val regions = split(PanelRegion(0, 0, width, height), 0)
            .filter { it.right - it.left >= minRegionWidth && it.bottom - it.top >= minRegionHeight }
        if (regions.size <= 1 || regions.size > maxPanels) return listOf(src)

        val result = mutableListOf<Bitmap>()
"""
new = """        val rawRegions = split(PanelRegion(0, 0, width, height), 0)
            .filter { it.right - it.left >= minRegionWidth && it.bottom - it.top >= minRegionHeight }
        if (rawRegions.size <= 1 || rawRegions.size > maxPanels) return listOf(src)

        // A recursive cut can occasionally isolate a thick black panel border.
        // Never emit a narrow, nearly uniform black strip as a panel: merge it
        // into the adjacent region with the longest shared edge instead.
        fun isBorderFragment(region: PanelRegion): Boolean {
            val rw = region.right - region.left
            val rh = region.bottom - region.top
            val areaRatio = rw.toFloat() * rh / (width.toFloat() * height)
            val aspect = rw.toFloat() / rh
            if (areaRatio > 0.10f || (aspect >= 0.22f && aspect <= 4.5f)) return false

            var dark = 0
            var count = 0
            var sum = 0.0
            var sumSquares = 0.0
            val stepX = max(1, rw / 80)
            val stepY = max(1, rh / 80)
            var y = region.top
            while (y < region.bottom) {
                var x = region.left
                while (x < region.right) {
                    val value = gray[y * width + x].toInt() and 0xff
                    if (value <= 24) dark++
                    sum += value
                    sumSquares += value.toDouble() * value
                    count++
                    x += stepX
                }
                y += stepY
            }
            if (count == 0) return false
            val mean = sum / count
            val variance = (sumSquares / count) - mean * mean
            val darkRatio = dark.toFloat() / count
            return darkRatio >= 0.90f && variance <= 260.0
        }

        val regions = rawRegions.toMutableList()
        var index = 0
        while (index < regions.size && regions.size > 1) {
            val fragment = regions[index]
            if (!isBorderFragment(fragment)) {
                index++
                continue
            }

            var bestIndex = -1
            var bestSharedEdge = -1
            for (candidateIndex in regions.indices) {
                if (candidateIndex == index) continue
                val candidate = regions[candidateIndex]
                val verticalOverlap = max(
                    0,
                    min(fragment.bottom, candidate.bottom) - max(fragment.top, candidate.top)
                )
                val horizontalOverlap = max(
                    0,
                    min(fragment.right, candidate.right) - max(fragment.left, candidate.left)
                )
                val verticalTouch = fragment.right == candidate.left || candidate.right == fragment.left
                val horizontalTouch = fragment.bottom == candidate.top || candidate.bottom == fragment.top
                val sharedEdge = when {
                    verticalTouch -> verticalOverlap
                    horizontalTouch -> horizontalOverlap
                    else -> 0
                }
                if (sharedEdge > bestSharedEdge) {
                    bestSharedEdge = sharedEdge
                    bestIndex = candidateIndex
                }
            }

            if (bestIndex >= 0 && bestSharedEdge > 0) {
                val neighbor = regions[bestIndex]
                regions[bestIndex] = PanelRegion(
                    min(fragment.left, neighbor.left),
                    min(fragment.top, neighbor.top),
                    max(fragment.right, neighbor.right),
                    max(fragment.bottom, neighbor.bottom)
                )
                regions.removeAt(index)
                if (bestIndex < index) index--
            } else {
                // Keep an isolated dark scene rather than deleting potentially valid artwork.
                index++
            }
        }

        if (regions.size <= 1 || regions.size > maxPanels) return listOf(src)

        val result = mutableListOf<Bitmap>()
"""
if source.count(old) != 1:
    raise SystemExit(f"Expected one panel-region block, found {source.count(old)}")
path.write_text(source.replace(old, new))
