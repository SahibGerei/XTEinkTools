package com.xteink.tools

/**
 * Dependency-free smoke test. Run with:
 * kotlinc PanelFragmentMergeGate.kt PanelFragmentMergeGateSmokeTest.kt -include-runtime -d gate-test.jar
 * java -jar gate-test.jar
 */
fun main() {
    fun accepts(name: String, overlapY: Int, height: Int, expected: Boolean) {
        val actual = PanelFragmentMergeGate.shouldMerge(
            0, 0, 100, height,
            0, height - overlapY, 100, height * 2 - overlapY,
            100, height * 2
        )
        check(actual == expected) {
            "$name: expected shouldMerge=$expected, got $actual (overlap=$overlapY/$height)"
        }
        println("PASS $name: shouldMerge=$actual")
    }

    // The false positive observed on Custom-order: 12% vertical overlap.
    accepts("12% overlap rejected", 120, 1000, false)

    // Exact lower boundary of the proposed gate.
    accepts("15% overlap accepted", 150, 1000, true)

    // Useful Custom-order merge: approximately 23.45% vertical overlap.
    accepts("23.45% useful overlap retained", 2345, 10000, true)

    // Just below the threshold must remain rejected.
    accepts("14.9% overlap rejected", 149, 1000, false)

    println("Panel fragment merge gate: ALL TESTS PASSED")
}
