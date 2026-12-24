import type { PanelRegion } from '../types';
import { HIGH_QUALITY_RESCUE_POLICY, selectCandidate } from './candidateSelector';
import { mergeHorizontalBands } from './horizontalBandMerge';
import { detectHybridTopology } from './hybridTopology';
import { detectLocalZone } from './localZone';
import { detectQuadrilateralFallback } from './quadrilateral';
import { assessQuality } from './qualityEvaluator';
import { detectRowLocal, hasConfirmedFullWidthGutters } from './rowLocal';
import { screenRatioHorizontalFallback } from './screenRatioFallback';
import { detectFullWidthReadingBands, detectThreeBand } from './threeBand';
import { detectTopologyContact } from './topologyContact';
import { imageDataToArgb } from './utils';

export type PageType = 'REGULAR_GRID' | 'ASYMMETRIC' | 'DIAGONAL' | 'MIXED' | 'OPEN';


type JunctionAxis = 'horizontal' | 'vertical';

interface JunctionSplit {
  axis: JunctionAxis;
  coordinate: number;
  score: number;
  support: number;
}

function junctionGray(pixel: number): number {
  return ((((pixel >>> 16) & 255) * 299 +
    ((pixel >>> 8) & 255) * 587 + (pixel & 255) * 114) / 1000);
}

function findJunctionSplit(
  width: number,
  height: number,
  pixels: Uint32Array,
  region: PanelRegion,
  axis: JunctionAxis,
  diagnostic = false
): JunctionSplit | null {
  const span = axis === 'horizontal' ? region.right - region.left : region.bottom - region.top;
  const depth = axis === 'horizontal' ? region.bottom - region.top : region.right - region.left;
  const margin = Math.max(12, Math.floor(depth * 0.16));
  if (depth <= margin * 2) return null;
  const crossStart = axis === 'horizontal' ? region.left : region.top;
  const crossEnd = axis === 'horizontal' ? region.right : region.bottom;
  const crossStep = Math.max(2, Math.floor(span / 180));
  const offsets = [-2, -1, 1, 2];
  let best: JunctionSplit | null = null;

  for (let local = margin; local <= depth - margin; local += 2) {
    const coordinate = (axis === 'horizontal' ? region.top : region.left) + local;
    let total = 0;
    let supported = 0;
    let count = 0;
    for (let cross = crossStart + Math.floor(span * 0.035);
      cross < crossEnd - Math.floor(span * 0.035); cross += crossStep) {
      const x = axis === 'horizontal' ? cross : coordinate;
      const y = axis === 'horizontal' ? coordinate : cross;
      let edge = 0;
      for (const offset of offsets) {
        const a = axis === 'horizontal'
          ? junctionGray(pixels[(y + offset) * width + x])
          : junctionGray(pixels[y * width + x + offset]);
        const b = axis === 'horizontal'
          ? junctionGray(pixels[(y - offset) * width + x])
          : junctionGray(pixels[y * width + x - offset]);
        edge += Math.abs(a - b);
      }
      const cost = edge / offsets.length;
      const center = axis === 'horizontal'
        ? junctionGray(pixels[y * width + x])
        : junctionGray(pixels[y * width + x]);
      const before = axis === 'horizontal'
        ? junctionGray(pixels[(y - 9) * width + x])
        : junctionGray(pixels[y * width + x - 9]);
      const after = axis === 'horizontal'
        ? junctionGray(pixels[(y + 9) * width + x])
        : junctionGray(pixels[y * width + x + 9]);
      const gutterContrast = Math.min(Math.abs(center - before), Math.abs(center - after));
      total += cost;
      // Quiet blank artwork is not a gutter: the centre of a separator must
      // also contrast with both adjacent panel interiors.
      if (cost <= 30 && gutterContrast >= 14) supported++;
      count++;
    }
    if (!count) continue;
    const support = supported / count;
    const score = total / count;
    if ((diagnostic || (support >= 0.74 && score <= 30)) &&
      (!best || support > best.support + 0.015 ||
        (Math.abs(support - best.support) <= 0.015 && score < best.score))) {
      best = { axis, coordinate, score, support };
    }
  }
  return best;
}

