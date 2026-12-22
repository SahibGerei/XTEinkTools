import type { PanelRegion } from '../types';

function erode(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h - 1; y++) {
    const row = y * w;
    for (let x = 0; x < w - 1; x++) {
      out[row + x] =
        src[row + x] & src[row + x + 1] & src[row + w + x] & src[row + w + x + 1];
    }
  }
  return out;
}

function dilate(src: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let any = 0;
      if (src[row + x]) any = 1;
      else if (x + 1 < w && src[row + x + 1]) any = 1;
      else if (y + 1 < h && src[row + w + x]) any = 1;
      else if (x + 1 < w && y + 1 < h && src[row + w + x + 1]) any = 1;
      out[row + x] = any;
    }
  }
  return out;
}

function bridgeShortGaps(src: Uint8Array, w: number, h: number, maxGap: number): Uint8Array {
  const out = new Uint8Array(src);
  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (const [dx, dy] of dirs) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!src[y * w + x]) continue;
        for (let distance = 2; distance <= maxGap + 1; distance++) {
          const xx = x + dx * distance;
          const yy = y + dy * distance;
          if (xx < 0 || xx >= w || yy < 0 || yy >= h) break;
          if (src[yy * w + xx]) {
            for (let step = 1; step < distance; step++) {
              out[(y + dy * step) * w + x + dx * step] = 1;
            }
            break;
          }
        }
      }
    }
  }
  return out;
}

function countSupportedEdges(r: PanelRegion, barriers: Uint8Array, w: number, h: number): number {
  const support = (horizontal: boolean, fixed: number, from: number, to: number): number => {
    let hit = 0;
    let total = 0;
    const step = Math.max(1, Math.floor((to - from) / 180));
    for (let p = from; p < to; p += step) {
      let found = false;
      for (let offset = -2; offset <= 2; offset++) {
        const x = horizontal ? p : fixed + offset;
        const y = horizontal ? fixed + offset : p;
        if (x >= 0 && x < w && y >= 0 && y < h && barriers[y * w + x]) {
          found = true;
          break;
        }
      }
      if (found) hit++;
      total++;
    }
    return total === 0 ? 0 : hit / total;
  };
  let supported = 0;
  if (r.left > 0 && support(false, r.left, r.top, r.bottom) >= 0.22) supported++;
  if (r.top > 0 && support(true, r.top, r.left, r.right) >= 0.22) supported++;
  if (r.right < w && support(false, r.right - 1, r.top, r.bottom) >= 0.22) supported++;
  if (r.bottom < h && support(true, r.bottom - 1, r.left, r.right) >= 0.22) supported++;
  return supported;
}

