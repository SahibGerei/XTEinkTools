import type { PanelRegion } from '../types';
import { detectTopologyContact } from './topologyContact';

export function detectLocalZone(
  width: number,
  height: number,
  argb: Uint32Array,
  rtl: boolean
): PanelRegion[] | null {
  if (width < 240 || height < 300 || argb.length < width * height) return null;

  const zones: [number, number][] = [
    [0, 0.6],
    [0.4, 1],
  ];
  const found: PanelRegion[] = [];

  for (const [lf, rf] of zones) {
    const left = Math.floor(width * lf);
    const right = Math.floor(width * rf);
    const cropWidth = right - left;
    if (cropWidth < width * 0.45) continue;

    const crop = new Uint32Array(cropWidth * height);
    for (let y = 0; y < height; y++) {
      crop.set(argb.subarray(y * width + left, y * width + right), y * cropWidth);
    }

    const candidates = detectTopologyContact(cropWidth, height, crop, rtl);
    if (candidates.length < 2) continue;

    for (const r of candidates) {
      const touchesArtificial =
        (left > 0 && r.left <= 3) || (right < width && r.right >= cropWidth - 3);
      if (touchesArtificial) continue;
      if (r.right - r.left < width * 0.12 || r.bottom - r.top < height * 0.07) continue;
      found.push({ left: left + r.left, top: r.top, right: left + r.right, bottom: r.bottom });
    }
  }

  if (found.length < 2) return null;

  const sorted = [...found].sort(
    (a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top)
  );
  const unique: PanelRegion[] = [];
  for (const c of sorted) {
    const dup = unique.some((e) => {
      const iw = Math.max(0, Math.min(e.right, c.right) - Math.max(e.left, c.left));
      const ih = Math.max(0, Math.min(e.bottom, c.bottom) - Math.max(e.top, c.top));
      const inter = iw * ih;
      const areaE = Math.max(1, e.right - e.left) * Math.max(1, e.bottom - e.top);
      const areaC = Math.max(1, c.right - c.left) * Math.max(1, c.bottom - c.top);
      return inter / Math.min(areaE, areaC) >= 0.72;
    });
    if (!dup) unique.push(c);
  }

  if (unique.length < 2 || unique.length > 18) return null;
  const centers = unique.map((r) => (r.top + r.bottom) / 2).sort((a, b) => a - b);
  if (centers[centers.length - 1] - centers[0] < height * 0.24) return null;

  return unique.sort((a, b) => a.top - b.top || (rtl ? b.left - a.left : a.left - b.left));
}