export function diagnoseJunctionTopology(
  width: number,
  height: number,
  pixels: Uint32Array
): Array<{ region: PanelRegion; depth: number; candidates: JunctionSplit[]; selected: JunctionSplit | null }> {
  if (width < 100 || height < 100 || pixels.length < width * height) return [];
  const pageArea = width * height;
  const trace: Array<{ region: PanelRegion; depth: number; candidates: JunctionSplit[]; selected: JunctionSplit | null }> = [];
  const pending: Array<{ region: PanelRegion; depth: number }> = [
    { region: { left: 0, top: 0, right: width, bottom: height }, depth: 0 },
  ];
  while (pending.length && trace.length < 15) {
    const current = pending.shift()!;
    const region = current.region;
    const candidates = [
      findJunctionSplit(width, height, pixels, region, 'horizontal', true),
      findJunctionSplit(width, height, pixels, region, 'vertical', true),
    ].filter((candidate): candidate is JunctionSplit => candidate !== null)
      .sort((a, b) => b.support - a.support || a.score - b.score);
    let selected: JunctionSplit | null = null;
    if (current.depth < 3) {
      for (const candidate of candidates) {
        const parts: [PanelRegion, PanelRegion] = candidate.axis === 'horizontal'
          ? [
              { left: region.left, top: region.top, right: region.right, bottom: Math.max(region.top + 1, candidate.coordinate - 4) },
              { left: region.left, top: Math.min(region.bottom - 1, candidate.coordinate + 4), right: region.right, bottom: region.bottom },
            ]
          : [
              { left: region.left, top: region.top, right: Math.max(region.left + 1, candidate.coordinate - 4), bottom: region.bottom },
              { left: Math.min(region.right - 1, candidate.coordinate + 4), top: region.top, right: region.right, bottom: region.bottom },
            ];
        if (parts.every((part) =>
          (part.right - part.left) * (part.bottom - part.top) >= pageArea * 0.055 &&
          part.right - part.left >= width * 0.10 &&
          part.bottom - part.top >= height * 0.075
        )) {
          selected = candidate;
          pending.push(
            { region: parts[0], depth: current.depth + 1 },
            { region: parts[1], depth: current.depth + 1 }
          );
          break;
        }
      }
    }
    trace.push({ region, depth: current.depth, candidates, selected });
  }
  return trace;
}

