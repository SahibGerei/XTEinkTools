import type { PanelRegion } from '../types';
import { assessQuality } from './qualityEvaluator';
import { grayAtArgb } from './utils';

interface Line {
  position: number;
  support: number;
}

interface RowOption {
  regions: PanelRegion[];
  columns: number;
  support: number;
}

function combinations<T>(items: T[], count: number): T[][] {
  if (count <= 0 || count > items.length) return [];
  const result: T[][] = [];
  const current: T[] = [];
  const visit = (start: number) => {
    if (current.length === count) {
      result.push([...current]);
      return;
    }
    const rem = count - current.length;
    for (let i = start; i <= items.length - rem; i++) {
      current.push(items[i]);
      visit(i + 1);
      current.pop();
    }
  };
  visit(0);
  return result;
}

function hasWideWhiteCorridor(
  sampleAt: (pos: number) => number,
  center: number,
  axisLength: number
): boolean {
  if (sampleAt(center) < 205) return false;
  const minWidth = Math.max(4, Math.floor(axisLength * 0.004));
  const maxWidth = Math.max(18, Math.floor(axisLength * 0.08));
  let low = center;
  let high = center;
  while (low > 0 && center - low < maxWidth && sampleAt(low - 1) >= 205) low--;
  while (high < axisLength - 1 && high - center < maxWidth && sampleAt(high + 1) >= 205) high++;
  const gapWidth = high - low + 1;
  if (gapWidth < minWidth || gapWidth > maxWidth) return false;
  const flank = Math.max(3, Math.floor(gapWidth / 3));
  return sampleAt(low - flank) <= 193 && sampleAt(high + flank) <= 193;
}

