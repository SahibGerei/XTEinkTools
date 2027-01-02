import type { Point } from '../types';

export interface PanelBoundaryCandidate {
  id: number;
  start: Point;
  end: Point;
  orientationDeg: number;
  length: number;
  support: number;
  coverage: number;
  continuity: number;
  gapRatio: number;
  sideContrast: number;
  confidence: number;
}

interface EdgePoint {
  x: number;
  y: number;
  normalDeg: number;
  strength: number;
}

interface Peak {
  theta: number;
  rho: number;
  votes: number;
}

const THETA_STEP = 2;
const THETA_COUNT = 180 / THETA_STEP;

function channel(c: number, shift: number): number {
  return (c >>> shift) & 255;
}

function colorDistance(a: number, b: number): number {
  const dr = channel(a, 16) - channel(b, 16);
  const dg = channel(a, 8) - channel(b, 8);
  const db = channel(a, 0) - channel(b, 0);
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function luminance(c: number): number {
  return channel(c, 16) * 0.299 + channel(c, 8) * 0.587 + channel(c, 0) * 0.114;
}

function angleDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}

function sampleColor(
  argb: Uint32Array,
  width: number,
  height: number,
  x: number,
  y: number
): number {
  const sx = Math.max(0, Math.min(width - 1, Math.round(x)));
  const sy = Math.max(0, Math.min(height - 1, Math.round(y)));
  return argb[sy * width + sx];
}

function collectEdges(
  width: number,
  height: number,
  argb: Uint32Array,
  stride: number
): EdgePoint[] {
  const points: EdgePoint[] = [];
  for (let y = 1; y < height - 1; y += stride) {
    for (let x = 1; x < width - 1; x += stride) {
      const left = argb[y * width + x - 1];
      const right = argb[y * width + x + 1];
      const up = argb[(y - 1) * width + x];
      const down = argb[(y + 1) * width + x];

      let bestGX = 0;
      let bestGY = 0;
      let bestMagnitude = 0;
      for (const shift of [16, 8, 0]) {
        const gx = channel(right, shift) - channel(left, shift);
        const gy = channel(down, shift) - channel(up, shift);
        const magnitude = gx * gx + gy * gy;
        if (magnitude > bestMagnitude) {
          bestMagnitude = magnitude;
          bestGX = gx;
          bestGY = gy;
        }
      }

      const strength = Math.sqrt(bestMagnitude);
      if (strength < 34) continue;
      const normalDeg = ((Math.atan2(bestGY, bestGX) * 180) / Math.PI + 180) % 180;
      points.push({ x, y, normalDeg, strength });
    }
  }
  return points;
}

function findPeaks(
  width: number,
  height: number,
  points: EdgePoint[],
  stride: number,
  maxPeaks = 36
): Peak[] {
  const rhoMax = Math.ceil(Math.hypot(width, height));
  const rhoBins = rhoMax * 2 + 1;
  const accumulator = new Uint32Array(THETA_COUNT * rhoBins);
  const cosTable = new Float32Array(THETA_COUNT);
  const sinTable = new Float32Array(THETA_COUNT);

  for (let t = 0; t < THETA_COUNT; t++) {
    const rad = (t * THETA_STEP * Math.PI) / 180;
    cosTable[t] = Math.cos(rad);
    sinTable[t] = Math.sin(rad);
  }

  for (const p of points) {
    const center = Math.round(p.normalDeg / THETA_STEP) % THETA_COUNT;
    for (let dt = -2; dt <= 2; dt++) {
      const t = (center + dt + THETA_COUNT) % THETA_COUNT;
      const rho = Math.round(p.x * cosTable[t] + p.y * sinTable[t]) + rhoMax;
      if (rho >= 0 && rho < rhoBins) accumulator[t * rhoBins + rho]++;
    }
  }

  const minVotes = Math.max(18, Math.floor((Math.min(width, height) * 0.045) / stride));
  const peaks: Peak[] = [];
  for (let t = 0; t < THETA_COUNT; t++) {
    const base = t * rhoBins;
    for (let r = 3; r < rhoBins - 3; r++) {
      const votes = accumulator[base + r];
      if (votes < minVotes) continue;
      let maximum = true;
      for (let dt = -2; dt <= 2 && maximum; dt++) {
        const nt = (t + dt + THETA_COUNT) % THETA_COUNT;
        const nbase = nt * rhoBins;
        for (let dr = -3; dr <= 3; dr++) {
          if (dt === 0 && dr === 0) continue;
          if (accumulator[nbase + r + dr] > votes) {
            maximum = false;
            break;
          }
        }
      }
      if (maximum) peaks.push({ theta: t * THETA_STEP, rho: r - rhoMax, votes });
    }
  }

  peaks.sort((a, b) => b.votes - a.votes);
  const selected: Peak[] = [];
  const centerX = width / 2;
  const centerY = height / 2;
  const centerOffset = (item: Peak): number => {
    const rad = (item.theta * Math.PI) / 180;
    return item.rho - centerX * Math.cos(rad) - centerY * Math.sin(rad);
  };
  for (const peak of peaks) {
    if (
      selected.every((other) => {
        if (angleDistance(other.theta, peak.theta) > 5) return true;
        const a = centerOffset(other);
        const b = centerOffset(peak);
        return Math.min(Math.abs(a - b), Math.abs(a + b)) > Math.max(5, stride * 3);
      })
    ) {
      selected.push(peak);
      if (selected.length >= maxPeaks) break;
    }
  }
  return selected;
}

