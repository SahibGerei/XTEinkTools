package com.xteink.tools

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Regression guard for the custom-order 1684348802 fixture.
 *
 * Calls the existing private merge routine reflectively so this test does not
 * change detector visibility or production behavior. The input regions are
 * the exact pre-merge boxes emitted by the topology-contact trace.
 */
class PanelDetectionTopologyContactEngineLineageTest {

    @Test
    fun preservesSourceIdsAcrossTheFiveSevenEightMergeChain() {
        val regions = listOf(
            PanelDetectionTopologyContactEngine.Region(280, 0, 391, 317),
            PanelDetectionTopologyContactEngine.Region(118, 82, 281, 328),
            PanelDetectionTopologyContactEngine.Region(128, 292, 389, 592),
            PanelDetectionTopologyContactEngine.Region(492, 534, 699, 684),
            PanelDetectionTopologyContactEngine.Region(121, 623, 360, 930),
            PanelDetectionTopologyContactEngine.Region(423, 773, 645, 1054),
            PanelDetectionTopologyContactEngine.Region(232, 858, 409, 1253),
            PanelDetectionTopologyContactEngine.Region(100, 865, 279, 1254),
            PanelDetectionTopologyContactEngine.Region(734, 1269, 849, 1453)
        )
        val events = mutableListOf<Pair<String, String>>()
        val sink = PanelDetectionTopologyContactEngine.TraceSink { stage, payload ->
            events += stage to payload
        }

        val method = PanelDetectionTopologyContactEngine::class.java.getDeclaredMethod(
            "mergeFragments",
            List::class.java,
            Integer.TYPE,
            Integer.TYPE,
            BooleanArray::class.java,
            PanelDetectionTopologyContactEngine.TraceSink::class.java
        ).apply { isAccessible = true }

        @Suppress("UNCHECKED_CAST")
        val merged = method.invoke(
            PanelDetectionTopologyContactEngine,
            regions,
            900,
            1600,
            BooleanArray(900 * 1600),
            sink
        ) as List<PanelDetectionTopologyContactEngine.Region>

        val acceptedEvents = events
            .filter { it.first == "fragment_merge_candidate" }
            .map { it.second }
            .filter { it.contains("\\"accepted\\":true") }

        assertTrue(
            "Expected the first merge to retain source-5 and source-7",
            acceptedEvents.any {
                it.contains("\\"source-5\\",\\"source-7\\"")
            }
        )
        assertTrue(
            "Expected the next merge to retain source-5, source-7 and source-8",
            acceptedEvents.any {
                it.contains("\\"source-5\\",\\"source-7\\",\\"source-8\\"")
            }
        )

        val finalLineage = events.single { it.first == "fragment_merge_lineage_final" }.second
        assertTrue(
            "Final lineage must contain all three original component IDs",
            finalLineage.contains("\\"source-5\\",\\"source-7\\",\\"source-8\\"")
        )
        assertTrue(
            "Merged bbox must match the observed 5+7+8 union",
            finalLineage.contains("\\"bbox\\":{\\"left\\":100,\\"top\\":623,\\"right\\":409,\\"bottom\\":1254}")
        )

        assertTrue(
            "Merged geometry must remain present in the returned regions",
            merged.contains(PanelDetectionTopologyContactEngine.Region(100, 623, 409, 1254))
        )
        assertEquals("The merge must not create an extra output region", 5, merged.size)
    }
}
