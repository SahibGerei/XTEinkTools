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

    accepts("12% overlap rejected", 120, 1000, false)
    accepts("15% overlap accepted", 150, 1000, true)
    accepts("14.9% overlap rejected", 149, 1000, false)

    // Reproduce the useful Custom-order merge more closely:
    // 72.32% horizontal overlap and 23.45% vertical overlap.
    val usefulMerge = PanelFragmentMergeGate.shouldMerge(
        0, 0, 10000, 10000,
        2768, 7655, 12768, 17655,
        20000, 20000
    )
    check(usefulMerge) {
        "72.32% X / 23.45% Y useful merge should remain accepted"
    }
    println("PASS Custom-order useful merge (72.32% X / 23.45% Y): shouldMerge=true")

    println("Panel fragment merge gate: ALL TESTS PASSED")
}