function separatorPathEvidence(
  samples: number,
  positions: number[],
  local: Float32Array[],
  maxShift: number
): number {
  const penalty = 0.018;
  const pLen = positions.length;
  let previous = new Float32Array(local[0]);
  const back: Int32Array[] = [];

  for (let i = 1; i < samples; i++) {
    const current = new Float32Array(pLen);
    current.fill(-Infinity);
    const backRow = new Int32Array(pLen);
    backRow.fill(-1);
    for (let j = 0; j < pLen; j++) {
      const pj = positions[j];
      const lj = local[i][j];
      for (let k = 0; k < pLen; k++) {
        const shift = Math.abs(pj - positions[k]);
        if (shift > maxShift) continue;
        const cand = previous[k] - shift * penalty + lj;
        if (cand > current[j]) {
          current[j] = cand;
          backRow[j] = k;
        }
      }
    }
    previous = current;
    back.push(backRow);
  }

  let state = 0;
  let bestVal = previous[0];
  for (let j = 1; j < pLen; j++) {
    if (previous[j] > bestVal) {
      bestVal = previous[j];
      state = j;
    }
  }

  let hits = 0;
  let run = 0;
  let longest = 0;
  for (let i = samples - 1; i >= 0; i--) {
    const hit = local[i][state] > 0.5;
    if (hit) {
      hits++;
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
    if (i > 0) {
      const prior = back[i - 1][state];
      if (prior < 0) return 0;
      state = prior;
    }
  }
  return (hits / samples) * 0.65 + (longest / samples) * 0.35;
}

function horizontalSeparatorEvidence(
  width: number,
  height: number,
  y: number,
  argb: Uint32Array
): number {
  const samples = Math.max(24, Math.floor(width / 4));
  const radius = Math.max(14, Math.floor(height * 0.075));
  const step = 2;
  const posSet = new Set<number>();
  for (let p = y - radius; p <= y + radius; p += step) {
    posSet.add(Math.max(12, Math.min(height - 13, p)));
  }
  const positions = Array.from(posSet);
  if (positions.length < 3) return 0;

  const local: Float32Array[] = [];
  for (let i = 0; i < samples; i++) {
    const x = Math.floor(((i + 0.5) * width) / samples);
    const col = new Float32Array(positions.length);
    const sampleAt = (pos: number) => grayAtArgb(argb, width, height, x, pos);
    for (let j = 0; j < positions.length; j++) {
      const py = positions[j];
      const center =
        ((sampleAt(py - 2) + sampleAt(py - 1) + sampleAt(py) + sampleAt(py + 1) + sampleAt(py + 2)) / 5) | 0;
      const above = ((sampleAt(py - 10) + sampleAt(py - 8) + sampleAt(py - 6)) / 3) | 0;
      const below = ((sampleAt(py + 6) + sampleAt(py + 8) + sampleAt(py + 10)) / 3) | 0;
      if (hasWideWhiteCorridor(sampleAt, py, height)) {
        col[j] = 1;
      } else if (center <= 150 && above >= center + 24 && below >= center + 24) {
        col[j] = 1;
      }
    }
    local.push(col);
  }
  return separatorPathEvidence(samples, positions, local, Math.max(4, Math.floor(height * 0.012)));
}

function verticalSeparatorEvidence(
  width: number,
  height: number,
  top: number,
  bottom: number,
  x: number,
  argb: Uint32Array
): number {
  const samples = Math.max(24, Math.floor((bottom - top) / 4));
  const radius = Math.max(14, Math.floor(width * 0.075));
  const step = 2;
  const posSet = new Set<number>();
  for (let p = x - radius; p <= x + radius; p += step) {
    posSet.add(Math.max(12, Math.min(width - 13, p)));
  }
  const positions = Array.from(posSet);
  if (positions.length < 3) return 0;

  const local: Float32Array[] = [];
  for (let i = 0; i < samples; i++) {
    const y = top + Math.floor(((i + 0.5) * (bottom - top)) / samples);
    const cy = Math.max(top, Math.min(bottom - 1, y));
    const col = new Float32Array(positions.length);
    const sampleAt = (pos: number) => grayAtArgb(argb, width, height, pos, cy);
    for (let j = 0; j < positions.length; j++) {
      const px = positions[j];
      const center =
        ((sampleAt(px - 2) + sampleAt(px - 1) + sampleAt(px) + sampleAt(px + 1) + sampleAt(px + 2)) / 5) | 0;
      const left = ((sampleAt(px - 10) + sampleAt(px - 8) + sampleAt(px - 6)) / 3) | 0;
      const right = ((sampleAt(px + 6) + sampleAt(px + 8) + sampleAt(px + 10)) / 3) | 0;
      if (hasWideWhiteCorridor(sampleAt, px, width)) {
        col[j] = 1;
      } else if (center <= 150 && left >= center + 24 && right >= center + 24) {
        col[j] = 1;
      }
    }
    local.push(col);
  }
  return separatorPathEvidence(samples, positions, local, Math.max(4, Math.floor(width * 0.012)));
}

function findGutters(
  width: number,
  height: number,
  argb: Uint32Array,
  horizontal: boolean,
  yOffset = 0,
  fullHeight = height
): Line[] {
  const axis = horizontal ? height : width;
  const cross = horizontal ? width : height;
  const from = Math.floor(axis * 0.07);
  const to = Math.floor(axis * 0.93);
  const scores = new Float32Array(axis);
  const crossFrom = Math.floor(cross * 0.035);
  const crossTo = Math.floor(cross * 0.965);
  const step = Math.max(1, Math.floor(cross / 420));

  for (let p = from; p < to; p++) {
    let bright = 0;
    let calm = 0;
    let total = 0;
    for (let q = crossFrom; q < crossTo; q += step) {
      const x = horizontal ? q : p;
      const y = horizontal ? p + yOffset : q + yOffset;
      const g = grayAtArgb(argb, width, fullHeight, x, y);
      const before = horizontal
        ? grayAtArgb(argb, width, fullHeight, x, y - 1)
        : grayAtArgb(argb, width, fullHeight, x - 1, y);
      const after = horizontal
        ? grayAtArgb(argb, width, fullHeight, x, y + 1)
        : grayAtArgb(argb, width, fullHeight, x + 1, y);
      if (g >= 218) bright++;
      if (Math.abs(before - after) <= 24 && Math.abs(g - before) <= 24 && Math.abs(g - after) <= 24) {
        calm++;
      }
      total++;
    }
    const denom = Math.max(1, total);
    scores[p] = 0.62 * (bright / denom) + 0.38 * (calm / denom);
  }

  const threshold = horizontal ? 0.64 : 0.62;
  const candidates: Line[] = [];
  let p = from;
  while (p < to) {
    if (scores[p] < threshold) {
      p++;
      continue;
    }
    const start = p;
    let sum = 0;
    let peak = 0;
    while (p < to && scores[p] >= threshold) {
      sum += scores[p];
      if (scores[p] > peak) peak = scores[p];
      p++;
    }
    if (p - start >= 2) {
      candidates.push({
        position: ((start + p - 1) / 2) | 0,
        support: (sum / (p - start)) * 0.7 + peak * 0.3,
      });
    }
  }

  const minDistance = horizontal ? Math.max(24, Math.floor(height / 10)) : Math.max(20, Math.floor(width / 12));
  candidates.sort((a, b) => b.support - a.support);
  const selected: Line[] = [];
  for (const line of candidates) {
    if (selected.every((s) => Math.abs(s.position - line.position) >= minDistance)) {
      selected.push(line);
    }
  }
  return selected.sort((a, b) => a.position - b.position);
}

export function hasConfirmedFullWidthGutters(
  width: number,
  height: number,
  argb: Uint32Array,
  regions: PanelRegion[]
): boolean {
  if (regions.length < 2 || regions.length > 4) return false;
  if (regions.some((r) => r.left > 2 || r.right < width - 2)) return false;
  const ordered = [...regions].sort((a, b) => a.top - b.top);
  if (ordered[0].top > 2 || ordered[ordered.length - 1].bottom < height - 2) return false;
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i];
    const b = ordered[i + 1];
    if (a.bottom > b.top || Math.abs(a.bottom - b.top) > 3) return false;
  }
  const quality = assessQuality(width, height, argb, ordered);
  if (quality.accepted) return true;
  if (
    quality.reasons.some(
      (r) => r !== 'weak_crop_boundary_evidence' && r !== 'no_coherent_panel_border'
    )
  ) {
    return false;
  }
  return ordered.slice(1).every((r) => horizontalSeparatorEvidence(width, height, r.top, argb) >= 0.62);
}

