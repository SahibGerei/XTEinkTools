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
  const halfBand = Math.max(2, Math.min(8, Math.floor(height * 0.006)));
  const xStep = Math.max(1, Math.floor(width / 180));
  const yStep = Math.max(1, Math.floor(halfBand / 2));
  const minY = Math.max(previous + Math.floor(height * 0.12), target - searchRadius, halfBand + 1);
  const maxY = Math.min(next - Math.floor(height * 0.12), target + searchRadius, height - halfBand - 1);
  if (minY > maxY) return target;

  let bestY = target;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let y = minY; y <= maxY; y++) {
    let gradient = 0;
    let samples = 0;
    for (let x = 1; x < width - 1; x += xStep) {
      for (let dy = -halfBand; dy <= halfBand; dy += yStep) {
        const yy = y + dy;
        const i = yy * width + x;
        const center = gray(argb[i]);
        const gx = Math.abs(gray(argb[i + 1]) - gray(argb[i - 1]));
        const gy = Math.abs(gray(argb[i + width]) - gray(argb[i - width]));
        // Strongly penalize lettering/balloon edges, but allow a uniform black
        // or coloured gutter just as readily as a white one.
        gradient += Math.min(255, gx + gy);
        if (center < 18 || center > 237) {
          // No bonus or penalty for dark/light pixels: only their texture matters.
        }
        samples++;
      }
    }
    const texture = samples ? gradient / (samples * 255) : 1;
    const displacement = Math.abs(y - target) / Math.max(1, searchRadius);
    const score = texture + displacement * 0.035;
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
