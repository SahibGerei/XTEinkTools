import type { PanelBoundaryCandidate } from './boundaryGeometry';
import type { Point } from '../types';

export interface PanelBoundaryCorridor {
  id: number;
  edgeIds: [number, number];
  start: Point;
  end: Point;
  width: number;
  overlapRatio: number;
  confidence: number;
  /** Fraction of longitudinal samples whose corridor interior is visually quiet. */
  uniformity: number;
}

export interface BoundaryGroupingResult {
  corridors: PanelBoundaryCorridor[];
  frameCandidateIds: number[];
  unpairedCandidateIds: number[];
}

function angleDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}

function colorDistance(a: number, b: number): number {
  const dr = ((a >>> 16) & 255) - ((b >>> 16) & 255);
  const dg = ((a >>> 8) & 255) - ((b >>> 8) & 255);
  const db = (a & 255) - (b & 255);
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function sampleUniformity(
  pixels: Uint32Array | undefined,
  imageWidth: number,
  imageHeight: number,
  start: Point,
  end: Point,
  corridorWidth: number
): number {
  if (!pixels || pixels.length < imageWidth * imageHeight) return 0.5;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const span = Math.hypot(dx, dy);
  if (span < 1) return 0;
  const tx = dx / span;
  const ty = dy / span;
  const nx = -ty;
  const ny = tx;
  const half = corridorWidth / 2;
  const alongSamples = 11;
  const acrossSamples = 5;
  let quiet = 0;
  let sampled = 0;

  // Robust longitudinal voting lets a bubble or ink stroke interrupt a gutter
  // locally without invalidating the whole corridor.
  for (let i = 1; i < alongSamples - 1; i++) {
    const t = i / (alongSamples - 1);
    const cx = start.x + dx * t;
    const cy = start.y + dy * t;
    const colors: number[] = [];
    for (let j = 0; j < acrossSamples; j++) {
      const offset = -half + (corridorWidth * j) / (acrossSamples - 1);
      const x = Math.max(0, Math.min(imageWidth - 1, Math.round(cx + nx * offset)));
      const y = Math.max(0, Math.min(imageHeight - 1, Math.round(cy + ny * offset)));
      colors.push(pixels[y * imageWidth + x]);
    }
    let variation = 0;
    for (let j = 1; j < colors.length; j++) variation += colorDistance(colors[j - 1], colors[j]);
    variation /= colors.length - 1;
    if (variation <= 24) quiet++;
    sampled++;
  }
  return sampled ? quiet / sampled : 0;
}

function length(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Groups two detected gutter edges into one centerline corridor.
 * This is diagnostic post-processing only; it never changes the detector output.
 */
export function groupBoundaryCorridors(
  candidates: PanelBoundaryCandidate[],
  width: number,
  height: number,
  pixels?: Uint32Array
): BoundaryGroupingResult {
  const minDimension = Math.min(width, height);
  const frameMargin = Math.max(10, minDimension * 0.022);
  const frameCandidateIds = new Set<number>();

  for (const candidate of candidates) {
    const dx = candidate.end.x - candidate.start.x;
    const dy = candidate.end.y - candidate.start.y;
    const span = length(candidate.start, candidate.end);
    const horizontalLike = Math.abs(dy) <= Math.abs(dx) * 0.16;
    const verticalLike = Math.abs(dx) <= Math.abs(dy) * 0.16;
    const nearOuterEdge = [candidate.start, candidate.end].every((p) =>
      p.x <= frameMargin || p.x >= width - 1 - frameMargin ||
      p.y <= frameMargin || p.y >= height - 1 - frameMargin
    );
    if (nearOuterEdge && span >= Math.max(width, height) * 0.68 && (horizontalLike || verticalLike)) {
      frameCandidateIds.add(candidate.id);
    }
  }

  const eligible = candidates.filter((candidate) => !frameCandidateIds.has(candidate.id));
  const possible: Array<{ a: PanelBoundaryCandidate; b: PanelBoundaryCandidate; width: number; overlap: number; score: number; start: Point; end: Point; uniformity: number }> = [];

  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const a = eligible[i];
      const b = eligible[j];
      if (angleDistance(a.orientationDeg, b.orientationDeg) > 4) continue;

      const dx = a.end.x - a.start.x;
      const dy = a.end.y - a.start.y;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const tx = dx / len;
      const ty = dy / len;
      const nx = -ty;
      const ny = tx;
      const project = (p: Point) => ({ t: p.x * tx + p.y * ty, n: p.x * nx + p.y * ny });
      const aa = [project(a.start), project(a.end)].sort((p, q) => p.t - q.t);
      const bb = [project(b.start), project(b.end)].sort((p, q) => p.t - q.t);
      const overlapStart = Math.max(aa[0].t, bb[0].t);
      const overlapEnd = Math.min(aa[1].t, bb[1].t);
      const overlapLength = overlapEnd - overlapStart;
      const shorter = Math.min(aa[1].t - aa[0].t, bb[1].t - bb[0].t);
      const overlapRatio = shorter > 0 ? overlapLength / shorter : 0;
      if (overlapRatio < 0.58) continue;

      const aNormal = (aa[0].n + aa[1].n) / 2;
      const bNormal = (bb[0].n + bb[1].n) / 2;
      const corridorWidth = Math.abs(aNormal - bNormal);
      if (corridorWidth < 4 || corridorWidth > Math.min(42, minDimension * 0.045)) continue;

      const centerNormal = (aNormal + bNormal) / 2;
      const start = { x: tx * overlapStart + nx * centerNormal, y: ty * overlapStart + ny * centerNormal };
      const end = { x: tx * overlapEnd + nx * centerNormal, y: ty * overlapEnd + ny * centerNormal };
      const uniformity = sampleUniformity(pixels, width, height, start, end, corridorWidth);
      const baseScore = overlapRatio * Math.min(a.confidence, b.confidence) * Math.min(1, corridorWidth / 10);
      // Keep uncertain candidates; the image evidence ranks them instead of hard-rejecting.
      const score = baseScore * (0.55 + 0.45 * uniformity);
      possible.push({ a, b, width: corridorWidth, overlap: overlapRatio, score, start, end, uniformity });
    }
  }

  possible.sort((a, b) => b.score - a.score);
  const used = new Set<number>();
  const corridors: PanelBoundaryCorridor[] = [];
  for (const pair of possible) {
    if (used.has(pair.a.id) || used.has(pair.b.id)) continue;
    used.add(pair.a.id);
    used.add(pair.b.id);
    corridors.push({
      id: corridors.length,
      edgeIds: [pair.a.id, pair.b.id],
      start: pair.start,
      end: pair.end,
      width: pair.width,
      overlapRatio: pair.overlap,
      confidence: Math.min(1, pair.score),
      uniformity: pair.uniformity,
    });
  }

  return {
    corridors,
    frameCandidateIds: [...frameCandidateIds],
    unpairedCandidateIds: eligible.filter((item) => !used.has(item.id)).map((item) => item.id),
  };
}
