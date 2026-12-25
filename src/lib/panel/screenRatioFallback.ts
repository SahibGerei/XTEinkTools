import type { PanelRegion, Point } from '../types';

const VIRTUAL_MARGIN = 20;

function gray(pixel: number): number {
  return (((pixel >>> 16) & 255) * 299 +
    ((pixel >>> 8) & 255) * 587 +
    (pixel & 255) * 114) / 1000;
}

interface BoundaryPath {
  points: Point[];
  averageCost: number;
  averageDisplacement: number;
  maxDisplacement: number;
  improvedFraction: number;
}

function buildPaddedGray(
  width: number,
  height: number,
  argb: Uint32Array
): { width: number; height: number; pixels: Uint8Array } {
  const paddedWidth = width + VIRTUAL_MARGIN * 2;
  const paddedHeight = height + VIRTUAL_MARGIN * 2;
  const pixels = new Uint8Array(paddedWidth * paddedHeight);
  pixels.fill(255);
  for (let y = 0; y < height; y++) {
    const sourceOffset = y * width;
    const targetOffset = (y + VIRTUAL_MARGIN) * paddedWidth + VIRTUAL_MARGIN;
    for (let x = 0; x < width; x++) {
      pixels[targetOffset + x] = gray(argb[sourceOffset + x]);
    }
  }
  return { width: paddedWidth, height: paddedHeight, pixels };
}

function sampleCost(
  image: { width: number; height: number; pixels: Uint8Array },
  x: number,
  y: number,
  halfBand: number
): number {
  let vertical = 0;
  let horizontal = 0;
  let count = 0;
  for (let dy = -halfBand; dy <= halfBand; dy += 2) {
    const yy = Math.max(1, Math.min(image.height - 2, y + dy));
    const xx = Math.max(1, Math.min(image.width - 2, x));
    const i = yy * image.width + xx;
    vertical += Math.abs(image.pixels[i + image.width] - image.pixels[i - image.width]);
    // The page edge is intentionally separated from the outside by the
    // virtual white frame. Do not mistake that artificial vertical edge for
    // texture in the horizontal separator being traced.
    if (xx > VIRTUAL_MARGIN + 2 && xx < image.width - VIRTUAL_MARGIN - 3) {
      horizontal += Math.abs(image.pixels[i + 1] - image.pixels[i - 1]);
    }
    count++;
  }
  if (count === 0) return 1;
  // A quiet corridor has little texture in either direction. This is
  // deliberately colour-agnostic: white, black and uniform coloured gutters
  // receive the same treatment.
  return Math.min(1, (vertical * 0.62 + horizontal * 0.38) / (count * 255));
}

