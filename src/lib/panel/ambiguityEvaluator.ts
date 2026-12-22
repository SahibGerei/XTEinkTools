import type { PanelRegion } from '../types';
import { grayAtArgb } from './utils';

export interface AmbiguityAssessment {
  gutterIntegrity: number;
  frameBreakRisk: number;
  fragmentationRisk: number;
  ambiguityScore: number;
}

export function assessAmbiguity(
  width: number,
  height: number,
  argb: Uint32Array,
  regions: PanelRegion[],
  boundaryContinuity: number
): AmbiguityAssessment {
  if (regions.length === 0) {
    return { gutterIntegrity: 0, frameBreakRisk: 1, fragmentationRisk: 1, ambiguityScore: 1 };
  }

  let crossingInk = 0;
  let tested = 0;

  for (const r of regions) {
    const edges = [
      { vertical: true, fixed: r.left, start: r.top, end: r.bottom },
      { vertical: true, fixed: r.right - 1, start: r.top, end: r.bottom },
      { vertical: false, fixed: r.top, start: r.left, end: r.right - 1 },
      { vertical: false, fixed: r.bottom - 1, start: r.left, end: r.right - 1 },
    ];
    for (const edge of edges) {
      const isPageEdge = edge.vertical
        ? edge.fixed <= 1 || edge.fixed >= width - 2
        : edge.fixed <= 1 || edge.fixed >= height - 2;
      if (isPageEdge || edge.end - edge.start < 8) continue;
      const samples = Math.min(96, Math.max(8, Math.floor((edge.end - edge.start) / 5)));
      for (let i = 0; i < samples; i++) {
        const p = Math.floor(edge.start + ((i + 0.5) * (edge.end - edge.start)) / samples);
        const x = edge.vertical ? edge.fixed : p;
        const y = edge.vertical ? p : edge.fixed;
        const a = edge.vertical
          ? grayAtArgb(argb, width, height, x - 3, y)
          : grayAtArgb(argb, width, height, x, y - 3);
        const b = edge.vertical
          ? grayAtArgb(argb, width, height, x + 3, y)
          : grayAtArgb(argb, width, height, x, y + 3);
        tested++;
        if (a < 190 && b < 190 && Math.abs(a - b) < 38) crossingInk++;
      }
    }
  }

  const frameBreakRisk = tested === 0 ? 0.5 : Math.min(1, Math.max(0, crossingInk / tested));
  const pageArea = width * height;
  const tiny = regions.filter(
    (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top) < pageArea * 0.012
  ).length;
  const countRisk = Math.min(1, Math.max(0, (regions.length - 6) / 10));
  const tinyRisk = tiny / regions.length;
  const fragmentationRisk = Math.min(1, Math.max(0, countRisk * 0.55 + tinyRisk * 0.45));
  const gutterIntegrity = Math.min(1, Math.max(0, boundaryContinuity));
  const ambiguityScore = Math.min(
    1,
    Math.max(0, (1 - gutterIntegrity) * 0.3 + frameBreakRisk * 0.4 + fragmentationRisk * 0.3)
  );

  return { gutterIntegrity, frameBreakRisk, fragmentationRisk, ambiguityScore };
}
