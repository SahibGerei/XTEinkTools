export interface BubbleMaskRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface BubbleMaskSeed {
  x: number;
  y: number;
}

export interface BubbleMaskResult {
  /** One byte per source pixel; 255 means copy this source pixel. */
  alpha: Uint8Array;
  bounds: BubbleMaskRect;
  componentPixels: number;
}

/**
 * Conservative prototype: isolate the bright interior connected to the text seed,
 * then expand it slightly to retain lettering and the nearby balloon contour.
 *
 * Returns null when the seed is not inside a bright component or the component
 * is implausibly small/large. A null result means "do not restore".
 */
export function buildConservativeBubbleMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  rect: BubbleMaskRect,
  seed: BubbleMaskSeed,
  options: { brightThreshold?: number; dilationRadius?: number } = {}
): BubbleMaskResult | null {
  if (width <= 0 || height <= 0 || rgba.length !== width * height * 4) return null;
  const left = Math.max(0, Math.floor(rect.left));
  const top = Math.max(0, Math.floor(rect.top));
  const right = Math.min(width, Math.ceil(rect.right));
  const bottom = Math.min(height, Math.ceil(rect.bottom));
  const rw = right - left;
  const rh = bottom - top;
  if (rw < 8 || rh < 8) return null;

  const sx = Math.floor(seed.x) - left;
  const sy = Math.floor(seed.y) - top;
  if (sx < 0 || sy < 0 || sx >= rw || sy >= rh) return null;

  const threshold = options.brightThreshold ?? 220;
  const radius = Math.max(0, Math.min(5, Math.floor(options.dilationRadius ?? 2)));
  const area = rw * rh;
  const seedIndex = sy * rw + sx;
  const pixelIsBright = (i: number) => {
    const p = i * 4;
    return (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000 >= threshold;
  };
  if (!pixelIsBright(((top + sy) * width + left + sx))) return null;

  const visited = new Uint8Array(area);
  const queue = new Int32Array(area);
  let head = 0;
  let tail = 0;
  let touchesSearchBoundary = false;
  queue[tail++] = seedIndex;
  visited[seedIndex] = 1;
  while (head < tail) {
    const index = queue[head++];
    const x = index % rw;
    const y = Math.floor(index / rw);
    if (x === 0 || y === 0 || x === rw - 1 || y === rh - 1) touchesSearchBoundary = true;

    // Inline the four neighbours to avoid allocating an array for every visited pixel.
    const up = index - rw;
    if (y > 0 && !visited[up] && pixelIsBright((top + y - 1) * width + left + x)) {
      visited[up] = 1;
      queue[tail++] = up;
    }
    const down = index + rw;
    if (y + 1 < rh && !visited[down] && pixelIsBright((top + y + 1) * width + left + x)) {
      visited[down] = 1;
      queue[tail++] = down;
    }
    const previous = index - 1;
    if (x > 0 && !visited[previous] && pixelIsBright((top + y) * width + left + x - 1)) {
      visited[previous] = 1;
      queue[tail++] = previous;
    }
    const next = index + 1;
    if (x + 1 < rw && !visited[next] && pixelIsBright((top + y) * width + left + x + 1)) {
      visited[next] = 1;
      queue[tail++] = next;
    }
  }

  // A component reaching the search-box edge may have escaped through an open
  // balloon contour or been clipped by the detector box. Fail closed rather than
  // restoring an unknown amount of neighbouring artwork.
  if (touchesSearchBoundary || tail < Math.max(12, area * 0.015) || tail > area * 0.78) return null;

  const expanded = new Uint8Array(area);
  for (let i = 0; i < area; i++) {
    if (!visited[i]) continue;
    const x = i % rw;
    const y = Math.floor(i / rw);
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < rw && ny < rh) expanded[ny * rw + nx] = 255;
      }
    }
  }

  const alpha = new Uint8Array(width * height);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      if (!expanded[y * rw + x]) continue;
      const gx = left + x;
      const gy = top + y;
      alpha[gy * width + gx] = 255;
      minX = Math.min(minX, gx);
      minY = Math.min(minY, gy);
      maxX = Math.max(maxX, gx);
      maxY = Math.max(maxY, gy);
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return {
    alpha,
    bounds: { left: minX, top: minY, right: maxX + 1, bottom: maxY + 1 },
    componentPixels: tail,
  };
}


/**
 * Composite pixels from the original page onto a panel fragment through a
 * page-sized mask. The destination is cloned; neither input buffer is mutated.
 * Fully masked pixels are copied exactly, while partial mask values blend.
 */
export function compositeMaskedSource(
  destinationRgba: Uint8ClampedArray,
  sourceRgba: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number
): Uint8ClampedArray | null {
  const byteLength = width * height * 4;
  if (
    !Number.isInteger(width) || !Number.isInteger(height) ||
    width <= 0 || height <= 0 ||
    destinationRgba.length !== byteLength ||
    sourceRgba.length !== byteLength ||
    mask.length !== width * height
  ) return null;

  const output = new Uint8ClampedArray(destinationRgba);
  for (let i = 0; i < mask.length; i++) {
    const coverage = mask[i] / 255;
    if (coverage <= 0) continue;
    const p = i * 4;
    if (coverage >= 1) {
      output[p] = sourceRgba[p];
      output[p + 1] = sourceRgba[p + 1];
      output[p + 2] = sourceRgba[p + 2];
      output[p + 3] = sourceRgba[p + 3];
      continue;
    }

    const sourceAlpha = (sourceRgba[p + 3] / 255) * coverage;
    const destAlpha = output[p + 3] / 255;
    const outAlpha = sourceAlpha + destAlpha * (1 - sourceAlpha);
    if (outAlpha <= 0) {
      output.fill(0, p, p + 4);
      continue;
    }
    for (let channel = 0; channel < 3; channel++) {
      const premultiplied =
        sourceRgba[p + channel] * sourceAlpha +
        output[p + channel] * destAlpha * (1 - sourceAlpha);
      output[p + channel] = premultiplied / outAlpha;
    }
    output[p + 3] = outAlpha * 255;
  }
  return output;
}
