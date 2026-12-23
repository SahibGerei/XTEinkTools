import type { PanelRegion, Point } from '../types';

export interface CoverageAssessment {
  coverage: number;
  largestHole: number;
  accepted: boolean;
}

function containsPoint(polygon: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = (a.y > y) !== (b.y > y);
    if (crosses) {
      const crossingX = ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
      if (x < crossingX) inside = !inside;
    }
  }
  return inside;
}

export function assessCoverage(
  width: number,
  height: number,
  regions: PanelRegion[]
): CoverageAssessment {
  if (regions.length === 0) return { coverage: 0, largestHole: 1, accepted: false };

  const columns = 48;
  const rows = 48;
  const covered = new Uint8Array(columns * rows);

  for (const region of regions) {
    const cl = Math.max(0, Math.min(width, region.left));
    const cr = Math.max(0, Math.min(width, region.right));
    const ct = Math.max(0, Math.min(height, region.top));
    const cb = Math.max(0, Math.min(height, region.bottom));

    const left = Math.max(0, Math.min(columns, Math.floor((cl * columns) / width)));
    const right = Math.max(0, Math.min(columns, Math.floor((cr * columns + width - 1) / width)));
    const top = Math.max(0, Math.min(rows, Math.floor((ct * rows) / height)));
    const bottom = Math.max(0, Math.min(rows, Math.floor((cb * rows + height - 1) / height)));

    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const sampleX = ((x + 0.5) * width) / columns;
        const sampleY = ((y + 0.5) * height) / rows;
        const inside = region.polygon && region.polygon.length >= 3
          ? containsPoint(region.polygon, sampleX, sampleY)
          : sampleX >= cl && sampleX < cr && sampleY >= ct && sampleY < cb;
        if (inside) covered[y * columns + x] = 1;
      }
    }
  }

  const x0 = Math.floor(columns / 20);
  const x1 = columns - x0;
  const y0 = Math.floor(rows / 20);
  const y1 = rows - y0;
  const total = (x1 - x0) * (y1 - y0);

  let coveredCount = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (covered[y * columns + x]) coveredCount++;
    }
  }
  const coverage = coveredCount / total;

  const visited = new Uint8Array(columns * rows);
  const queue = new Int32Array(total);
  let largest = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const seed = y * columns + x;
      if (covered[seed] || visited[seed]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = seed;
      visited[seed] = 1;
      while (head < tail) {
        const p = queue[head++];
        const px = p % columns;
        const py = (p / columns) | 0;
        if (px > x0 && !covered[p - 1] && !visited[p - 1]) {
          visited[p - 1] = 1;
          queue[tail++] = p - 1;
        }
        if (px + 1 < x1 && !covered[p + 1] && !visited[p + 1]) {
          visited[p + 1] = 1;
          queue[tail++] = p + 1;
        }
        if (py > y0 && !covered[p - columns] && !visited[p - columns]) {
          visited[p - columns] = 1;
          queue[tail++] = p - columns;
        }
        if (py + 1 < y1 && !covered[p + columns] && !visited[p + columns]) {
          visited[p + columns] = 1;
          queue[p + columns] = 1;
          queue[tail++] = p + columns;
        }
      }
      if (tail > largest) largest = tail;
    }
  }

  const largestHole = largest / total;
  return {
    coverage,
    largestHole,
    accepted: coverage >= 0.42 && largestHole <= 0.28,
  };
}
