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


## Geometry-aware boundary completeness audit — existing v1.1 traces

This pass compares the internal edges implied by each candidate's recorded bounding boxes. It is a structural comparison, not a pixel-level gutter detector: coincident bbox edges show where candidates partition the page, but do not by themselves prove that an edge is a real panel separator. The visual ground truth already recorded above remains the authority for the two known mismatches.

### Bubble-control 1684348777 — boundaries present in alternatives, but no correct partition

Page dimensions in the trace: 900×1600.

The final two-region candidate has only one internal boundary: a full-width horizontal edge at y=707. It has no internal vertical edges.

Recorded alternatives expose different, incomplete structures:
- `full_width_bands`: full-width horizontal boundaries at y=315 and y=706. These match the two upper full-width panel transitions, but leave the lower area as one undivided strip.
- `row_local`: vertical boundaries at x=441 across y=0..707, and x=378 and x=588 across y=707..1600; its only horizontal internal boundary is y=707. This divides the upper two panels into left/right halves and the lower area into three columns, which does not match the visual five-panel layout.
- `topology_contact`: full-width horizontal boundaries at y=324 and y=697; again, three strips rather than the expected mixed lower-left/lower-right topology.
- `hybrid_topology`: three isolated boxes, not a page partition.

The expected layout requires two full-width upper panels, then a lower-left area split into two stacked panels beside one tall lower-right panel. No recorded candidate contains that complete combination: the band candidates lack the lower-left internal horizontal boundary and lower-right partition; RowLocal's lower vertical cuts are in the wrong arrangement; HybridTopology is sparse and non-covering.

The final merge removes the only useful RowLocal vertical evidence by converting 5 regions to 2 full-width bands. However, simply disabling that merge would retain the wrong five-region RowLocal geometry. The more fundamental gap is that none of the recorded candidates represents the expected mixed topology. The rescue dead zone remains secondary.

### Custom-order 1684348802 — no candidate boundary evidence beyond one horizontal split

Page dimensions in the trace: 900×1600.

The final candidate and the only non-empty candidate (`topology_contact`) both contain exactly one internal edge: a full-width horizontal boundary at y=1256. There are no internal vertical edges and no partial-width horizontal edges in any recorded candidate.

The expected reading layout is four panels: a large right panel, upper-left, middle-left, and bottom. That requires internal boundaries with mixed horizontal/vertical extent, not just one full-width horizontal split. Thus the trace confirms a candidate-generation/route-coverage gap in the recorded run: the evaluated engines did not produce the needed geometry, while hybrid_topology, three_band, and local_zone were skipped. This is stronger evidence than merely observing that the final count is two.

We still cannot infer whether one of the skipped engines would have generated the correct four-panel layout. That requires a separate diagnostic comparison, not an assumption that forcing all engines will fix it.

### Controls — selected boundaries are structurally consistent with their accepted layouts

| Fixture | Final internal boundaries from bboxes | Interpretation |
|---|---|---|
| bleach_278_05 | Full-width horizontal edges near y=336 and y=695 | Three-strip layout; consistent with the accepted fixture interpretation. |
| bleach_278_08 | Full-width horizontal edges at y=520 and y=658 | Three-strip layout; consistent with the accepted fixture interpretation. |
| page_20 | Full-width horizontal edges near y=547 and y=794 | Three-strip layout; consistent with the accepted fixture interpretation. |
| M7_Bleach_Ch278_06 | One large upper box plus four lower boxes; selected HybridTopology has five regions | The selected candidate preserves the large upper panel and the four lower panels; TopologyContact's four-region alternative lacks the large upper region. This is a useful successful rescue example. |
| bleach-278-17 | One full-width upper region and four lower regions with partial-width boundaries | The selected five-region TopologyContact result is distinct from RowLocal's merged two-region alternative. This confirms that a merge event alone is not grounds for globally disabling HorizontalBandMerge. |

