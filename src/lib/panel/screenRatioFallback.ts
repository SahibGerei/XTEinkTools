import type { PanelRegion } from '../types';

function gray(pixel: number): number {
  return (((pixel >>> 16) & 255) * 299 +
    ((pixel >>> 8) & 255) * 587 +
    (pixel & 255) * 114) / 1000;
}

/**
 * Finds a low-detail horizontal corridor near the proportional cut.
 * It deliberately does not prefer white over black: both, and uniform colours,
 * are treated equally. The score is based on local image gradients instead.
 */
function findSaferCut(
  width: number,
  height: number,
  argb: Uint32Array | undefined,
  target: number,
  previous: number,
  next: number
): number {
  if (!argb || argb.length < width * height) return target;

  const searchRadius = Math.max(12, Math.floor(height * 0.075));
  // Evaluate a wider vertical corridor: a cut can cross a tall bubble even
  // when the exact scanline has few edges. The wider band makes nearby
  // balloon contours and lettering influence the candidate score.
  const halfBand = Math.max(8, Math.min(24, Math.floor(height * 0.025)));
  const xStep = Math.max(1, Math.floor(width / 180));
  const yStep = Math.max(1, Math.floor(halfBand / 2));
  const minY = Math.max(previous + Math.floor(height * 0.12), target - searchRadius, halfBand + 1);
  const maxY = Math.min(next - Math.floor(height * 0.12), target + searchRadius, height - halfBand - 1);
  if (minY > maxY) return target;

  let bestY = target;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let y = minY; y <= maxY; y++) {
    const columnEdges: number[] = [];
    let gradient = 0;
    let samples = 0;
    for (let x = 1; x < width - 1; x += xStep) {
      let strongestLocalEdge = 0;
      for (let dy = -halfBand; dy <= halfBand; dy += yStep) {
        const yy = y + dy;
        const i = yy * width + x;
        const gx = Math.abs(gray(argb[i + 1]) - gray(argb[i - 1]));
        const gy = Math.abs(gray(argb[i + width]) - gray(argb[i - width]));
        // A bubble or lettering may occupy only a small part of the page.
        // Keep the strongest edge per horizontal position so broad quiet
        // areas cannot dilute a local text/bubble crossing.
        strongestLocalEdge = Math.max(strongestLocalEdge, Math.min(255, gx + gy));
        samples++;
      }
      columnEdges.push(strongestLocalEdge / 255);
      gradient += strongestLocalEdge;
    }
    const meanTexture = samples ? gradient / (columnEdges.length * 255) : 1;
    const sortedEdges = [...columnEdges].sort((a, b) => a - b);
    const upperQuartileStart = Math.floor(sortedEdges.length * 0.75);
    const upperQuartile = sortedEdges.slice(upperQuartileStart);
    const upperQuartileTexture = upperQuartile.length
      ? upperQuartile.reduce((sum, value) => sum + value, 0) / upperQuartile.length
      : meanTexture;

    // Score the busiest short horizontal span as well as the page-wide mean.
    // This catches a bubble/text crossing confined to a narrow part of the page,
    // which a page-wide average or upper quartile can still dilute.
    const localWindowSize = Math.max(3, Math.ceil(columnEdges.length * 0.03));
    let localTexture = 0;
    let windowSum = columnEdges
      .slice(0, localWindowSize)
      .reduce((sum, value) => sum + value, 0);
    localTexture = windowSum / localWindowSize;
    for (let start = 1; start <= columnEdges.length - localWindowSize; start++) {
      windowSum += columnEdges[start + localWindowSize - 1] - columnEdges[start - 1];
      localTexture = Math.max(localTexture, windowSum / localWindowSize);
    }

    const texture = meanTexture * 0.1 +
      upperQuartileTexture * 0.2 +
      localTexture * 0.7;
    const displacement = Math.abs(y - target) / Math.max(1, searchRadius);
    // A local text/bubble crossing must outweigh the small preference for
    // staying near the proportional target. Keep the displacement term weak
    // enough that a genuinely quieter neighbouring corridor can win.
    const score = texture + displacement * 0.008;
    if (score < bestScore) {
      bestScore = score;
      bestY = y;
    }
  }
  return bestY;
}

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

  const cuts = [0];
  for (let i = 1; i < count; i++) {
    const target = Math.floor((pageHeight * i) / count);
    cuts.push(findSaferCut(
      pageWidth,
      pageHeight,
      argb,
      target,
      cuts[cuts.length - 1],
      Math.floor((pageHeight * (i + 1)) / count)
    ));
  }
  cuts.push(pageHeight);

  const regions: PanelRegion[] = [];
  for (let i = 0; i < count; i++) {
    regions.push({
      left: 0,
      top: cuts[i],
      right: pageWidth,
      bottom: cuts[i + 1],
    });
  }
  return regions;
}
