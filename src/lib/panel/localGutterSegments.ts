export type GutterAxis = 'horizontal' | 'vertical';

export interface LocalGutterSegment {
  axis: GutterAxis;
  coordinate: number;
  start: number;
  end: number;
  support: number;
  score: number;
}

function gray(pixel: number): number {
  return ((((pixel >>> 16) & 255) * 299 +
    ((pixel >>> 8) & 255) * 587 + (pixel & 255) * 114) / 1000);
}

/**
 * Finds finite gutter runs instead of assuming that a separator spans an
 * entire panel. Coordinates are kept in page space so T-junctions can later
 * be assembled without extending a cut through a neighbouring panel.
 */
export function detectLocalGutterSegments(
  width: number,
  height: number,
  pixels: Uint32Array,
  minLengthRatio = 0.12
): LocalGutterSegment[] {
  if (width < 80 || height < 80 || pixels.length < width * height) return [];
  const output: LocalGutterSegment[] = [];

  const scanAxis = (axis: GutterAxis) => {
    const span = axis === 'horizontal' ? width : height;
    const depth = axis === 'horizontal' ? height : width;
    const crossStep = Math.max(2, Math.floor(span / 240));
    const crossStart = Math.floor(span * 0.025);
    const crossEnd = Math.ceil(span * 0.975);
    const depthMargin = Math.max(12, Math.floor(depth * 0.12));
    const minRun = Math.max(24, Math.floor(span * minLengthRatio));
    const maxGap = Math.max(2, Math.floor(span / 240));
    const offsets = [-2, -1, 1, 2];
    // Gutters are not always thin. Probe several distances from the centre so
    // a wide white/black gap is not mistaken for uniform page background.
    const contrastDistances = [8, 16, 24, 32, 48];

    for (let d = depthMargin; d < depth - depthMargin; d += 2) {
      const coordinate = d;
      const supported: number[] = [];
      let totalScore = 0;
      let sampled = 0;
      for (let c = crossStart; c < crossEnd; c += crossStep) {
        const x = axis === 'horizontal' ? c : coordinate;
        const y = axis === 'horizontal' ? coordinate : c;
        let edgeCost = 0;
        for (const offset of offsets) {
          const a = axis === 'horizontal'
            ? gray(pixels[(y + offset) * width + x])
            : gray(pixels[y * width + x + offset]);
          const b = axis === 'horizontal'
            ? gray(pixels[(y - offset) * width + x])
            : gray(pixels[y * width + x - offset]);
          edgeCost += Math.abs(a - b);
        }
        edgeCost /= offsets.length;
        const center = gray(pixels[y * width + x]);
        let contrast = 0;
        for (const distance of contrastDistances) {
          const before = axis === 'horizontal'
            ? gray(pixels[(y - distance) * width + x])
            : gray(pixels[y * width + x - distance]);
          const after = axis === 'horizontal'
            ? gray(pixels[(y + distance) * width + x])
            : gray(pixels[y * width + x + distance]);
          contrast = Math.max(contrast,
            Math.min(Math.abs(center - before), Math.abs(center - after)));
        }
        totalScore += edgeCost;
        sampled++;
        if (edgeCost <= 30 && contrast >= 14) supported.push(c);
      }
      if (!sampled || supported.length < 2) continue;

      const runs: Array<{ start: number; end: number; count: number }> = [];
      let runStart = supported[0];
      let previous = supported[0];
      let count = 1;
      for (let i = 1; i < supported.length; i++) {
        const current = supported[i];
        if (current - previous <= crossStep + maxGap) {
          previous = current;
          count++;
        } else {
          runs.push({ start: runStart, end: previous + crossStep, count });
          runStart = current;
          previous = current;
          count = 1;
        }
      }
      runs.push({ start: runStart, end: previous + crossStep, count });

      for (const run of runs) {
        const length = run.end - run.start;
        if (length < minRun) continue;
        const support = run.count / Math.max(1, Math.ceil(length / crossStep));
        if (support < 0.62) continue;
        output.push({
          axis,
          coordinate,
          start: Math.max(0, run.start),
          end: Math.min(span, run.end),
          support,
          score: totalScore / sampled,
        });
      }
    }
  };

  scanAxis('horizontal');
  scanAxis('vertical');

  // Nearby parallel detections usually describe the same physical gutter.
  // Keep the strongest one for each overlapping local run.
  const sorted = output.sort((a, b) =>
    b.support * (b.end - b.start) - a.support * (a.end - a.start) ||
    a.score - b.score
  );
  const selected: LocalGutterSegment[] = [];
  for (const candidate of sorted) {
    const duplicate = selected.some((item) => {
      if (item.axis !== candidate.axis) return false;
      const coordinateClose = Math.abs(item.coordinate - candidate.coordinate) <= 32;
      const overlap = Math.max(0, Math.min(item.end, candidate.end) - Math.max(item.start, candidate.start));
      const shorter = Math.min(item.end - item.start, candidate.end - candidate.start);
      return coordinateClose && shorter > 0 && overlap / shorter >= 0.65;
    });
    if (!duplicate) selected.push(candidate);
  }
  return selected.sort((a, b) =>
    a.axis.localeCompare(b.axis) || a.coordinate - b.coordinate || a.start - b.start
  );
}
