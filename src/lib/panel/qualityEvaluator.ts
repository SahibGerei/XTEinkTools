import type { PanelRegion, Point } from '../types';
import { assessCoverage } from './coverageGuard';
import { grayAtArgb } from './utils';

function pointInPolygon(polygon: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.y > y) !== (b.y > y)) {
      const crossingX = ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
      if (x < crossingX) inside = !inside;
    }
  }
  return inside;
}

function distanceToSegment(x: number, y: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lengthSquared));
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
}

export interface QualityAssessment {
  score: number;
  coverage: number;
  largestHole: number;
  borderSupport: number;
  boundaryContinuity: number;
  geometry: number;
  overlap: number;
  readability: number;
  uncoveredContent: number;
  accepted: boolean;
  reasons: string[];
}

export function assessQuality(
  width: number,
  height: number,
  argb: Uint32Array,
  regions: PanelRegion[]
): QualityAssessment {
  const cover = assessCoverage(width, height, regions);
  if (regions.length < 2) {
    return {
      score: 0,
      coverage: cover.coverage,
      largestHole: cover.largestHole,
      borderSupport: 0,
      boundaryContinuity: 0,
      geometry: 0,
      overlap: 0,
      readability: 1,
      uncoveredContent: 1,
      accepted: false,
      reasons: ['fewer_than_two_regions'],
    };
  }

  let edgeHits = 0;
  let edgeSamples = 0;
  let coherentSideScore = 0;
  let sideCount = 0;

  for (const r of regions) {
    const corners: Point[] =
      r.polygon && r.polygon.length >= 4
        ? r.polygon
        : [
            { x: r.left, y: r.top },
            { x: r.right, y: r.top },
            { x: r.right, y: r.bottom },
            { x: r.left, y: r.bottom },
          ];
    for (let i = 0; i < corners.length; i++) {
      const p0 = corners[i];
      const p1 = corners[(i + 1) % corners.length];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const length = Math.hypot(dx, dy);
      if (length < 12) continue;
      const nx = -dy / length;
      const ny = dx / length;
      const samples = Math.max(12, Math.min(160, Math.floor(length / 5)));
      let run = 0;
      let longestRun = 0;
      let sideHits = 0;
      for (let s = 0; s < samples; s++) {
        const f = (s + 0.5) / samples;
        const x = Math.floor(p0.x + dx * f);
        const y = Math.floor(p0.y + dy * f);
        const ax = Math.max(0, Math.min(width - 1, Math.floor(x + nx * 2)));
        const ay = Math.max(0, Math.min(height - 1, Math.floor(y + ny * 2)));
        const bx = Math.max(0, Math.min(width - 1, Math.floor(x - nx * 2)));
        const by = Math.max(0, Math.min(height - 1, Math.floor(y - ny * 2)));
        const hit =
          Math.abs(grayAtArgb(argb, width, height, ax, ay) - grayAtArgb(argb, width, height, bx, by)) >= 28;
        edgeSamples++;
        if (hit) {
          edgeHits++;
          sideHits++;
          run++;
          if (run > longestRun) longestRun = run;
        } else {
          run = 0;
        }
      }
      const hitRatio = sideHits / samples;
      const runRatio = longestRun / samples;
      const isPageEdge =
        (p0.x <= 2 && p1.x <= 2) ||
        (p0.x >= width - 3 && p1.x >= width - 3) ||
        (p0.y <= 2 && p1.y <= 2) ||
        (p0.y >= height - 3 && p1.y >= height - 3);
      if (!isPageEdge) {
        coherentSideScore += runRatio * 0.7 + hitRatio * 0.3;
        sideCount++;
      }
    }
  }

  const borderSupport = edgeSamples === 0 ? 0.5 : edgeHits / edgeSamples;
  const boundaryContinuity = sideCount === 0 ? 0.5 : coherentSideScore / sideCount;

  // Dense uncovered content audit on 32x44 grid
  const gridCols = 32;
  const gridRows = 44;
  let denseInk = 0;
  let denseUncoveredInk = 0;

  const insideCrop = (x: number, y: number): boolean => {
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) continue;
      if (r.polygon && r.polygon.length >= 3) {
        if (pointInPolygon(r.polygon, x, y)) return true;
      } else {
        return true;
      }
    }
    return false;
  };
  const besideCropEdge = (x: number, y: number): boolean => {
    const m = 4;
    for (let i = 0; i < regions.length; i++) {
      const r = regions[i];
      if (x < r.left - m || x >= r.right + m || y < r.top - m || y >= r.bottom + m) {
        continue;
      }
      if (r.polygon && r.polygon.length >= 3) {
        for (let p = 0; p < r.polygon.length; p++) {
          const a = r.polygon[p];
          const b = r.polygon[(p + 1) % r.polygon.length];
          if (distanceToSegment(x, y, a, b) <= m) return true;
        }
      } else if (
        Math.abs(x - r.left) <= m ||
        Math.abs(x - r.right) <= m ||
        Math.abs(y - r.top) <= m ||
        Math.abs(y - r.bottom) <= m
      ) {
        return true;
      }
    }
    return false;
  };

  for (let gy = 0; gy < gridRows; gy++) {
    const y0 = Math.floor((gy * height) / gridRows);
    const y1 = Math.floor(((gy + 1) * height) / gridRows);
    for (let gx = 0; gx < gridCols; gx++) {
      const x0 = Math.floor((gx * width) / gridCols);
      const x1 = Math.floor(((gx + 1) * width) / gridCols);
      let ink = 0;
      let outside = 0;
      let sampled = 0;
      for (let y = y0; y < y1; y += 4) {
        for (let x = x0; x < x1; x += 4) {
          sampled++;
          if (grayAtArgb(argb, width, height, x, y) < 185) {
            ink++;
            if (!insideCrop(x, y) && !besideCropEdge(x, y)) outside++;
          }
        }
      }
      if (sampled > 0 && ink / sampled >= 0.1) {
        denseInk += ink;
        denseUncoveredInk += outside;
      }
    }
  }
  const uncoveredContent = denseInk === 0 ? 0 : denseUncoveredInk / denseInk;

  const pageArea = width * height;
  let aspectSum = 0;
  let areaSum = 0;
  let tinyCount = 0;

  for (const r of regions) {
    const rw = Math.max(1, r.right - r.left);
    const rh = Math.max(1, r.bottom - r.top);
    const ratio = Math.max(rw / rh, rh / rw);
    aspectSum += ratio <= 3.8 ? 1 : ratio >= 7.0 ? 0 : (7.0 - ratio) / 3.2;

    const area = Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
    const frac = area / pageArea;
    areaSum += frac >= 0.018 ? 1 : frac <= 0.004 ? 0 : (frac - 0.004) / 0.014;
    if (area < pageArea * 0.008) tinyCount++;
  }
  const geometry = (aspectSum / regions.length + areaSum / regions.length) / 2;

  let overlapPenalty = 0;
  let comparisons = 0;
  for (let i = 0; i < regions.length; i++) {
    for (let j = i + 1; j < regions.length; j++) {
      const a = regions[i];
      const b = regions[j];
      const iw = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const ih = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const inter = iw * ih;
      const areaA = Math.max(1, a.right - a.left) * Math.max(1, a.bottom - a.top);
      const areaB = Math.max(1, b.right - b.left) * Math.max(1, b.bottom - b.top);
      overlapPenalty += inter / Math.min(areaA, areaB);
      comparisons++;
    }
  }
  const overlap = comparisons === 0 ? 0 : Math.min(1, Math.max(0, overlapPenalty / comparisons));
  const readability = Math.min(1, Math.max(0, 1 - tinyCount / regions.length));

  const score = Math.min(
    1,
    Math.max(
      0,
      cover.coverage * 0.3 +
        borderSupport * 0.1 +
        boundaryContinuity * 0.15 +
        geometry * 0.15 +
        (1 - overlap) * 0.15 +
        readability * 0.15
    )
  );

  const reasons: string[] = [];
  if (cover.coverage < 0.42) reasons.push('low_page_coverage');
  if (cover.largestHole > 0.2) reasons.push('large_uncovered_area');
  if (uncoveredContent > 0.24) reasons.push('dense_content_outside_crops');
  if (overlap > 0.4) reasons.push('excessive_region_overlap');
  if (readability < 0.5) reasons.push('too_many_small_regions');
  if (borderSupport < 0.06) reasons.push('weak_crop_boundary_evidence');
  if (boundaryContinuity < 0.12) reasons.push('no_coherent_panel_border');
  if (score < 0.4) reasons.push('low_combined_score');

  const accepted =
    cover.coverage >= 0.42 &&
    cover.largestHole <= 0.2 &&
    overlap <= 0.4 &&
    readability >= 0.5 &&
    boundaryContinuity >= 0.12 &&
    uncoveredContent <= 0.24 &&
    score >= 0.4;

  return {
    score,
    coverage: cover.coverage,
    largestHole: cover.largestHole,
    borderSupport,
    boundaryContinuity,
    geometry,
    overlap,
    readability,
    uncoveredContent,
    accepted,
    reasons,
  };
}
