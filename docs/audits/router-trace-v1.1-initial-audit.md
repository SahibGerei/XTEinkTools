# Initial visual audit — Android PanelPageTypeRouter trace v1.1

Run: 53136944523
Branch: diagnostics/router-trace-v1.1
Scope: diagnostic-only; no detector changes.

## Confirmed findings

### 1. 1684348777_0.99696600.webp — merge and rescue dead zone

Visual inspection of the original page shows five logical panels:
1. top full-width panel;
2. middle full-width panel;
3. lower-left upper panel;
4. lower-left lower panel;
5. lower-right tall panel.

The final router result is two full-width regions:
- candidate-0005: (0,0)-(900,707) and (0,707)-(900,1600);
- final source: row_local_topology_refinement_horizontal_band_merge.

The RowLocal candidate initially has five regions, but its partition is already geometrically wrong: it divides the upper half vertically into two and the lower half vertically into three. HorizontalBandMerge then collapses those five regions into two full-width bands. The same 5→2 merge is invoked at asymmetric_preselection and again at finalize_selection.

The alternative topology_contact candidate has three full-width horizontal bands. It is not the correct five-panel topology either, but it is a distinct alternative and scores higher.

Quality/rescue trace:
- final two-region router candidate: score 0.760628, rejected because boundary_continuity = 0.0 is below 0.12;
- three-region topology-contact candidate: score 0.8183589, passes all hard gates;
- RowLocal's unmerged five-region candidate: score 0.7943115, also passes all hard gates;
- selector policy requires a rejected router's challenger to reach minimumQualityForRescue = 0.90;
- because 0.8183589 < 0.90, shouldKeepRouter retains the already-rejected two-region router.

This is a confirmed selector dead zone on this fixture: a rejected router result is retained despite accepted alternatives, because the rescue floor is higher than those alternatives' scores. It does not prove that either alternative is correct; visual ground truth is five panels.

### 2. Selector policy: what is and is not established

The current shouldKeepRouter checks the 0.90 rescue quality floor before the remaining stability guards. For the best accepted challenger (topology_contact, 0.8183589), this first check returns true immediately, so the later guards are not reached in the current run.

An offline geometry calculation from the recorded bboxes gives:
- region-count delta: |3 - 2| = 1, within the configured maximum of 2;
- symmetric mean-best-IoU: approximately 0.7083, above the configured minimum of 0.30;
- quality floor: fails, because 0.8183589 < 0.90;
- utility-gain guard: cannot be reconstructed from v1.1 traces because ambiguity and utility values were not recorded.

Therefore the evidence isolates the 0.90 floor as the first and decisive blocker in this run. It does not prove that simply lowering the floor would cause a switch: after that check, utility gain is still unverified. A diagnostic replay should report the counterfactual outcome of each guard separately, not modify the policy.

The source also confirms that the selector's ranking prefers accepted candidates before comparing utility. The trace records quality scores and final selection, but not the complete per-candidate ambiguity/utility tuple. No new build is justified merely to recompute values that are absent from this artifact; add those fields only if a later planned trace run is already needed for another reason.

### 3. 1684348802_0.85221900.webp — accepted but incomplete topology

The original page's expected reading sequence is four panels:
1. large right panel;
2. upper-left panel;
3. middle-left panel;
4. bottom panel.

The final router returns only two full-width horizontal regions:
- (0,0)-(900,1256);
- (0,1256)-(900,1600).

Final source is topology_contact. The candidate passes every current hard quality gate with score 0.7998805, so the post-route rescue path is not activated.

This is not a HorizontalBandMerge-caused count reduction: the recorded finalization merge is a no-op (2→2, no merged groups). The trace classifies this page as REGULAR_GRID. In that branch, only full_width_bands, topology_contact, and row_local are invoked; hybrid_topology, three_band, and local_zone remain lazy and are skipped. RowLocal returns no regions, while topology_contact returns the two full-width bands. The failure is consistent with a classification/route-selection blind spot: the branch never explores the other candidate families that might expose the asymmetric internal divisions. The current score then accepts the incomplete topology (coverage 1.0, boundary continuity 0.1975) because it does not establish that all logical panel divisions were found.

### 4. M7_Bleach_Ch278_17 — useful counterexample

RowLocal proposes three regions and HorizontalBandMerge reduces them to two. However, the final selected result comes from topology_contact and contains five regions.

Therefore, the mere presence of a 3→2 merge event is not enough to call the final page wrong or to remove merging globally. We must trace the selected candidate and compare its geometry to the page.

## Other fixture observations