function mergeFragments(input: PanelRegion[], width: number, height: number): PanelRegion[] {
  const regions = [...input];
  let changed = true;
  let passes = 0;
  while (changed && passes++ < 4) {
    changed = false;
    outer: for (let i = 0; i < regions.length; i++) {
      for (let j = i + 1; j < regions.length; j++) {
        const a = regions[i];
        const b = regions[j];
        const gapX = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
        const gapY = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
        const overlapX = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
        const overlapY = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        const aw = a.right - a.left;
        const ah = a.bottom - a.top;
        const bw = b.right - b.left;
        const bh = b.bottom - b.top;
        const sameRow = overlapY / Math.max(1, Math.min(ah, bh)) >= 0.48;
        const sameColumn = overlapX / Math.max(1, Math.min(aw, bw)) >= 0.48;
        const near = gapX <= Math.max(5, Math.floor(width / 100)) && gapY <= Math.max(5, Math.floor(height / 100));
        if (near && (sameRow || sameColumn)) {
          regions[i] = {
            left: Math.min(a.left, b.left),
            top: Math.min(a.top, b.top),
            right: Math.max(a.right, b.right),
            bottom: Math.max(a.bottom, b.bottom),
          };
          regions.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  return regions;
}

function validateRows(input: PanelRegion[], pageHeight: number): { regions: PanelRegion[]; rowCount: number } {
  const sorted = [...input].sort((a, b) => ((a.top + a.bottom) >> 1) - ((b.top + b.bottom) >> 1));
  const rows: PanelRegion[][] = [];

  for (const region of sorted) {
    const center = (region.top + region.bottom) / 2;
    const row = rows[rows.length - 1];
    const rowCenter = row
      ? row.reduce((s, r) => s + (r.top + r.bottom) / 2, 0) / row.length
      : null;
    if (
      !row ||
      rowCenter === null ||
      Math.abs(center - rowCenter) >
        Math.max(24, Math.min(region.bottom - region.top, pageHeight / 3) * 0.24)
    ) {
      rows.push([region]);
    } else {
      row.push(region);
    }
  }

  const accepted = rows.filter((row) => {
    if (row.length < 2) return false;
    const heights = row.map((r) => r.bottom - r.top).sort((a, b) => a - b);
    const ratio = heights[0] / Math.max(1, heights[heights.length - 1]);
    let hasOverlap = false;
    for (let i = 0; i < row.length && !hasOverlap; i++) {
      for (let j = i + 1; j < row.length; j++) {
        const a = row[i];
        const b = row[j];
        const common = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
        if (common / Math.max(1, Math.min(a.bottom - a.top, b.bottom - b.top)) >= 0.45) {
          hasOverlap = true;
          break;
        }
      }
    }
    return ratio >= 0.7 && hasOverlap;
  });

  return { regions: accepted.flat(), rowCount: accepted.length };
}

function detectFullWidthSeparators(w: number, h: number, argb: Uint32Array): number[] {
  const x0 = Math.floor(w * 0.035);
  const x1 = Math.floor(w * 0.965);
  const span = Math.max(1, x1 - x0);
  const scores = new Float32Array(h);

  for (let y = Math.floor(h * 0.04); y < Math.floor(h * 0.96); y++) {
    let dark = 0;
    const row = y * w;
    for (let x = x0; x < x1; x++) {
      const c = argb[row + x];
      const gray = ((((c >>> 16) & 255) * 299 + ((c >>> 8) & 255) * 587 + (c & 255) * 114) / 1000) | 0;
      if (gray <= 82) dark++;
    }
    scores[y] = dark / span;
  }

  const candidates: number[] = [];
  for (let row = 1; row < h - 1; row++) {
    const score = scores[row];
    if (score < 0.86 || score < scores[row - 1] || score < scores[row + 1]) continue;
    if (row >= h * 0.12 && row <= h * 0.88) candidates.push(row);
  }

  const result: number[] = [];
  for (const candidate of candidates) {
    if (result.length === 0 || candidate - result[result.length - 1] >= h * 0.14) {
      result.push(candidate);
    } else if (scores[candidate] > scores[result[result.length - 1]]) {
      result[result.length - 1] = candidate;
    }
  }
  return result.filter((y) => y >= h * 0.12 && y <= h * 0.88);
}

function readingOrder(regions: PanelRegion[], rtl: boolean): PanelRegion[] {
  const rows: PanelRegion[][] = [];
  const sorted = [...regions].sort((a, b) => a.top - b.top);
  for (const r of sorted) {
    const row = rows[rows.length - 1];
    const center = (r.top + r.bottom) / 2;
    const rowCenter = row
      ? row.reduce((s, item) => s + (item.top + item.bottom) / 2, 0) / row.length
      : null;
    if (!row || rowCenter === null || Math.abs(center - rowCenter) > Math.max(28, (r.bottom - r.top) * 0.3)) {
      rows.push([r]);
    } else {
      row.push(r);
    }
  }
  return rows.flatMap((row) =>
    [...row].sort((a, b) => (rtl ? b.left - a.left : a.left - b.left))
  );
}

function bitCount4(mask: number): number {
  let c = 0;
  if (mask & 1) c++;
  if (mask & 2) c++;
  if (mask & 4) c++;
  if (mask & 8) c++;
  return c;
}

export function detectTopologyContact(
  width: number,
  height: number,
  argb: Uint32Array,
  rtl: boolean
): PanelRegion[] {
  if (width < 100 || height < 100) return [{ left: 0, top: 0, right: width, bottom: height }];

  const size = width * height;
  const dark = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const c = argb[i];
    const gray = ((((c >>> 16) & 255) * 299 + ((c >>> 8) & 255) * 587 + (c & 255) * 114) / 1000) | 0;
    dark[i] = gray <= 92 ? 1 : 0;
  }

  const opened = dilate(erode(dark, width, height), width, height);
  const closed = erode(dilate(opened, width, height), width, height);
  const barriers = bridgeShortGaps(closed, width, height, 10);
  const light = new Uint8Array(size);
  for (let i = 0; i < size; i++) light[i] = barriers[i] ? 0 : 1;

  const visited = new Uint8Array(size);
  const queue = new Int32Array(size);
  const components: PanelRegion[] = [];
  const pageArea = size;

  for (let seed = 0; seed < size; seed++) {
    if (!light[seed] || visited[seed]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = seed;
    visited[seed] = 1;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let edgeMask = 0;
    let barrierContacts = 0;

    while (head < tail) {
      const p = queue[head++];
      const x = p % width;
      const y = (p / width) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x === 0) edgeMask |= 1;
      if (y === 0) edgeMask |= 2;
      if (x === width - 1) edgeMask |= 4;
      if (y === height - 1) edgeMask |= 8;

      if (x > 0) {
        if (light[p - 1]) {
          if (!visited[p - 1]) { visited[p - 1] = 1; queue[tail++] = p - 1; }
        } else barrierContacts++;
      }
      if (x + 1 < width) {
        if (light[p + 1]) {
          if (!visited[p + 1]) { visited[p + 1] = 1; queue[tail++] = p + 1; }
        } else barrierContacts++;
      }
      if (y > 0) {
        if (light[p - width]) {
          if (!visited[p - width]) { visited[p - width] = 1; queue[tail++] = p - width; }
        } else barrierContacts++;
      }
      if (y + 1 < height) {
        if (light[p + width]) {
          if (!visited[p + width]) { visited[p + width] = 1; queue[tail++] = p + width; }
        } else barrierContacts++;
      }
    }

    const region: PanelRegion = { left: minX, top: minY, right: maxX + 1, bottom: maxY + 1 };
    const rw = region.right - region.left;
    const rh = region.bottom - region.top;
    const bboxArea = rw * rh;
    const supportedEdges = countSupportedEdges(region, barriers, width, height);
    const barrierCoverage = barrierContacts / Math.max(1, 2 * (rw + rh));
    const pageEdges = bitCount4(edgeMask);
    const credibleBoundary =
      pageEdges >= 2
        ? barrierCoverage >= 0.12
        : pageEdges === 1
          ? barrierCoverage >= 0.24 && supportedEdges >= 1
          : barrierCoverage >= 0.38 && supportedEdges >= 2;

    if (
      tail >= Math.max(180, Math.floor(pageArea * 0.006)) &&
      rw >= width * 0.1 &&
      rh >= height * 0.07 &&
      bboxArea < pageArea * 0.94 &&
      credibleBoundary
    ) {
      components.push(region);
    }
  }

  if (components.length === 0) return [{ left: 0, top: 0, right: width, bottom: height }];

  const merged = mergeFragments(components, width, height);
  const candidates = merged.filter((r) => {
    const rw = r.right - r.left;
    const rh = r.bottom - r.top;
    const area = rw * rh;
    return rw >= width * 0.1 && rh >= height * 0.07 && area >= pageArea * 0.006 && area < pageArea * 0.9;
  });

  const nonNested = candidates.filter((a) => {
    const areaA = (a.right - a.left) * (a.bottom - a.top);
    return !candidates.some((b) => {
      if (a === b) return false;
      const areaB = (b.right - b.left) * (b.bottom - b.top);
      return (
        a.left >= b.left &&
        a.top >= b.top &&
        a.right <= b.right &&
        a.bottom <= b.bottom &&
        areaB >= areaA * 1.35
      );
    });
  });

  const seen = new Set<string>();
  const distinct: PanelRegion[] = [];
  for (const r of nonNested) {
    const k = `${r.left >> 3},${r.top >> 3},${r.right >> 3},${r.bottom >> 3}`;
    if (!seen.has(k)) {
      seen.add(k);
      distinct.push(r);
    }
  }

  if (distinct.length <= 1 || distinct.length > 24) {
    return [{ left: 0, top: 0, right: width, bottom: height }];
  }

  const layout = validateRows(
    distinct.filter((r) => (r.right - r.left) * (r.bottom - r.top) < pageArea * 0.72),
    height
  );
  const accepted = [...layout.regions];

  const separators = detectFullWidthSeparators(width, height, argb);
  if (separators.length > 0) {
    const boundaries = [0, ...separators, height];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const top = boundaries[i];
      const bottom = boundaries[i + 1];
      if (bottom - top < height * 0.14) continue;
      const hasCandidate = accepted.some((c) => {
        const cy = (c.top + c.bottom) >> 1;
        return cy >= top && cy < bottom;
      });
      if (!hasCandidate) {
        accepted.push({ left: 0, top, right: width, bottom });
      }
    }
  }

  const hasStackedRows = separators.length > 0 && accepted.length >= 2;
  if (!hasStackedRows && (layout.regions.length < 4 || layout.rowCount < 2)) {
    return [{ left: 0, top: 0, right: width, bottom: height }];
  }
  if (accepted.length < 2 || accepted.length > 24) {
    return [{ left: 0, top: 0, right: width, bottom: height }];
  }
  return readingOrder(accepted, rtl);
}