export function detectJunctionTopology(
  width: number,
  height: number,
  pixels: Uint32Array,
  rtl: boolean
): PanelRegion[] {
  if (width < 100 || height < 100 || pixels.length < width * height) return [];
  const pageArea = width * height;
  const leaves: PanelRegion[] = [];
  const pending: Array<{ region: PanelRegion; depth: number }> = [
    { region: { left: 0, top: 0, right: width, bottom: height }, depth: 0 },
  ];

  while (pending.length && leaves.length + pending.length <= 8) {
    const current = pending.shift()!;
    const region = current.region;
    if (current.depth >= 3) {
      leaves.push(region);
      continue;
    }
    const candidates = [
      findJunctionSplit(width, height, pixels, region, 'horizontal'),
      findJunctionSplit(width, height, pixels, region, 'vertical'),
    ].filter((candidate): candidate is JunctionSplit => candidate !== null);
    candidates.sort((a, b) => b.support - a.support || a.score - b.score ||
      (a.axis === 'horizontal' ? -1 : 1));

    let pair: [PanelRegion, PanelRegion] | null = null;
    for (const candidate of candidates) {
      const parts: [PanelRegion, PanelRegion] = candidate.axis === 'horizontal'
        ? [
            { left: region.left, top: region.top, right: region.right, bottom: Math.max(region.top + 1, candidate.coordinate - 4) },
            { left: region.left, top: Math.min(region.bottom - 1, candidate.coordinate + 4), right: region.right, bottom: region.bottom },
          ]
        : [
            { left: region.left, top: region.top, right: Math.max(region.left + 1, candidate.coordinate - 4), bottom: region.bottom },
            { left: Math.min(region.right - 1, candidate.coordinate + 4), top: region.top, right: region.right, bottom: region.bottom },
          ];
      if (parts.every((part) =>
        (part.right - part.left) * (part.bottom - part.top) >= pageArea * 0.055 &&
        part.right - part.left >= width * 0.10 &&
        part.bottom - part.top >= height * 0.075
      )) {
        pair = parts;
        break;
      }
    }
    if (!pair) {
      leaves.push(region);
      continue;
    }
    pending.push(
      { region: pair[0], depth: current.depth + 1 },
      { region: pair[1], depth: current.depth + 1 }
    );
  }
  leaves.push(...pending.map((item) => item.region));
  if (leaves.length < 2 || leaves.length > 8) return [];

  const sorted = [...leaves].sort((a, b) => a.top - b.top || a.left - b.left);
  const rows: PanelRegion[][] = [];
  for (const region of sorted) {
    const center = (region.top + region.bottom) / 2;
    const row = rows[rows.length - 1];
    const rowCenter = row
      ? row.reduce((sum, item) => sum + (item.top + item.bottom) / 2, 0) / row.length
      : null;
    if (!row || rowCenter === null ||
      Math.abs(center - rowCenter) > Math.max(18, (region.bottom - region.top) * 0.22)) {
      rows.push([region]);
    } else {
      row.push(region);
    }
  }
  return rows.flatMap((row) =>
    row.sort((a, b) => rtl ? b.left - a.left : a.left - b.left)
  );
}

interface Segment {
  angle: number;
  rho: number;
  length: number;
  support: number;
}

function lineOrientation(normalAngle: number): number {
  return (normalAngle + 90) % 180;
}

function coherentSegments(
  points: { x: number; y: number }[],
  width: number,
  height: number
): Segment[] {
  if (points.length < 80) return [];
  const thetaStep = 3;
  const thetaCount = 180 / thetaStep;
  const rhoMax = Math.floor(Math.hypot(width, height));
  const rhoBins = rhoMax * 2 + 1;
  const accumulator = new Int32Array(thetaCount * rhoBins);
  const cosTable = new Float64Array(thetaCount);
  const sinTable = new Float64Array(thetaCount);
  for (let t = 0; t < thetaCount; t++) {
    const rad = ((t * thetaStep) * Math.PI) / 180;
    cosTable[t] = Math.cos(rad);
    sinTable[t] = Math.sin(rad);
  }

  for (let i = 0; i < points.length; i++) {
    const px = points[i].x;
    const py = points[i].y;
    for (let t = 0; t < thetaCount; t++) {
      const rho = Math.floor(px * cosTable[t] + py * sinTable[t]) + rhoMax;
      if (rho >= 0 && rho < rhoBins) {
        accumulator[t * rhoBins + rho]++;
      }
    }
  }

  const minVotes = Math.max(18, Math.floor(points.length / 180));
  const peaks: { t: number; r: number; votes: number }[] = [];
  for (let t = 0; t < thetaCount; t++) {
    const base = t * rhoBins;
    for (let r = 2; r < rhoBins - 2; r++) {
      const votes = accumulator[base + r];
      if (votes < minVotes) continue;
      let isMax = true;
      for (let dt = -1; dt <= 1 && isMax; dt++) {
        const nt = (t + dt + thetaCount) % thetaCount;
        const nBase = nt * rhoBins;
        for (let dr = -2; dr <= 2; dr++) {
          if (dt === 0 && dr === 0) continue;
          if (accumulator[nBase + r + dr] > votes) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) peaks.push({ t, r, votes });
    }
  }

  peaks.sort((a, b) => b.votes - a.votes);
  const selected = peaks.slice(0, 90);
  const result: Segment[] = [];
  const minSegLen = Math.max(width, height) * 0.12;

  for (const { t, r, votes } of selected) {
    const angle = t * thetaStep;
    const c = cosTable[t];
    const s = sinTable[t];
    const rOffset = r - rhoMax;
    const bins = new Set<number>();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (Math.abs(p.x * c + p.y * s - rOffset) <= 2.8) {
        bins.add(((-p.x * s + p.y * c) / 5) | 0);
      }
    }
    if (bins.size === 0) continue;
    const sorted = Array.from(bins).sort((a, b) => a - b);
    let bestRun = 1;
    let run = 1;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] - sorted[i - 1] <= 2) {
        run++;
        if (run > bestRun) bestRun = run;
      } else {
        run = 1;
      }
    }
    const length = bestRun * 5;
    if (length < minSegLen) continue;
    const dup = result.some((seg) => {
      const d = Math.abs(seg.angle - angle);
      return Math.min(d, 180 - d) <= 6 && Math.abs(seg.rho - r) <= 9;
    });
    if (!dup) result.push({ angle, rho: r, length, support: votes });
  }
  return result;
}