The control comparison also shows why a single region-count or coverage metric is insufficient: the useful difference between the M7_06 four-region and five-region candidates is the presence of the large upper panel, while on page 17 the selected topology is a mixed full-width-plus-lower-grid arrangement.

### Evidence classification after this pass

| Fixture | Missing geometry in recorded candidates? | Filtering / merge contribution | Route coverage |
|---|---|---|---|
| bubble-control 1684348777 | Yes — no candidate has the expected five-panel mixed topology | Yes — RowLocal 5→2 merge destroys its already-wrong partition; selector keeps rejected router candidate over accepted alternatives due 0.90 floor | Candidate families were broadly invoked; generation/representation is the primary gap |
| custom-order 1684348802 | Yes in the recorded candidate set — only one full-width horizontal edge is present | No count-changing merge; incomplete candidate passes quality gates | Yes — hybrid_topology, three_band, and local_zone are skipped; their potential outputs remain unknown |
| M7_06 | No apparent gap for the visually accepted five-panel layout | Rescue selects the useful five-region HybridTopology candidate | Relevant candidate families were invoked |
| bleach-278-17 | No apparent gap for the manually reviewed five-panel layout | RowLocal merge exists but does not determine final result | TopologyContact is invoked and selected |
| bleach_278_05 / bleach_278_08 / page_20 | No apparent gap for the accepted three-strip interpretation | No problematic final topology change identified | Existing routes produce accepted band candidates |

“Missing geometry” here means absent from the candidates recorded in this run, not proven impossible for the underlying algorithms. Likewise, “no apparent gap” is limited to the visual acceptance criteria already established for those controls.

### Updated conclusion

The evidence does not support a blanket simplification such as removing a detector, disabling all merges, lowering the rescue threshold globally, or running every engine on every page.

The minimal next diagnostic should be fixture-scoped and should answer two questions without changing the chosen result:

1. For a candidate that looks complete by coverage but may be logically incomplete, is there additional internal boundary evidence inside its regions?
2. When a route skips candidate families, would those families produce genuinely new boundary geometry on that fixture?

For custom-order, this means an isolated diagnostic invocation of the skipped engines, with their outputs recorded as counterfactual candidates only. For bubble-control, it means examining whether a candidate can represent the lower-left partial horizontal split and lower-right tall panel together; changing the selector alone cannot supply absent geometry.

No pixel-level gutter scoring or bubble-cut metric was added here. The harness still evaluates panel candidates only, and screen-fit output splits remain outside this logical-panel comparison.

This section was derived entirely from the existing 20 JSON traces and previously reviewed visual ground truth. No CI, APK build, artifact upload, artifact deletion, or production detector modification was performed.


## Source-level review of the three skipped engines — custom-order diagnostic prepared

Before running the counterfactual, the three skipped engine implementations were reviewed directly. Their designs are materially different; invoking all three is useful as a bounded diagnostic, but they should not be treated as interchangeable general-purpose detectors.

- **HybridTopology** builds a dark barrier mask (gray <= 92), applies morphology and short-gap bridging, then extracts light connected components. It does not recursively split a connected component by whitespace. It returns a full-page fallback if it finds at most one usable component or more than 24. It can recover the custom layout only if the relevant panel frames form sufficiently closed barrier-separated interiors in this image.
- **ThreeBand** requires exactly two page-wide horizontal gutter peaks and initially divides the page into exactly three horizontal bands. Its second stage may split within those bands using TopologyContact, but the outer three-band assumption is restrictive for a four-panel asymmetric layout whose key boundaries are local rather than page-wide. A null result or three broad bands would not solve the expected topology.
- **LocalZone** analyzes two overlapping vertical crops (0–60% and 40–100% page width), runs TopologyContact in each, discards boxes touching artificial crop seams, deduplicates overlaps, and requires at least two unique candidates spanning at least 24% of page height. Of the three, this is the most directly relevant to partial-width boundaries and a tall right-side panel, but its crop-edge and minimum-count guards may also discard useful regions.