function evaluatePeak(
  peak: Peak,
  points: EdgePoint[],
  width: number,
  height: number,
  argb: Uint32Array,
  stride: number,
  id: number
): PanelBoundaryCandidate | null {
  const theta = (peak.theta * Math.PI) / 180;
  const nx = Math.cos(theta);
  const ny = Math.sin(theta);
  const tx = -ny;
  const ty = nx;
  const tolerance = Math.max(2.8, stride * 1.6);
  const projections: number[] = [];

  for (const p of points) {
    if (angleDistance(p.normalDeg, peak.theta) > 6) continue;
    const distance = Math.abs(p.x * nx + p.y * ny - peak.rho);
    if (distance <= tolerance) projections.push(p.x * tx + p.y * ty);
  }
  if (projections.length < 12) return null;

  projections.sort((a, b) => a - b);
  const minT = projections[0];
  const maxT = projections[projections.length - 1];
  const length = maxT - minT;
  const minLength = Math.max(80, Math.min(width, height) * 0.18);
  if (length < minLength) return null;

  const binSize = Math.max(8, stride * 4);
  const binCount = Math.max(1, Math.ceil(length / binSize));
  const occupied = new Uint8Array(binCount);
  for (const t of projections) {
    const index = Math.max(0, Math.min(binCount - 1, Math.floor((t - minT) / binSize)));
    occupied[index] = 1;
  }

  let occupiedCount = 0;
  let longestRun = 0;
  let run = 0;
  for (const value of occupied) {
    if (value) {
      occupiedCount++;
      run++;
      longestRun = Math.max(longestRun, run);
    } else {
      run = 0;
    }
  }
  const coverage = occupiedCount / binCount;
  const continuity = longestRun / binCount;
  if (coverage < 0.055 || (coverage < 0.1 && continuity < 0.06)) return null;

  let contrastSum = 0;
  let chromaSum = 0;
  let contrastSamples = 0;
  const sampleStep = Math.max(6, stride * 3);
  const offset = Math.max(5, stride * 3);
  for (let t = minT; t <= maxT; t += sampleStep) {
    const x = peak.rho * nx + t * tx;
    const y = peak.rho * ny + t * ty;
    if (x < 2 || x >= width - 2 || y < 2 || y >= height - 2) continue;
    const center = sampleColor(argb, width, height, x, y);
    const a = sampleColor(argb, width, height, x + nx * offset, y + ny * offset);
    const b = sampleColor(argb, width, height, x - nx * offset, y - ny * offset);
    const d = (colorDistance(center, a) + colorDistance(center, b)) / 2;
    const ld = (Math.abs(luminance(center) - luminance(a)) + Math.abs(luminance(center) - luminance(b))) / 2;
    contrastSum += Math.min(1, d / 220);
    chromaSum += Math.max(0, d - ld * 1.25) / 220;
    contrastSamples++;
  }

  const sideContrast = contrastSamples === 0 ? 0 : contrastSum / contrastSamples;
  const colorEvidence = contrastSamples === 0 ? 0 : chromaSum / contrastSamples;
  const lengthScore = Math.min(1, length / (Math.max(width, height) * 0.72));
  const confidence = Math.min(
    1,
    coverage * 0.3 + continuity * 0.2 + sideContrast * 0.25 + lengthScore * 0.25
  );
  if (confidence < 0.22) return null;

  const start = {
    x: peak.rho * nx + minT * tx,
    y: peak.rho * ny + minT * ty,
  };
  const end = {
    x: peak.rho * nx + maxT * tx,
    y: peak.rho * ny + maxT * ty,
  };
  const orientationDeg = (peak.theta + 90) % 180;

  return {
    id,
    start,
    end,
    orientationDeg,
    length,
    support: projections.length,
    coverage,
    continuity,
    gapRatio: 1 - coverage,
    sideContrast: Math.min(1, sideContrast * 0.75 + colorEvidence * 0.25),
    confidence,
  };
}

/**
 * Experimental, diagnostic-only boundary proposal engine.
 * It uses RGB-channel gradients rather than a grayscale threshold, so
 * chromatic separators remain visible even when their luminance is similar.
 * It does not create panel crops or alter the production routing path.
 */
export function detectPanelBoundaryGeometry(
  width: number,
  height: number,
  argb: Uint32Array,
  options: { maxCandidates?: number; maxPeaks?: number } = {}
): PanelBoundaryCandidate[] {
  if (width < 120 || height < 120 || argb.length < width * height) return [];

  const stride = Math.max(1, Math.ceil(Math.sqrt((width * height) / 420_000)));
  const points = collectEdges(width, height, argb, stride);
  if (points.length < 80) return [];

  const maxCandidates = Math.max(1, options.maxCandidates ?? 24);
  const peaks = findPeaks(width, height, points, stride, Math.max(maxCandidates, options.maxPeaks ?? 36));
  const candidates: PanelBoundaryCandidate[] = [];
  for (const peak of peaks) {
    const candidate = evaluatePeak(peak, points, width, height, argb, stride, candidates.length);
    if (!candidate) continue;
    const duplicate = candidates.some((other) => {
      if (angleDistance(other.orientationDeg, candidate.orientationDeg) > 4) return false;
      const rad = ((candidate.orientationDeg - 90) * Math.PI) / 180;
      const nx = Math.cos(rad);
      const ny = Math.sin(rad);
      const cx = width / 2;
      const cy = height / 2;
      const offset = (line: PanelBoundaryCandidate): number => {
        const mx = (line.start.x + line.end.x) / 2;
        const my = (line.start.y + line.end.y) / 2;
        return (mx - cx) * nx + (my - cy) * ny;
      };
      const a = offset(other);
      const b = offset(candidate);
      return Math.min(Math.abs(a - b), Math.abs(a + b)) <= 8;
    });
    if (!duplicate) candidates.push({ ...candidate, id: candidates.length });
  }

  return candidates.sort((a, b) => b.confidence - a.confidence).slice(0, maxCandidates);
}