function findCorridorPath(
  image: { width: number; height: number; pixels: Uint8Array },
  pageWidth: number,
  pageHeight: number,
  target: number,
  previous: number,
  next: number,
  minimumSeparation = Math.floor(pageHeight * 0.10),
  displacementWeight = 0.12
): BoundaryPath | null {
  const radius = Math.max(20, Math.floor(pageHeight * 0.22));
  const halfBand = Math.max(4, Math.min(10, Math.floor(pageHeight * 0.01)));
  const xStep = Math.max(2, Math.floor(pageWidth / 180));
  const xValues: number[] = [];
  for (let x = -VIRTUAL_MARGIN; x <= pageWidth + VIRTUAL_MARGIN; x += xStep) {
    xValues.push(x);
  }
  if (!xValues.includes(0)) xValues.push(0);
  if (!xValues.includes(pageWidth)) xValues.push(pageWidth);
  xValues.sort((a, b) => a - b);

  const minPageY = Math.max(previous + minimumSeparation, target - radius);
  const maxPageY = Math.min(next - minimumSeparation, target + radius);
  if (minPageY > maxPageY) return null;

  const minY = minPageY + VIRTUAL_MARGIN;
  const maxY = maxPageY + VIRTUAL_MARGIN;
  const stateCount = maxY - minY + 1;
  const pathCount = xValues.length;
  const costs: Float64Array[] = [];
  const parents: Int16Array[] = [];
  const maxDrift = Math.max(2, Math.min(12, Math.ceil(xStep * 1.2)));

  for (let xi = 0; xi < pathCount; xi++) {
    const row = new Float64Array(stateCount);
    row.fill(Number.POSITIVE_INFINITY);
    const parent = new Int16Array(stateCount);
    parent.fill(-1);
    const x = xValues[xi] + VIRTUAL_MARGIN;

    for (let yi = 0; yi < stateCount; yi++) {
      const y = minY + yi;
      const local = sampleCost(image, x, y, halfBand);
      const displacement = Math.abs(y - (target + VIRTUAL_MARGIN)) / Math.max(1, radius);
      const bias = displacement * displacementWeight;

      if (xi === 0) {
        row[yi] = local + bias;
        continue;
      }

      const prior = costs[xi - 1];
      let best = Number.POSITIVE_INFINITY;
      let bestParent = -1;
      const from = Math.max(0, yi - maxDrift);
      const to = Math.min(stateCount - 1, yi + maxDrift);
      for (let pi = from; pi <= to; pi++) {
        const delta = yi - pi;
        const transition = Math.abs(delta) * 0.0015 + delta * delta * 0.0002;
        const candidate = prior[pi] + transition;
        if (candidate < best) {
          best = candidate;
          bestParent = pi;
        }
      }
      row[yi] = best + local + bias;
      parent[yi] = bestParent;
    }
    costs.push(row);
    parents.push(parent);
  }

  const last = costs[pathCount - 1];
  let bestIndex = 0;
  let bestValue = Number.POSITIVE_INFINITY;
  for (let i = 0; i < stateCount; i++) {
    if (last[i] < bestValue) {
      bestValue = last[i];
      bestIndex = i;
    }
  }

  const path: Point[] = new Array(pathCount);
  let index = bestIndex;
  for (let xi = pathCount - 1; xi >= 0; xi--) {
    path[xi] = { x: xValues[xi], y: minY + index - VIRTUAL_MARGIN };
    if (xi > 0) {
      const parent = parents[xi][index];
      if (parent < 0) return null;
      index = parent;
    }
  }

  const pagePath = path.filter((point) => point.x >= 0 && point.x <= pageWidth);
  let pageScore = 0;
  let displacementSum = 0;
  let maxDisplacement = 0;
  let improvedColumns = 0;
  for (const point of pagePath) {
    const texture = sampleCost(
      image,
      point.x + VIRTUAL_MARGIN,
      point.y + VIRTUAL_MARGIN,
      halfBand
    );
    const displacement =
      Math.abs(point.y - target) / Math.max(1, radius);
    const absoluteDisplacement = Math.abs(point.y - target);
    displacementSum += absoluteDisplacement;
    maxDisplacement = Math.max(maxDisplacement, absoluteDisplacement);
    const straightTexture = sampleCost(
      image,
      point.x + VIRTUAL_MARGIN,
      target + VIRTUAL_MARGIN,
      halfBand
    );
    if (texture + 0.025 < straightTexture) improvedColumns++;
    pageScore += texture + displacement * displacementWeight;
  }

  return {
    points: pagePath,
    // Compare only pixels belonging to the source page. The white virtual
    // margin guides path entry/exit but must not make a path look artificially
    // better merely because it includes blank samples outside the page.
    averageCost: pagePath.length ? pageScore / pagePath.length : 1,
    averageDisplacement: pagePath.length ? displacementSum / pagePath.length : pageHeight,
    maxDisplacement,
    improvedFraction: pagePath.length ? improvedColumns / pagePath.length : 0,
  };
}

function horizontalCost(
  image: { width: number; height: number; pixels: Uint8Array },
  pageWidth: number,
  pageHeight: number,
  target: number
): number {
  const xStep = Math.max(2, Math.floor(pageWidth / 180));
  const y = target + VIRTUAL_MARGIN;
  let total = 0;
  let count = 0;
  for (let x = 0; x <= pageWidth; x += xStep) {
    total += sampleCost(image, x + VIRTUAL_MARGIN, y, Math.max(4, Math.min(10, Math.floor(pageHeight * 0.01))));
    count++;
  }
  return count ? total / count : 1;
}

function findBestHorizontalShift(
  image: { width: number; height: number; pixels: Uint8Array },
  pageWidth: number,
  pageHeight: number,
  target: number,
  previous: number,
  next: number
): BoundaryPath | null {
  const radius = Math.max(20, Math.floor(pageHeight * 0.22));
  const minY = Math.max(previous + Math.floor(pageHeight * 0.10), target - radius);
  const maxY = Math.min(next - Math.floor(pageHeight * 0.10), target + radius);
  if (minY > maxY) return null;

  const straight = horizontalCost(image, pageWidth, pageHeight, target);
  let bestY = target;
  let bestScore = straight;
  let bestTexture = straight;
  for (let y = minY; y <= maxY; y += 2) {
    const texture = horizontalCost(image, pageWidth, pageHeight, y);
    const displacement = Math.abs(y - target) / Math.max(1, radius);
    const score = texture + displacement * 0.12;
    if (score < bestScore) {
      bestScore = score;
      bestTexture = texture;
      bestY = y;
    }
  }

  if (bestY === target || bestScore + 0.004 >= straight) return null;
  return {
    points: [{ x: 0, y: bestY }, { x: pageWidth, y: bestY }],
    averageCost: bestScore,
    averageDisplacement: Math.abs(bestY - target),
    maxDisplacement: Math.abs(bestY - target),
    improvedFraction: bestTexture + 0.025 < straight ? 1 : 0,
  };
}

