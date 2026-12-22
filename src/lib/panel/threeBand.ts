import type { PanelRegion } from '../types';
import { detectTopologyContact } from './topologyContact';

function findHorizontalGutters(w: number, h: number, argb: Uint32Array): number[] {
  const x0 = Math.floor(w * 0.035);
  const x1 = Math.floor(w * 0.965);
  const scores = new Float32Array(h);
  const step = Math.max(1, Math.floor(w / 420));

  const grayOf = (v: number): number =>
    ((((v >>> 16) & 255) * 299 + ((v >>> 8) & 255) * 587 + (v & 255) * 114) / 1000) | 0;

  for (let y = Math.floor(h * 0.1); y < Math.floor(h * 0.9); y++) {
    let light = 0;
    let lowEdge = 0;
    let sampled = 0;
    for (let x = x0; x < x1; x += step) {
      const g = grayOf(argb[y * w + x]);
      const above = grayOf(argb[(y - 1) * w + x]);
      const below = grayOf(argb[(y + 1) * w + x]);
      if (g >= 205) light++;
      if (Math.abs(above - below) <= 28) lowEdge++;
      sampled++;
    }
    scores[y] = (0.58 * light + 0.42 * lowEdge) / Math.max(1, sampled);
  }

  const peaks: { y: number; s: number }[] = [];
  const start = Math.floor(h * 0.12);
  const end = Math.floor(h * 0.88);
  for (let y = start + 2; y < end - 2; y++) {
    const s = scores[y];
    if (s < 0.68 || s < scores[y - 1] || s < scores[y + 1]) continue;
    peaks.push({ y, s });
  }
  peaks.sort((a, b) => b.s - a.s);

  const selected: { y: number; s: number }[] = [];
  for (const peak of peaks) {
    if (selected.every((sel) => Math.abs(sel.y - peak.y) >= h * 0.09)) {
      selected.push(peak);
    }
    if (selected.length === 2) break;
  }
  if (selected.length !== 2) return [];
  const rows = selected.map((s) => s.y).sort((a, b) => a - b);
  if (rows[1] - rows[0] < h * 0.09) return [];
  if (rows[0] < h * 0.18 || rows[1] > h * 0.82) return [];
  return rows;
}

export function detectFullWidthReadingBands(
  width: number,
  height: number,
  argb: Uint32Array
): PanelRegion[] | null {
  if (width < 200 || height < 300 || argb.length < width * height) return null;
  const separators = findHorizontalGutters(width, height, argb);
  if (separators.length !== 2) return null;
  const bounds = [0, ...separators, height];
  for (let i = 0; i < 3; i++) {
    const bh = bounds[i + 1] - bounds[i];
    if (bh < height * 0.09 || bh > height * 0.62) return null;
  }
  return [
    { left: 0, top: bounds[0], right: width, bottom: bounds[1] },
    { left: 0, top: bounds[1], right: width, bottom: bounds[2] },
    { left: 0, top: bounds[2], right: width, bottom: bounds[3] },
  ];
}

export function detectThreeBand(
  width: number,
  height: number,
  argb: Uint32Array,
  rtl: boolean
): PanelRegion[] | null {
  if (width < 200 || height < 300 || argb.length < width * height) return null;
  const separators = findHorizontalGutters(width, height, argb);
  if (separators.length !== 2) return null;

  const bounds = [0, ...separators, height];
  const output: PanelRegion[] = [];
  for (let i = 0; i < 3; i++) {
    const top = bounds[i];
    const bottom = bounds[i + 1];
    const bandHeight = bottom - top;
    if (bandHeight < height * 0.18 || bandHeight > height * 0.56) return null;
    const crop = argb.slice(top * width, bottom * width);
    const detected = detectTopologyContact(width, bandHeight, crop, rtl);
    const mapped = detected.map((r) => ({
      left: r.left,
      top: r.top + top,
      right: r.right,
      bottom: r.bottom + top,
    }));
    const allPanoramic =
      mapped.length > 1 &&
      mapped.every(
        (it) =>
          it.right - it.left >= width * 0.88 &&
          (it.right - it.left) / Math.max(1, it.bottom - it.top) >= 2.35
      );
    if (allPanoramic) output.push({ left: 0, top, right: width, bottom });
    else output.push(...mapped);
  }

  if (output.length < 3 || output.length > 18) return null;
  if (output.some((r) => r.right - r.left < width * 0.1 || r.bottom - r.top < height * 0.07)) {
    return null;
  }
  const panoramicCount = output.filter(
    (r) =>
      r.right - r.left >= width * 0.88 &&
      (r.right - r.left) / Math.max(1, r.bottom - r.top) >= 2.2
  ).length;
  if (panoramicCount >= 2) return null;
  return output;
}