These are source-derived capability constraints, not predictions of actual output. The pixel-level counterfactual is still required.

### Diagnostic-only fixture test added

A test-only method was added to `PanelRouterTraceFixtureTest.kt`. For `custom-order-1684348802`, it independently invokes HybridTopology, ThreeBand, and LocalZone for LTR and RTL, after applying the same 900×1600 sample bounds as the Android runtime harness. It also records:
- classifier page type and its horizontal/vertical/diagonal feature tuple;
- baseline router source and regions;
- each counterfactual candidate's raw regions and count;
- QualityEvaluator score, acceptance, coverage, boundary continuity, internal boundary continuity, and rejection reasons.

The counterfactual calls do not feed into the router, do not change candidate precedence, and do not alter the baseline result. Their JSON is written under `router-traces/counterfactual/`, separate from the v1.1 router trace files, so the existing trace validator and merge-first report continue to consume only canonical trace JSON. The workflow artifact upload path now includes this subdirectory.

Commits:
- `579db95e2d0766c0af08c1e9cc5c71e2c1308e53` — isolated counterfactual test.
- `5671038c415e035761da6a564cf10bbd5ea9fa35` — include counterfactual JSON in the workflow artifact.

**Not run yet:** no workflow was dispatched, no new APK or artifact exists, and no production detector code or route was changed. The next operation is one targeted CI execution to obtain the two small counterfactual JSON files. A `workflow_dispatch` input `diagnostics_only=true` has now been added. In that mode, the workflow still prepares the fixtures, runs the hybrid/router unit tests, validates the canonical traces, and uploads the counterfactual JSON, but skips ONNX installation/tests, source snapshot upload, APK builds, signing, APK artifacts, and release publication. The workflow is ready for a manual diagnostics-only dispatch; it has not been dispatched from this session.


## Custom-order counterfactual results and TopologyContact audit