function interpolateY(path: Point[], x: number): number {
  if (x <= path[0].x) return path[0].y;
  if (x >= path[path.length - 1].x) return path[path.length - 1].y;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (x <= b.x) {
      const span = Math.max(1, b.x - a.x);
      const t = (x - a.x) / span;
      return a.y + (b.y - a.y) * t;
    }
  }
  return path[path.length - 1].y;
}


function hasConvergingPairEvidence(
  upper: BoundaryPath,
  lower: BoundaryPath,
  pageWidth: number,
  pageHeight: number,
  image: { width: number; height: number; pixels: Uint8Array },
  upperTarget: number,
  lowerTarget: number
): boolean {
  const gapAt = (x: number) => interpolateY(lower.points, x) - interpolateY(upper.points, x);
  const samples = Array.from({ length: 9 }, (_, i) => gapAt(pageWidth * i / 8));
  if (samples.some((gap) => !Number.isFinite(gap) || gap < 2)) return false;

  const edgeGapLimit = Math.max(12, Math.floor(pageHeight * 0.025));
  const farGapMinimum = Math.max(48, Math.floor(pageHeight * 0.16));
  const trendTolerance = Math.max(8, Math.floor(pageHeight * 0.02));
  const leftConverges =
    samples[0] <= edgeGapLimit &&
    samples[8] - samples[0] >= farGapMinimum &&
    samples.every((gap, i) => i === 0 || gap + trendTolerance >= samples[i - 1]);
  const rightConverges =
    samples[8] <= edgeGapLimit &&
    samples[0] - samples[8] >= farGapMinimum &&
    samples.every((gap, i) => i === 0 || gap <= samples[i - 1] + trendTolerance);
  if (!leftConverges && !rightConverges) return false;

  const upperStraight = horizontalCost(image, pageWidth, pageHeight, upperTarget);
  const lowerStraight = horizontalCost(image, pageWidth, pageHeight, lowerTarget);
  const hasPathEvidence = (path: BoundaryPath, straight: number) =>
    path.maxDisplacement >= 16 &&
    path.improvedFraction >= 0.12 &&
    path.averageCost + 0.004 < straight;
  return hasPathEvidence(upper, upperStraight) && hasPathEvidence(lower, lowerStraight);
}

function polygonBounds(points: Point[]): Pick<PanelRegion, 'left' | 'top' | 'right' | 'bottom'> {
  return {
    left: Math.max(0, Math.floor(Math.min(...points.map((p) => p.x)))),
    top: Math.max(0, Math.floor(Math.min(...points.map((p) => p.y)))),
    right: Math.max(1, Math.ceil(Math.max(...points.map((p) => p.x)))),
    bottom: Math.max(1, Math.ceil(Math.max(...points.map((p) => p.y)))),
  };
}

/**
 * Experimental fallback: trace a low-texture corridor as a variable path
 * instead of forcing every separator to be a horizontal line.
 *
 * A virtual 20 px white frame is added only to the analysis buffer. It is not
 * included in the returned panel geometry or in the source image.
 */