- bleach_278_05, bleach_278_08, and page_20: three final logical regions each; no count-changing merge in the final result.
- M7_Bleach_Ch278_06: five final regions, from high_quality_rescue_hybrid_topology.
- corrected M7_Bleach_Ch278_12: two final full-width bands. This remains a known visual-review target because its current result was previously considered imperfect.
- 1493356440_0.27364200.webp: three equal-height screen-ratio bands. It meets the relaxed three-strip count criterion, but it is a fallback result, not a geometry-confirmed panel segmentation.

## Classifier source audit — custom-order page

A source-only follow-up inspected `PanelPageTypeClassifier.classify()` and the `REGULAR_GRID / ASYMMETRIC` route.

Confirmed classifier rules:
- Long accepted line segments are those with length at least 22% of the larger page dimension.
- `REGULAR_GRID` is selected as soon as at least one accepted horizontal and one accepted vertical segment exist.
- The classifier's returned confidence is metadata; the routing branch does not use it as a confidence gate.
- Corridor counts are weaker fallback evidence and are considered only after the accepted-line geometry checks.

On custom-order fixture `1684348802`, the trace records `REGULAR_GRID`. In that route:
- `topology_contact` returns two full-width regions.
- `row_local` returns no regions.
- `hybrid_topology`, `three_band`, and `local_zone` remain lazy and are skipped.
- The result passes QualityEvaluator, so post-route rescue is not entered.

Additional source detail: `coherentSegments()` is a small Hough pass over sampled image edges. It keeps up to 90 strong accumulator peaks, measures finite support along each line, and the classifier counts long horizontal/vertical segments. This is useful for detecting geometry, but the segment itself is not validated as a panel gutter or frame boundary before it contributes to page type. Long artwork edges can therefore be classifier evidence even when they are not separators. This is a plausible false-classification mechanism, not a proven explanation for this exact fixture because v1.1 did not record the segment list or feature counts.

This makes the classifier a plausible routing blind spot: the presence of one long horizontal and one long vertical segment is enough to select REGULAR_GRID, even if the actual page has a mixed/asymmetric reading layout. The trace v1.1 does not record the classifier feature counts, so we cannot yet say which exact line counts triggered the classification on this fixture.

Do not change the thresholds or force additional engines in production. The next low-cost diagnostic should expose the classifier feature tuple for the existing fixtures and compare it with the known visual topology. This is a trace/test-only observation; it does not require changing detector selection. If obtaining those feature values requires another CI run, defer it until the source-only review and existing fixture evidence are exhausted.

## Existing-fixture classifier and route matrix (no new run)

The 20 existing v1.1 traces were grouped by fixture. LTR and RTL report the same page type, invoked-engine set, skipped-engine set, final count, and final source for each fixture; only reading order differs where applicable.

| Fixture | Page type | Final logical regions | Final source | Diagnostic interpretation |
|---|---|---:|---|---|
| bleach_278_05 | REGULAR_GRID | 3 | row_local_full_width_reading_bands | Known-good three-strip result |
| bleach_278_08 | ASYMMETRIC | 3 | three_full_width_reading_bands | Known-good three-strip result |
| page_20 | REGULAR_GRID | 3 | three_full_width_reading_bands | Known-good three-strip result |
| M7_Bleach_Ch278_06 | REGULAR_GRID | 5 | high_quality_rescue_hybrid_topology | Known-good multi-panel result |
| M7_Bleach_Ch278_12 | MIXED | 2 | row_local_full_width_reading_bands | Known visual-review target; not cleared by this audit |
| bleach-278-01 | ASYMMETRIC | 2 | topology_contact | No new ground-truth claim |
| bleach-278-17 | ASYMMETRIC | 5 | topology_contact | Manually reviewed five-panel baseline |
| bubble-control-1684348777 | ASYMMETRIC | 2 | row_local_topology_refinement_horizontal_band_merge | Known mismatch: expected five logical panels |
| custom-order-1684348802 | REGULAR_GRID | 2 | topology_contact | Known mismatch: expected four logical panels |
| complex-1493356440 | OPEN | 3 | screen_ratio_horizontal_fallback_3 | Relaxed three-strip criterion met, but not geometry-confirmed |

This matrix changes the diagnosis in an important way:
- `REGULAR_GRID` is not intrinsically a bad classification: it appears on several successful controls (05, 20, and 06) as well as the known custom-order mismatch.
- `ASYMMETRIC` is also not intrinsically bad: it appears on successful 08 and 17, and on the bubble-control mismatch.
- Therefore, changing the classifier's page-type thresholds globally is not supported by this corpus. The same class routes both good and bad topologies.
- The actionable distinction is the branch's *candidate evidence and short-circuit behavior*: some pages nominate/accept broad full-width bands early, while others fall through to topology_contact and may be accepted before other candidate families are explored.