The diagnostics-only workflow was run successfully on branch `diagnostics/router-trace-v1.1`, commit `53f2e4adecf6606c3168bcf49677d5d0d2832b264` (run #243, run ID `53150146001`). The 31 KB artifact `android-router-trace-v1.1` contains both LTR and RTL counterfactual JSON. No APK, ONNX test, source snapshot, or release step ran.

### Counterfactual result

For both LTR and RTL, the three skipped engines returned:

| Engine | Regions | Assessment |
|---|---:|---|
| HybridTopology | 3 | Rejected: score 0.6037, coverage 0.3182, low coverage / large uncovered area / dense content outside crops |
| ThreeBand | 0 | Rejected: fewer than two regions |
| LocalZone | 0 | Rejected: fewer than two regions |

HybridTopology regions were `(115,0)-(415,932)`, `(100,818)-(282,1254)`, and `(222,814)-(409,1253)`. The two lower boxes overlap and the set does not represent the expected four-panel topology. Thus the skipped engines do not recover the expected layout on this fixture. This falsifies the narrow hypothesis that merely invoking those engines would fix the current result.

### Confirmed QualityEvaluator completeness gap

The selected TopologyContact candidate has two full-width regions:
- `(0,0)-(900,1256)`
- `(0,1256)-(900,1600)`

Its two assessments are identical: score `0.7998805`, coverage `1.0`, largest uncovered area `0.0`, dense content outside crops `0.0`, overlap `0.0`, readability `1.0`, boundary continuity `0.1975`. It therefore passes every current hard gate.

Source review confirms that several useful topology measurements are calculated by `PanelDetectionQualityEvaluator` but explicitly documented as diagnostic-only: internal boundary continuity, strong internal edge fraction, shared seam support, seam count, and T-junction support. They do not affect the weighted score or acceptance. The hard gate for `boundaryContinuity` is only `>= 0.12`; this candidate's `0.1975` passes it.

This explains why the evaluator accepts an incomplete two-region partition: it rewards page coverage and local crop-edge contrast, but it does not currently require evidence that the internal panel-boundary structure has been exhausted. It does **not** yet explain why TopologyContact itself produced only two regions; that needs a separate detector-stage trace.

### TopologyContact implementation constraints confirmed

The engine:
1. Thresholds dark pixels at grayscale `<= 92`.
2. Applies binary opening and closing, then bridges collinear dark gaps up to 10 pixels.
3. Extracts connected light components and keeps only components meeting pixel/size/boundary-contact tests.
4. Merges nearby fragments when their boxes overlap strongly in one dimension.
5. Removes nested/near-duplicate candidates.
6. Calls `validateRows`, which accepts only rows containing at least two regions with a height ratio of at least `0.70` and sufficient vertical overlap.
7. May add full-width bands for page-wide horizontal separators; otherwise it requires at least four accepted row-layout regions across at least two rows.

Consequently, a local open boundary or a boundary that fails to form a closed barrier can leave multiple logical panels in one connected light component. The row validation can also discard isolated components that do not fit its multi-column row model. These are plausible loss points, but the current traces do not identify which one caused the two-region output on this fixture.

### Next diagnostic — no algorithm changes

Add a passive, fixture-scoped TopologyContact stage trace for `custom-order-1684348802` (and one known-good control, `M7_Bleach_Ch278_06`). It should report, without feeding back into decisions:
- connected-component bounding boxes, pixel counts, edge masks, barrier-contact ratios, supported bbox edges, and whether each component passed the credibility filter;
- region sets after fragment merging, nested removal, and deduplication;
- row grouping and the exact candidates rejected by `validateRows`;
- detected page-wide separators and any bands added from them;
- final region set.

The trace must be passive and preserve all current output. Comparing the failing fixture with M7_06 should reveal whether the loss occurs during barrier construction/component extraction, component filtering, row validation, or separator recovery. Only after that should we decide whether to test one narrowly scoped rule.

Separately, a future evaluator experiment should report current acceptance alongside topology diagnostics; do not promote those metrics into hard gates until they have been calibrated against the known-good fixtures. No production algorithm change is justified by the present evidence.


## Passive TopologyContact stage tracing prepared

A fixture-scoped, passive trace path has been added for:
- `custom-order-1684348802` — the four-panel layout currently returned as two full-width regions;
- `M7_Bleach_Ch278_06` — the known-good five-panel control.

For each fixture, LTR and RTL traces call `PanelDetectionTopologyContactEngine.detect` directly with an optional trace sink. The sink only receives serialized events; no trace value is read by the detector and no candidate score, branch, ordering, or result is modified.

Recorded stages:
- connected-component inventory, including up to 500 component records with bbox, pixel count, edge mask, page-edge count, barrier contacts, page-boundary contacts, barrier coverage, supported inner edges, credibility, and rejection reason; total and truncation counts are explicit;
- fragment merge, size filter, nested-region filter, and 8-pixel deduplication, each with before/after geometry;
- large-component filter and row validation input/output;
- row groups with height ratio, vertical overlap, acceptance and rejection reason;
- full-width separator rows and separator-band recovery;
- final fallback reason or final ordered regions.

The test writes four compact JSON files under `router-traces/topology-contact/`; the workflow artifact now includes this directory. The diagnostic test uses the same RGBA fixtures and 900×1600 sample bounds as the existing router fixture harness. It does not modify the router's selected output.

To avoid accidental APK builds from subsequent draft-PR synchronization events, the Android workflow now also skips all ONNX/APK/sign/release steps when the PR head is `diagnostics/router-trace-v1.1`. The normal build path on other branches is unchanged. The diagnostics-only manual dispatch remains the intended run path.

**Not run yet:** the new Kotlin instrumentation and fixture test have not yet been compiled or executed. No new artifact or APK has been produced. The next operation is one manual workflow dispatch with `diagnostics_only=true`; after it completes, inspect the four JSON traces and compare where the custom-order candidate is lost against the M7_06 control.


## TopologyContact passive stage trace results — run #53151623779

The diagnostics-only workflow completed successfully at commit `9fb7d6209cf1c83da94131351199789c53a09631`. The artifact is `android-router-trace-v1.1` (artifact ID `18407016485`, 61,207 bytes). It contains four new stage traces: custom-order and M7_06, LTR and RTL. Existing canonical router traces are also included. The run skipped ONNX model installation/tests, APK builds, signing, release artifacts, and GitHub Release publication.

### custom-order-1684348802

Both directions have identical geometry and stage decisions:

1. Connected-component extraction finds 1,525 total components and 9 credible regions.
2. `mergeFragments` reduces 9 regions to 5. The critical first merged group is:
   - `(280,0)-(391,317)`
   - `(118,82)-(281,328)`
   - `(128,292)-(389,592)`
   which becomes `(118,0)-(391,592)`.
3. This merge is permitted by the current pairwise rule: regions are considered near when both axis gaps are within max(5 px, 1% of page dimension), and merge when either vertical overlap relative to the smaller height or horizontal overlap relative to the smaller width is at least 0.48. The first pair has strong vertical overlap; the third joins through horizontal overlap. The union spans what visually corresponds to multiple distinct left-side panels.
4. Row validation then receives five regions and groups them into four row groups. Three are single-region groups; the only two-region group has height ratio 0.445 (<0.70). Thus zero rows pass validation.
5. Full-width separator detection finds only y=1256. Separator-band recovery therefore creates two full-width regions, which become the final TopologyContact result.

**Primary loss point on this fixture: over-merging in `mergeFragments`, followed by row validation rejecting the remaining unpaired components.** The final two-band result is a downstream fallback, not the original component extraction result. This is stronger evidence than the earlier generic route-coverage hypothesis, though it does not yet prove that changing the merge threshold alone would yield the correct four-panel layout.

### M7_Bleach_Ch278_06 control

The standalone TopologyContact engine is not itself the known-good five-panel result; the fixture is the known-good control for the overall router. Its trace shows why the distinction matters:

- 719 total components, 7 credible regions;
- fragment merging reduces 7 to 5 (two nearby component pairs are merged);
- row validation accepts two two-region rows, but rejects the single-region top row;
- no full-width separators are found;
- the standalone TopologyContact output therefore contains four lower regions and omits the large top panel.

The overall router's five-panel result on this fixture comes from the high-quality HybridTopology rescue path, not this standalone TopologyContact candidate. This is a useful control: it demonstrates that the TopologyContact row validator's single-region rejection is not specific to the custom-order failure.

### Interpretation and next diagnostic

- The custom-order trace now localizes the first structural collapse to `mergeFragments` (9→5), not QualityEvaluator or CandidateSelector.
- The row validator's requirement for at least two similarly sized, vertically overlapping regions per row then discards every remaining row on custom-order.
- On M7_06, the same row policy drops the valid single top panel, while the other engine family supplies the overall router's correct five-panel candidate.
- Do not yet tune 0.48 or 0.70. First run a passive counterfactual on the already captured component boxes: replay `mergeFragments` with merge decisions logged pair-by-pair, and compare the current output against a no-merge / more conservative merge variant. This can be done offline from the trace geometry without another CI run or image reprocessing. Then assess whether a candidate topology matching the four-panel custom-order ground truth is even available before considering any production change.
- The component detail list is capped at 500 records to keep artifacts compact (custom-order: 1,025 omitted details; M7_06: 219). All 9 and 7 credible regions are still recorded in full, so the stage-level diagnosis above is complete; detailed reasons for every tiny rejected component are not.


## Offline two-axis merge replay — saved stage coordinates only

No image decoding, Kotlin execution, CI run, APK build, or production edit was performed. The replay ports the current `mergeFragments` pair iteration and `validateRows` grouping/acceptance rules to Python and uses the exact `fragment_merge.before` boxes recorded in the stage traces. It is a geometry counterfactual, not a full detector rerun.

### Important correction: merge #4 is sequential, not an independent original pair

The current custom-order sequence is:

1. Original boxes 1+2 merge: `(280,0)-(391,317)` + `(118,82)-(281,328)` → `(118,0)-(391,328)`.
2. That union merges with original box 3: `(128,292)-(389,592)` → `(118,0)-(391,592)`.
3. Original boxes 5+7 merge: `(121,623)-(360,930)` + `(232,858)-(409,1253)` → `(121,623)-(409,1253)`.
4. That union merges with original box 8: `(100,865)-(279,1254)` → `(100,623)-(409,1254)`.

Therefore merge #4's previously quoted overlap metrics describe a *prior union* plus box 8. If merge #3 is blocked, the algorithm instead considers original boxes 7 and 8 directly: their Y overlap is 99.7%, but their X overlap is only 26.6% of the narrower width. The #4 event cannot be treated as an independent guaranteed-good merge.

### Diagnostic two-axis rule tested

For exploration only, use the existing axis eligibility tests and add an orthogonal consistency condition:
- `sameRow`: require `overlap_y / min(height) >= 0.48` AND `overlap_x / min(width) >= 0.20`.
- `sameColumn`: require `overlap_x / min(width) >= 0.48` AND `overlap_y / min(height) >= 0.45`.
- Keep the existing near-gap condition and exact pair iteration order.

The 0.20 and 0.45 values are diagnostic separators chosen to distinguish the observed pairs, not calibrated production thresholds.

### Replay outcomes

| Fixture / mode | Merge events | Regions after merge | Regions in accepted row groups |
|---|---:|---:|---:|
| custom-order — current | 4 | 5 | 0 |
| custom-order — no-merge | 0 | 9 | 4 |
| custom-order — two-axis (0.20 / 0.45) | 1 | 8 | 2 |
| M7_06 — current | 2 | 5 | 4 |
| M7_06 — no-merge | 0 | 7 | 6 |
| M7_06 — two-axis (0.20 / 0.45) | 2 | 5 | 4 |

The two-axis rule blocks custom-order merges #1, #2 and #3. It allows a direct merge of original boxes 7+8 (X overlap 26.6%, Y overlap 99.7%). That produces one region where `validateRows` previously saw two regions, so that row becomes a singleton and is rejected. Consequently only the first accepted row (2 regions) remains. This demonstrates that preserving a geometrically plausible merge is not equivalent to preserving the row validator's accepted output.

On M7_06, the same diagnostic rule retains both current useful raw TopologyContact merges (X overlap fractions 0.248 and 0.250; Y overlap fractions 1.000 and 0.994). Raw TopologyContact remains 5 post-merge regions and 4 accepted lower-row regions; the single top region is still rejected by row validation. The previously traced overall `PanelPageTypeRouter` result remains the 5-panel HybridTopology-rescued baseline. This offline replay does **not** rerun the router with modified code and therefore cannot establish a changed-route result.

### No-merge row grouping (exact current validateRows port)

For custom-order, no-merge yields:
- group 1: original boxes 1+2, height ratio 0.776, accepted;
- groups 2–5: boxes 3, 4, 5, 6 individually, rejected as singletons;
- group 6: boxes 7+8, height ratio 0.985, accepted;
- group 7: box 9 individually, rejected.

This is four regions across two accepted groups, not proof of four correct logical panels. It also exposes a separate limitation: `validateRows` accepts only multi-region rows and discards all singleton rows, which may be legitimate panels in an asymmetric/custom-order layout.

### Decision

The diagnostic two-axis rule is promising as a way to suppress the three destructive current merges while preserving the two M7_06 raw merges, but it does not yet solve custom-order: its allowed direct 7+8 merge reduces accepted row output from four regions to two. The next experiment should compare (a) no-merge and (b) two-axis merge with a diagnostic-only row-validation variant that preserves credible singleton regions, without treating either result as production-ready. Keep the current router's 5-panel M7_06 baseline as a separate route-level invariant.