function classifyPage(width: number, height: number, argb: Uint32Array): PageType {
  const size = width * height;
  const gray = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const c = argb[i];
    gray[i] = ((((c >>> 16) & 255) * 299 + ((c >>> 8) & 255) * 587 + (c & 255) * 114) / 1000) | 0;
  }

  const border: number[] = [];
  const sx = Math.max(1, Math.floor(width / 160));
  const sy = Math.max(1, Math.floor(height / 160));
  for (let x = 0; x < width; x += sx) {
    border.push(gray[x], gray[(height - 1) * width + x]);
  }
  for (let y = 0; y < height; y += sy) {
    border.push(gray[y * width], gray[y * width + width - 1]);
  }
  border.sort((a, b) => a - b);
  const background = border[border.length >> 1];

  const countCorridors = (horizontal: boolean): number => {
    const axis = horizontal ? height : width;
    const cross = horizontal ? width : height;
    const from = Math.floor(axis * 0.06);
    const to = Math.floor(axis * 0.94);
    const profile = new Float32Array(to - from);
    const step = Math.max(1, Math.floor(cross / 220));
    const cFrom = Math.floor(cross * 0.04);
    const cTo = cross * 0.96;
    for (let a = from; a < to; a++) {
      let clear = 0;
      let n = 0;
      for (let c = cFrom; c < cTo; c += step) {
        const x = horizontal ? c : a;
        const y = horizontal ? a : c;
        const v = gray[y * width + x];
        if (Math.abs(v - background) <= 20 || v <= 24) clear++;
        n++;
      }
      profile[a - from] = n === 0 ? 0 : clear / n;
    }
    let count = 0;
    let i = 0;
    const minRun = Math.max(3, Math.floor(axis / 240));
    while (i < profile.length) {
      if (profile[i] < 0.965) {
        i++;
        continue;
      }
      const start = i;
      while (i < profile.length && profile[i] >= 0.965) i++;
      if (i - start >= minRun) count++;
    }
    return count;
  };

  let axialEnergy = 0;
  let diagonalEnergy = 0;
  const edgePoints: { x: number; y: number }[] = [];
  const stepX = Math.max(1, Math.floor(width / 420));
  const stepY = Math.max(1, Math.floor(height / 560));

  for (let y = 2; y < height - 2; y += stepY) {
    for (let x = 2; x < width - 2; x += stepX) {
      const i = y * width + x;
      const gx = Math.abs(gray[i + 1] - gray[i - 1]);
      const gy = Math.abs(gray[i + width] - gray[i - width]);
      const mag = gx + gy;
      if (mag < 64) continue;
      const lo = Math.min(gx, gy);
      const hi = Math.max(gx, gy);
      if (hi > 0 && lo / hi > 0.42) diagonalEnergy += mag;
      else axialEnergy += mag;
      if (
        edgePoints.length < 60000 &&
        x > width * 0.025 &&
        x < width * 0.975 &&
        y > height * 0.025 &&
        y < height * 0.975
      ) {
        edgePoints.push({ x, y });
      }
    }
  }

  const total = axialEnergy + diagonalEnergy;
  const energyRatio = total === 0 ? 0 : diagonalEnergy / total;
  const segments = coherentSegments(edgePoints, width, height);
  const minLen = Math.floor(Math.max(width, height) * 0.22);
  const accepted = segments.filter((s) => s.length >= minLen);

  let horizontalLines = 0;
  let verticalLines = 0;
  let diagonalLines = 0;
  let longestDiag = 0;
  for (const s of accepted) {
    const a = lineOrientation(s.angle);
    if (a < 12 || a > 168) horizontalLines++;
    else if (a >= 78 && a <= 102) verticalLines++;
    else {
      diagonalLines++;
      if (s.length > longestDiag) longestDiag = s.length;
    }
  }
  const longestDiagFrac = longestDiag / Math.max(width, height);
  const horizontal = countCorridors(true);
  const vertical = countCorridors(false);

  const diagonalGeometry = diagonalLines >= 2 && longestDiagFrac >= 0.3;
  if (diagonalGeometry && horizontalLines + verticalLines >= 1) return 'MIXED';
  if (energyRatio >= 0.51 && verticalLines >= 2) return 'MIXED';
  if (diagonalGeometry) return 'DIAGONAL';
  if (horizontalLines >= 1 && verticalLines >= 1) return 'REGULAR_GRID';
  if (horizontalLines + verticalLines >= 1) return 'ASYMMETRIC';
  if (horizontal > 0 && vertical > 0) return 'REGULAR_GRID';
  if (horizontal + vertical >= 2) return 'ASYMMETRIC';
  return 'OPEN';
}