The traces also show that engine invocation is not determined by page type alone. For example, REGULAR_GRID fixtures 05/20 short-circuit on broad reading bands, 06 continues through the candidate families and rescue, while custom-order 1684348802 falls through to topology_contact/row_local but skips hybrid_topology, three_band, and local_zone. ASYMMETRIC fixtures likewise split between early band selection (08), topology_contact (01/17), and a wider candidate comparison (bubble-control).

### Revised working hypothesis

Do not start by retuning Hough/classifier thresholds. The current evidence better supports a route-level completeness gap: a candidate can pass the current quality gates, or an early full-width-band shortcut can be accepted, without demonstrating that internal logical panel boundaries have been exhaustively considered.

A useful next offline-only analysis is to compare each final candidate against the *other candidates already present in the trace* using geometry-aware boundary coverage: which candidate contains plausible internal separators absent from the final result, and whether those separators are consistent with the visual ground truth. This requires no CI, APK, new artifact, or production change.

## Candidate availability audit — distinguish selection from generation

A second offline pass inspected every candidate's actual region geometry in the existing v1.1 JSON. This separates two failure modes that should not be conflated.

### Bubble-control 1684348777

Expected visual topology: five logical panels (two full-width upper panels, then two stacked lower-left panels and one lower-right tall panel).

Candidates recorded:
- `full_width_bands`: 3 full-width horizontal bands.
- `row_local`: 5 regions, but the geometry is wrong: it divides the entire upper half into left/right boxes and the entire lower half into three vertical boxes.
- `topology_contact`: 3 full-width horizontal bands.
- `hybrid_topology`: 3 small, isolated boxes, not a complete page partition.
- `three_band` and `local_zone`: empty.

Conclusion: the trace does **not** contain a correct five-panel candidate. The 0.90 selector floor is a real secondary selection defect, but lowering it cannot recover the expected topology from these recorded alternatives. The primary limitation on this fixture is candidate generation/representation, not just candidate ranking.

### Custom-order 1684348802

Expected visual topology: four logical panels (large right panel, upper-left, middle-left, bottom).

Candidates recorded:
- `full_width_bands`: empty.
- `topology_contact`: two full-width bands.
- `row_local`: empty.
- `hybrid_topology`, `three_band`, and `local_zone`: skipped by the selected route and therefore absent from the trace.

Conclusion: the trace contains no four-panel candidate and no evidence about what the skipped engines would have produced. Here the primary issue is route coverage/early acceptance: the two-region topology candidate passes quality gates, so rescue does not run. We cannot claim that forcing any particular skipped engine would solve the page without a separate diagnostic comparison.

### Why the distinction matters

- Bubble-control: available alternatives were evaluated, but none represented the expected topology; selection policy compounds the failure.
- Custom-order: the route did not evaluate several candidate families, and its incomplete candidate passed the current quality gate.
- Therefore, do not tune the rescue floor as a stand-alone fix, and do not globally force all engines for every page. Both would be premature and risk regressions on known-good fixtures.

## What this says about complexity

The evidence points to interacting responsibilities, not simply “too many detectors”:
1. RowLocal can generate a candidate with the expected count but incorrect partition geometry.
2. HorizontalBandMerge can collapse that candidate into a much coarser topology.
3. QualityEvaluator may reject the coarse result but still accept incomplete alternatives.
4. CandidateSelector's 0.90 rescue floor can prevent switching to a better-scoring accepted candidate.
5. The current quality score can accept an incomplete topology when page coverage and crop geometry look superficially valid.

## Next controlled experiments (not implemented)

1. Rescue-policy counterfactual: use the already-recorded trace to identify the first blocking guard and calculate every later guard where the trace contains sufficient data. Do not change production selection. The v1.1 artifact already establishes the 0.90 floor as the first blocker on the bubble-control fixture; utility remains unmeasured.
2. Boundary completeness diagnostic: report internal high-support separators that fall inside a returned full-width region, without using them to alter the result.
3. Custom-order page: audit why the classifier chooses REGULAR_GRID and why that route skips hybrid_topology, three_band, and local_zone. Do not force lazy engines from inside the normal trace path; if comparison is needed, use a separate explicitly diagnostic harness.

All experiments must remain diagnostic and fixture-scoped until visual overlays and control-page outcomes are reviewed. Bubble detection/cut rate is not evaluated by this panel-only harness.

## Build and artifact budget

This follow-up used only the existing source and the already-created v1.1 trace artifact. No workflow was rerun, no APK or test build was created, no new artifact was uploaded, and no existing artifact was deleted. Continue with offline analysis of existing JSON and source first. A new build is justified only when a specific missing observation cannot be obtained otherwise and its expected value is clear.