export function detectRowLocal(
  width: number,
  height: number,
  argb: Uint32Array,
  rtl: boolean
): PanelRegion[] | null {
  if (width < 240 || height < 360 || argb.length < width * height) return null;

  const rawHorizontal = findGutters(width, height, argb, true, 0, height);
  if (rawHorizontal.length === 0) return null;

  const horizEvidence = new Map<number, number>();
  for (const line of rawHorizontal) {
    horizEvidence.set(line.position, horizontalSeparatorEvidence(width, height, line.position, argb));
  }
  const horizontal = rawHorizontal.filter((line) => (horizEvidence.get(line.position) ?? 0) >= 0.62);
  if (horizontal.length === 0) return null;

  const rowLayouts: Line[][] = [];
  for (let count = 1; count <= 3; count++) {
    for (const sel of combinations(horizontal, count)) {
      const ordered = [...sel].sort((a, b) => a.position - b.position);
      const bounds = [0, ...ordered.map((l) => l.position), height];
      const heights: number[] = [];
      for (let i = 0; i < bounds.length - 1; i++) heights.push(bounds[i + 1] - bounds[i]);

      const strongInterstitial = heights.every((bh, idx) => {
        if (bh >= height * 0.15 || idx === 0 || idx === heights.length - 1) return true;
        const upper = ordered[idx - 1].position;
        const lower = ordered[idx].position;
        return (horizEvidence.get(upper) ?? 0) >= 0.8 && (horizEvidence.get(lower) ?? 0) >= 0.8;
      });

      if (heights.every((bh) => bh >= height * 0.09 && bh <= height * 0.72) && strongInterstitial) {
        rowLayouts.push(
          ordered.map((l) => ({
            position: l.position,
            support: l.support * 0.35 + (horizEvidence.get(l.position) ?? 0) * 0.65,
          }))
        );
      }
    }
  }
  if (rowLayouts.length === 0) return null;

  interface Layout {
    rows: RowOption[];
    support: number;
  }
  const layouts: Layout[] = [];

  for (const rowLines of rowLayouts) {
    const rowBounds = [0, ...rowLines.map((l) => l.position), height];
    let hasNarrowBand = false;
    for (let i = 0; i < rowBounds.length - 1; i++) {
      if (rowBounds[i + 1] - rowBounds[i] < height * 0.15) hasNarrowBand = true;
    }

    const rowOptions: RowOption[][] = [];
    for (let i = 0; i < rowBounds.length - 1; i++) {
      const top = rowBounds[i];
      const bottom = rowBounds[i + 1];
      const rowHeight = bottom - top;
      const rawVert = findGutters(width, rowHeight, argb, false, top, height).filter(
        (l) => l.position > width * 0.12 && l.position < width * 0.88
      );
      const vertical = rawVert
        .map((line) => ({
          line,
          edge: verticalSeparatorEvidence(width, height, top, bottom, line.position, argb),
        }))
        .filter((item) => item.edge >= 0.6)
        .sort((a, b) => b.line.support * 0.65 + b.edge * 0.35 - (a.line.support * 0.65 + a.edge * 0.35))
        .slice(0, 3);

      const options: RowOption[] = [
        { regions: [{ left: 0, top, right: width, bottom }], columns: 1, support: 0 },
      ];
      if (!hasNarrowBand && vertical.length > 0) {
        const maxSep = Math.min(2, vertical.length);
        for (let sc = 1; sc <= maxSep; sc++) {
          for (const sel of combinations(vertical, sc)) {
            const cols = [0, ...sel.map((s) => s.line.position).sort((a, b) => a - b), width];
            let valid = true;
            for (let c = 0; c < cols.length - 1; c++) {
              if (cols[c + 1] - cols[c] < width * 0.2) {
                valid = false;
                break;
              }
            }
            if (!valid) continue;
            const regs: PanelRegion[] = [];
            for (let c = 0; c < cols.length - 1; c++) {
              regs.push({ left: cols[c], top, right: cols[c + 1], bottom });
            }
            options.push({
              regions: regs,
              columns: cols.length - 1,
              support: sel.reduce((s, item) => s + item.line.support * 0.55 + item.edge * 0.45, 0),
            });
          }
        }
      }
      rowOptions.push(options);
    }

    const picked: RowOption[] = [];
    const collect = (idx: number) => {
      if (idx < rowOptions.length) {
        for (const opt of rowOptions[idx]) {
          picked.push(opt);
          collect(idx + 1);
          picked.pop();
        }
        return;
      }
      const regions = picked.flatMap((o) => o.regions);
      if (regions.length < 2 || regions.length > 12) return;
      if (regions.some((r) => (r.right - r.left) / Math.max(1, r.bottom - r.top) > 5.2)) return;
      const rowSup = rowLines.reduce((s, l) => s + l.support, 0) / Math.max(1, rowLines.length);
      const colSup = picked.reduce((s, o) => s + o.support, 0) / Math.max(1, picked.length);
      layouts.push({ rows: [...picked], support: rowSup * 0.6 + colSup * 0.4 });
    };
    collect(0);
  }

  const shortlist = layouts.sort((a, b) => b.support - a.support).slice(0, 48);
  let best: PanelRegion[] | null = null;
  let bestScore = -Infinity;

  for (const layout of shortlist) {
    const regions = layout.rows.flatMap((r) => r.regions);
    const quality = assessQuality(width, height, argb, regions);
    const verticalSplits = layout.rows.reduce((s, r) => s + Math.max(0, r.columns - 1), 0);
    const confirmedGutters =
      verticalSplits === 0 &&
      regions.length >= 2 &&
      regions.every((r) => r.left <= 2 && r.right >= width - 2) &&
      regions.slice(1).every((r) => (horizEvidence.get(r.top) ?? 0) >= 0.62);
    const acceptedByGutters =
      confirmedGutters &&
      quality.reasons.every(
        (r) => r === 'weak_crop_boundary_evidence' || r === 'no_coherent_panel_border'
      );
    if (!quality.accepted && !acceptedByGutters) continue;

    const bonus =
      verticalSplits === 0 && hasConfirmedFullWidthGutters(width, height, argb, regions)
        ? (regions.length - 1) * 0.02
        : 0;
    const combined = quality.score * 0.75 + layout.support * 0.25 - verticalSplits * 0.1 + bonus;
    if (combined > bestScore) {
      bestScore = combined;
      best = [...regions].sort((a, b) => a.top - b.top || (rtl ? b.left - a.left : a.left - b.left));
    }
  }

  return best;
}