export interface RouterResult {
  pageType: PageType;
  detector: string;
  regions: PanelRegion[];
}

export function routePanelDetection(
  width: number,
  height: number,
  argb: Uint32Array,
  rtl: boolean
): RouterResult {
  const pageType = classifyPage(width, height, argb);

  let _rowLocal: PanelRegion[] | null | undefined;
  let _topology: PanelRegion[] | undefined;
  let _hybrid: PanelRegion[] | undefined;
  let _threeBand: PanelRegion[] | null | undefined;
  let _fullBands: PanelRegion[] | null | undefined;
  let _localZone: PanelRegion[] | null | undefined;

  const getRowLocal = () =>
    _rowLocal !== undefined ? _rowLocal : (_rowLocal = detectRowLocal(width, height, argb, rtl));
  const getTopology = () =>
    _topology !== undefined ? _topology : (_topology = detectTopologyContact(width, height, argb, rtl));
  const getHybrid = () =>
    _hybrid !== undefined ? _hybrid : (_hybrid = detectHybridTopology(width, height, argb, rtl));
  const getThreeBand = () =>
    _threeBand !== undefined ? _threeBand : (_threeBand = detectThreeBand(width, height, argb, rtl));
  const getFullBands = () =>
    _fullBands !== undefined ? _fullBands : (_fullBands = detectFullWidthReadingBands(width, height, argb));
  const getLocalZone = () =>
    _localZone !== undefined ? _localZone : (_localZone = detectLocalZone(width, height, argb, rtl));

  const acceptedMergedBands = (cand: PanelRegion[]): boolean => {
    if (cand.length < 2 || cand.length > 4) return false;
    if (cand.some((r) => r.left !== 0 || r.right !== width)) return false;
    const ordered = [...cand].sort((a, b) => a.top - b.top);
    for (let i = 0; i < ordered.length - 1; i++) {
      if (ordered[i].bottom > ordered[i + 1].top) return false;
    }
    return (
      assessQuality(width, height, argb, cand).accepted ||
      hasConfirmedFullWidthGutters(width, height, argb, ordered)
    );
  };

  const conservativeFallback = (): [PanelRegion[], string] => {
    const rowLocal = getRowLocal();
    if (rowLocal) {
      const merged = mergeHorizontalBands(width, height, rowLocal);
      if (merged.length < rowLocal.length && acceptedMergedBands(merged)) {
        return [merged, 'row_local_topology_fallback_horizontal_band_merge'];
      }
      if (
        assessQuality(width, height, argb, rowLocal).accepted ||
        hasConfirmedFullWidthGutters(width, height, argb, rowLocal)
      ) {
        return [rowLocal, 'row_local_topology_fallback'];
      }
    }
    const junction = detectJunctionTopology(width, height, argb, rtl);
    if (junction.length >= 2 && junction.length <= 8 &&
      assessQuality(width, height, argb, junction).accepted) {
      return [junction, 'recursive_local_separator_fallback'];
    }
    const hybrid = getHybrid();
    if (hybrid.length >= 2 && hybrid.length <= 12 && assessQuality(width, height, argb, hybrid).accepted) {
      return [hybrid, 'hybrid_barrier_topology_fallback'];
    }
    const local = getLocalZone();
    if (local && assessQuality(width, height, argb, local).accepted) {
      return [local, 'local_zone_topology_fallback'];
    }
    const adaptive = getThreeBand();
    if (adaptive && adaptive.length >= 2 && assessQuality(width, height, argb, adaptive).accepted) {
      return [adaptive, 'three_band_topology_fallback'];
    }
    const ratio = screenRatioHorizontalFallback(width, height, 800, 480, argb);
    return [ratio, `screen_ratio_horizontal_fallback_${ratio.length}`];
  };

  let regions: PanelRegion[] = [];
  let detector = 'full_page';

  if (pageType === 'MIXED' || pageType === 'DIAGONAL') {
    const rowBands = getRowLocal();
    const mergedRowBands = rowBands ? mergeHorizontalBands(width, height, rowBands) : null;
    const mergedFullWidth =
      mergedRowBands !== null &&
      rowBands !== null &&
      mergedRowBands.length < rowBands.length &&
      mergedRowBands.every((r) => r.left === 0 && r.right === width);
    const bandKeys = new Set((rowBands ?? []).map((r) => `${r.top}:${r.bottom}`));
    const hasOnlyFullWidth =
      rowBands !== null &&
      rowBands.length === bandKeys.size &&
      bandKeys.size >= 2 &&
      bandKeys.size <= 4 &&
      rowBands.every((r) => r.left === 0 && r.right === width);

    if (mergedFullWidth && mergedRowBands && acceptedMergedBands(mergedRowBands)) {
      regions = mergedRowBands;
      detector = 'row_local_merged_reading_bands';
    } else if (
      hasOnlyFullWidth &&
      rowBands &&
      (assessQuality(width, height, argb, rowBands).accepted ||
        hasConfirmedFullWidthGutters(width, height, argb, rowBands))
    ) {
      regions = rowBands;
      detector = 'row_local_full_width_reading_bands';
    } else {
      const topology = getHybrid();
      if (topology.length >= 2 && topology.length <= 12) {
        regions = topology;
        detector = 'hybrid_barrier_topology';
      } else {
        const legacy = detectQuadrilateralFallback(width, height);
        if (legacy) {
          regions = legacy;
          detector = 'legacy_page10_quadrilateral_fallback';
        } else {
          const bands = getThreeBand();
          if (bands) {
            regions = bands;
            detector = 'three_band_topology';
          } else {
            regions = [{ left: 0, top: 0, right: width, bottom: height }];
            detector = 'diagonal_or_mixed_uncertain_full_page';
          }
        }
      }
    }
  } else if (pageType === 'OPEN') {
    [regions, detector] = conservativeFallback();
  } else {
    const fullWidthBands = getFullBands();
    const fullWidthQuality = fullWidthBands ? assessQuality(width, height, argb, fullWidthBands) : null;
    const asymRows = pageType === 'ASYMMETRIC' ? getRowLocal() : null;
    const asymMerged = asymRows ? mergeHorizontalBands(width, height, asymRows) : null;
    const asymMergedQual =
      asymMerged &&
      asymRows &&
      asymMerged.length < asymRows.length &&
      asymMerged.every((r) => r.left === 0 && r.right === width)
        ? assessQuality(width, height, argb, asymMerged)
        : null;

    const topologyProbe = getTopology();
    const topologyProbeQual =
      topologyProbe.length > 3 ? assessQuality(width, height, argb, topologyProbe) : null;
    const rowProbe = getRowLocal();
    const hasBetterPanelLayout =
      (topologyProbe.length > 3 && topologyProbeQual?.accepted === true) ||
      (rowProbe !== null &&
        rowProbe.length > 3 &&
        assessQuality(width, height, argb, rowProbe).accepted);

    if (pageType === 'ASYMMETRIC' && asymMerged && asymMergedQual?.accepted && !hasBetterPanelLayout) {
      regions = asymMerged;
      detector = 'asymmetric_merged_reading_bands';
    } else if (
      fullWidthBands &&
      fullWidthBands.length === 3 &&
      fullWidthQuality?.accepted &&
      !hasBetterPanelLayout
    ) {
      regions = fullWidthBands;
      detector = 'three_full_width_reading_bands';
    } else {
      const topologyRegions = getTopology();
      regions = topologyRegions;
      detector = 'topology_contact';
      const rowLocal = getRowLocal();
      if (rowLocal) {
        const bandCount = new Set(rowLocal.map((r) => `${r.top}:${r.bottom}`)).size;
        const verticalSplits = rowLocal.length - bandCount;
        const baseQ = assessQuality(width, height, argb, topologyRegions);
        const rowQ = assessQuality(width, height, argb, rowLocal);
        const coherentBands =
          verticalSplits === 0 &&
          bandCount >= 2 &&
          bandCount <= 4 &&
          topologyRegions.length > bandCount;
        if (
          (rowQ.accepted || hasConfirmedFullWidthGutters(width, height, argb, rowLocal)) &&
          coherentBands
        ) {
          regions = rowLocal;
          detector = 'row_local_full_width_reading_bands';
        } else if (
          topologyRegions.length >= 2 &&
          topologyRegions.length <= 4 &&
          rowLocal.length > topologyRegions.length &&
          rowQ.accepted &&
          rowQ.score >= baseQ.score - 0.035
        ) {
          regions = rowLocal;
          detector = 'row_local_topology_refinement';
        }
      }
    }
  }

  // Finalize selection
  const preserveFive = detector === 'topology_contact' && regions.length === 5;
  if (
    !preserveFive &&
    detector !== 'legacy_page10_quadrilateral_fallback' &&
    !detector.startsWith('screen_ratio_horizontal_fallback')
  ) {
    const merged = mergeHorizontalBands(width, height, regions);
    if (merged.length < regions.length) {
      regions = merged;
      detector = `${detector}_horizontal_band_merge`;
    }
  }
  if (
    regions.length > 1 &&
    !detector.startsWith('screen_ratio_horizontal_fallback') &&
    detector !== 'legacy_page10_quadrilateral_fallback'
  ) {
    const q = assessQuality(width, height, argb, regions);
    if (!q.accepted && !hasConfirmedFullWidthGutters(width, height, argb, regions)) {
      const [fbReg, fbDet] = conservativeFallback();
      regions = fbReg;
      detector = fbDet === 'three_band_topology_fallback' ? fbDet : `${fbDet}_coverage_guard`;
    }
  }
  if (regions.length <= 1) {
    [regions, detector] = conservativeFallback();
  }

  const routedQuality = assessQuality(width, height, argb, regions);
  // Try the recursive local separator candidate when the selected route is
  // coarse or failed quality. This lets asymmetric T-junction layouts compete
  // with accepted-but-undersegmented two-panel topology results.
  if (!routedQuality.accepted || regions.length < 3 ||
    detector.startsWith('screen_ratio_horizontal_fallback')) {
    const junction = detectJunctionTopology(width, height, argb, rtl);
    const junctionQuality = junction.length >= 2
      ? assessQuality(width, height, argb, junction)
      : null;
    if (junction.length >= 2 && junction.length <= 8 && junctionQuality?.accepted &&
      (!routedQuality.accepted || regions.length < 3 || junction.length > regions.length)) {
      return {
        pageType,
        detector: 'recursive_local_separator_topology',
        regions: junction,
      };
    }
  }
  if (routedQuality.accepted) {
    return { pageType, detector, regions };
  }

  const rescue = selectCandidate(
    width,
    height,
    argb,
    [
      { detector: 'router', regions },
      { detector: 'row_local', regions: getRowLocal() ?? [] },
      { detector: 'topology_contact', regions: getTopology() },
      { detector: 'hybrid_topology', regions: getHybrid() },
      { detector: 'three_band', regions: getThreeBand() ?? [] },
      { detector: 'full_width_bands', regions: getFullBands() ?? [] },
      { detector: 'local_zone', regions: getLocalZone() ?? [] },
    ],
    HIGH_QUALITY_RESCUE_POLICY
  );

  if (rescue && rescue.detector !== 'router' && rescue.accepted && rescue.qualityScore >= 0.9) {
    return {
      pageType,
      detector: `high_quality_rescue_${rescue.detector}`,
      regions: rescue.regions,
    };
  }
  return { pageType, detector, regions };
}

