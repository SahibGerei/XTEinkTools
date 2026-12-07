package com.xteink.tools

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PanelDetectionCandidateSelectorSmokeTest {
    private fun selection(
        detector: String,
        count: Int,
        accepted: Boolean,
        quality: Float,
        utility: Float
    ) = PanelDetectionCandidateSelector.Selection(
        detector, List(count) { i -> PanelPageTypeRouter.Region(0, i * 100, 100, (i + 1) * 100) },
        accepted, quality, 0f, 0f, utility, emptyList()
    )

    @Test fun rescuesRejectedRouterWithHighQualityFivePanelCandidate() {
        val router = selection("router", 3, false, 0.750f, 0.678f)
        val hybrid = selection("hybrid_topology", 5, true, 0.934f, 1.05f)
        assertFalse(PanelDetectionCandidateSelector.shouldKeepRouter(router, hybrid))
    }

    @Test fun rejectsLowQualityFourRegionAlternativeLikeBleach13() {
        val router = selection("router", 2, false, 0.782f, 0.718f)
        val rowLocal = selection("row_local", 4, true, 0.789f, 1.01f)
        assertTrue(PanelDetectionCandidateSelector.shouldKeepRouter(router, rowLocal))
    }

    @Test fun preservesModerateQualityAlternativeLikeReviewedPage05() {
        val router = selection("router", 3, false, 0.750f, 0.678f)
        val boundaryCandidate = selection("boundary_graph", 3, true, 0.871f, 1.05f)
        assertTrue(PanelDetectionCandidateSelector.shouldKeepRouter(router, boundaryCandidate))
    }

    @Test fun acceptsStrongSameOrNearbyCountRescueLikeBleach16() {
        val router = selection("router", 3, false, 0.754f, 0.70f)
        val topology = selection("topology_contact", 4, true, 0.910f, 1.05f)
        assertFalse(PanelDetectionCandidateSelector.shouldKeepRouter(router, topology))
    }
}