export function screenRatioHorizontalFallback(
  pageWidth: number,
  pageHeight: number,
  screenWidth = 800,
  screenHeight = 480,
  argb?: Uint32Array
): PanelRegion[] {
  const screenAspect = screenWidth / screenHeight;
  const estimated = Math.round((pageHeight * screenAspect) / pageWidth);
  const count = Math.max(3, Math.min(4, estimated));

  if (!argb || argb.length < pageWidth * pageHeight) {
    const cuts = Array.from({ length: count + 1 }, (_, i) => Math.floor((pageHeight * i) / count));
    return Array.from({ length: count }, (_, i) => ({
      left: 0,
      top: cuts[i],
      right: pageWidth,
      bottom: cuts[i + 1],
    }));
  }

  const image = buildPaddedGray(pageWidth, pageHeight, argb);
  const boundaries: Point[][] = [];
  boundaries.push([{ x: 0, y: 0 }, { x: pageWidth, y: 0 }]);

  for (let i = 1; i < count; i++) {
    const target = Math.floor((pageHeight * i) / count);
    const previousTarget = Math.floor((pageHeight * (i - 1)) / count);
    const nextTarget = Math.floor((pageHeight * (i + 1)) / count);
    const candidate = findCorridorPath(
      image,
      pageWidth,
      pageHeight,
      target,
      previousTarget,
      nextTarget
    );

    if (!candidate) {
      boundaries.push([{ x: 0, y: target }, { x: pageWidth, y: target }]);
      continue;
    }

    const straight = horizontalCost(image, pageWidth, pageHeight, target);
    const shifted = findBestHorizontalShift(
      image, pageWidth, pageHeight, target, previousTarget, nextTarget
    );

    // A coherent variable path takes precedence over a globally shifted row
    // when it follows a gutter across a meaningful part of the page. Otherwise
    // a straight shift remains the safer way to avoid a localized speech bubble.
    const pathDrift = candidate.points.length > 1
      ? Math.abs(candidate.points[candidate.points.length - 1].y - candidate.points[0].y)
      : 0;
    const followsPageGeometry =
      candidate.maxDisplacement >= 8 &&
      pathDrift >= 16 &&
      candidate.improvedFraction >= 0.12 &&
      candidate.averageCost + 0.004 < straight;

    if (followsPageGeometry) {
      boundaries.push(candidate.points);
      continue;
    }

    if (shifted && shifted.averageCost + 0.004 < straight) {
      boundaries.push(shifted.points);
      continue;
    }

    // A small local detour is allowed only when it is supported by a clear
    // improvement over the straight target; this protects lettering and bubbles.
    const localDetour =
      candidate.maxDisplacement >= 6 && candidate.improvedFraction >= 0.12;
    const usePath =
      candidate.averageDisplacement <= pageHeight * 0.14 &&
      (candidate.averageCost + 0.004 < straight || localDetour);
    boundaries.push(usePath
      ? candidate.points
      : [{ x: 0, y: target }, { x: pageWidth, y: target }]);
  }

  boundaries.push([{ x: 0, y: pageHeight }, { x: pageWidth, y: pageHeight }]);


  // A pair of independently traced paths may form a genuine tapered panel.
  // Search a second, relaxed candidate set, but accept it only when BOTH
  // boundaries jointly prove a smooth, non-crossing convergence. The normal
  // 10% spacing rule remains in force for every other boundary pair.
  for (let i = 1; i < count - 1; i++) {
    const upperTarget = Math.floor((pageHeight * i) / count);
    const lowerTarget = Math.floor((pageHeight * (i + 1)) / count);
    const upperPrevious = Math.floor((pageHeight * (i - 1)) / count);
    const lowerNext = Math.floor((pageHeight * (i + 2)) / count);
    const relaxedUpper = findCorridorPath(
      image, pageWidth, pageHeight, upperTarget, upperPrevious, lowerTarget, 2, 0.035
    );
    const relaxedLower = findCorridorPath(
      image, pageWidth, pageHeight, lowerTarget, upperTarget, lowerNext, 2, 0.035
    );
    if (
      relaxedUpper &&
      relaxedLower &&
      hasConvergingPairEvidence(
        relaxedUpper, relaxedLower, pageWidth, pageHeight, image, upperTarget, lowerTarget
      )
    ) {
      boundaries[i] = relaxedUpper.points;
      boundaries[i + 1] = relaxedLower.points;
    }
  }

  // Normalize paths to common x coordinates and prevent adjacent separators
  // from crossing. A narrow two-pixel neck is allowed, so triangular panels
  // can converge at a page edge without producing inverted polygons.
  const xStep = Math.max(2, Math.floor(pageWidth / 180));
  const xCoordinates: number[] = [];
  for (let x = 0; x <= pageWidth; x += xStep) xCoordinates.push(x);
  if (xCoordinates[xCoordinates.length - 1] !== pageWidth) xCoordinates.push(pageWidth);
  const normalized = boundaries.map((path) =>
    xCoordinates.map((x) => ({ x, y: interpolateY(path, x) }))
  );
  const minimumNeck = 2;
  for (let i = 1; i < normalized.length - 1; i++) {
    for (let j = 0; j < xCoordinates.length; j++) {
      const lower = normalized[i - 1][j].y + minimumNeck;
      const upper = normalized[i + 1][j].y - minimumNeck;
      normalized[i][j].y = Math.max(lower, Math.min(upper, normalized[i][j].y));
    }
  }

  const regions: PanelRegion[] = [];
  for (let i = 0; i < count; i++) {
    const top = normalized[i];
    const bottom = normalized[i + 1];
    const polygon = [
      ...top.map((p) => ({ x: p.x, y: p.y })),
      ...bottom.slice().reverse().map((p) => ({ x: p.x, y: p.y })),
    ];
    const bounds = polygonBounds(polygon);
    regions.push({
      ...bounds,
      polygon,
    });
  }
  return regions;
}