export function detectPanelRegionsFromCanvas(src: HTMLCanvasElement, rtl: boolean): PanelRegion[] {
  const fullPage: PanelRegion = { left: 0, top: 0, right: src.width, bottom: src.height };
  if (src.width < 120 || src.height < 120) return [fullPage];

  const sw = Math.min(src.width, 900);
  const sh = Math.min(src.height, 1600);
  const sample = document.createElement('canvas');
  sample.width = sw;
  sample.height = sh;
  const sCtx = sample.getContext('2d', { willReadFrequently: true })!;
  sCtx.drawImage(src, 0, 0, sw, sh);
  const img = sCtx.getImageData(0, 0, sw, sh);
  const argb = imageDataToArgb(img.data, sw, sh);

  const { regions } = routePanelDetection(sw, sh, argb, rtl);
  if (regions.length <= 1) return [fullPage];

  return regions.map((region) => {
    const left = Math.max(0, Math.min(src.width - 1, Math.floor((region.left / sw) * src.width)));
    const top = Math.max(0, Math.min(src.height - 1, Math.floor((region.top / sh) * src.height)));
    const right = Math.max(left + 1, Math.min(src.width, Math.floor((region.right / sw) * src.width)));
    const bottom = Math.max(top + 1, Math.min(src.height, Math.floor((region.bottom / sh) * src.height)));
    const polygon = region.polygon?.map((point) => ({
      x: (point.x / sw) * src.width,
      y: (point.y / sh) * src.height,
    }));
    return { left, top, right, bottom, ...(polygon ? { polygon } : {}) };
  });
}

export function detectPanelsFromCanvas(src: HTMLCanvasElement, rtl: boolean): HTMLCanvasElement[] {
  const regions = detectPanelRegionsFromCanvas(src, rtl);
  if (regions.length <= 1) return [src];
  return regions.map((region) => {
    const width = region.right - region.left;
    const height = region.bottom - region.top;
    const crop = document.createElement('canvas');
    crop.width = width;
    crop.height = height;
    const ctx = crop.getContext('2d')!;
    if (region.polygon && region.polygon.length >= 3) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.beginPath();
      region.polygon.forEach((point, index) => {
        const x = point.x - region.left;
        const y = point.y - region.top;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.clip();
    }
    ctx.drawImage(src, region.left, region.top, width, height, 0, 0, width, height);
    return crop;
  });
}
