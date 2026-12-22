import type { PanelRegion } from '../types';
import { assessAmbiguity } from './ambiguityEvaluator';
import { assessQuality } from './qualityEvaluator';

export interface Candidate {
  detector: string;
  regions: PanelRegion[];
}

export interface StabilityPolicy {
  minimumUtilityGain: number;
  maximumRegionCountDelta: number;
  minimumMeanBestIou: number;
  minimumQualityForRescue: number;
}

export const HIGH_QUALITY_RESCUE_POLICY: StabilityPolicy = {
  minimumUtilityGain: 0.12,
  maximumRegionCountDelta: 2,
  minimumMeanBestIou: 0.3,
  minimumQualityForRescue: 0.9,
};

export interface Selection {
  detector: string;
  regions: PanelRegion[];
  accepted: boolean;
  qualityScore: number;
  ambiguityScore: number;
  fragmentationRisk: number;
  utility: number;
  reasons: string[];
}

function meanBestIou(first: PanelRegion[], second: PanelRegion[]): number {
  if (first.length === 0 || second.length === 0) return 0;
  const bestAvg = (src: PanelRegion[], dst: PanelRegion[]): number => {
    let sum = 0;
    for (const a of src) {
      let best = 0;
      const areaA = Math.max(0, a.right - a.left) * Math.max(0, a.bottom - a.top);
      for (const b of dst) {
        const iw = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const ih = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        const inter = iw * ih;
        const areaB = Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
        const union = areaA + areaB - inter;
        const iou = union <= 0 ? 0 : inter / union;
        if (iou > best) best = iou;
      }
      sum += best;
    }
    return sum / src.length;
  };
  return (bestAvg(first, second) + bestAvg(second, first)) / 2;
}

export function selectCandidate(
  width: number,
  height: number,
  argb: Uint32Array,
  candidates: Candidate[],
  policy: StabilityPolicy = HIGH_QUALITY_RESCUE_POLICY
): Selection | null {
  const seen = new Set<string>();
  const evaluated: Selection[] = [];

  for (const c of candidates) {
    if (c.regions.length === 0) continue;
    const key = [...c.regions]
      .sort((a, b) => a.top * width + a.left - (b.top * width + b.left))
      .map((r) => `${r.left},${r.top},${r.right},${r.bottom}`)
      .join('|');
    if (seen.has(key)) continue;
    seen.add(key);

    const quality = assessQuality(width, height, argb, c.regions);
    const ambiguity = assessAmbiguity(width, height, argb, c.regions, quality.boundaryContinuity);
    const overFrag = Math.max(0, c.regions.length - 5) * 0.035;
    const acceptedBonus = quality.accepted ? 0.22 : 0;
    const routerBonus = c.detector === 'router' ? 0.012 : 0;
    const utility =
      quality.score +
      acceptedBonus -
      ambiguity.ambiguityScore * 0.28 -
      ambiguity.fragmentationRisk * 0.1 -
      overFrag +
      routerBonus;

    evaluated.push({
      detector: c.detector,
      regions: c.regions,
      accepted: quality.accepted,
      qualityScore: quality.score,
      ambiguityScore: ambiguity.ambiguityScore,
      fragmentationRisk: ambiguity.fragmentationRisk,
      utility,
      reasons: quality.reasons,
    });
  }

  if (evaluated.length === 0) return null;

  evaluated.sort((a, b) => {
    if (a.accepted !== b.accepted) return a.accepted ? -1 : 1;
    if (a.utility !== b.utility) return b.utility - a.utility;
    if ((a.detector === 'router') !== (b.detector === 'router')) {
      return a.detector === 'router' ? -1 : 1;
    }
    return 0;
  });

  const ranked = evaluated[0];
  const router = evaluated.find((e) => e.detector === 'router');
  if (!router) return ranked;

  const keepRouter = (() => {
    if (ranked.detector === 'router') return false;
    if (!router.accepted && (!ranked.accepted || ranked.qualityScore < policy.minimumQualityForRescue)) {
      return true;
    }
    if (Math.abs(ranked.regions.length - router.regions.length) > policy.maximumRegionCountDelta) {
      return true;
    }
    if (ranked.utility - router.utility < policy.minimumUtilityGain) return true;
    if (meanBestIou(router.regions, ranked.regions) < policy.minimumMeanBestIou) return true;
    return false;
  })();

  if (keepRouter) {
    return { ...router, reasons: [...router.reasons, 'router_stability_guard'] };
  }
  return ranked;
}
