import { describe, expect, test } from 'bun:test';
import { detectPanelBoundaryGeometry } from '../src/lib/panel/boundaryGeometry';

function image(width: number, height: number, color = 0xffeeeeee): Uint32Array {
  return new Uint32Array(width * height).fill(color);
}

function drawStroke(
  pixels: Uint32Array,
  width: number,
  height: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: number,
  thickness = 3,
  skipFrom = -1,
  skipTo = -1
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length2 = dx * dx + dy * dy;
  const steps = Math.ceil(Math.sqrt(length2) * 1.5);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const along = t * Math.sqrt(length2);
    if (along >= skipFrom && along <= skipTo) continue;
    const x = x1 + dx * t;
    const y = y1 + dy * t;
    for (let oy = -thickness; oy <= thickness; oy++) {
      for (let ox = -thickness; ox <= thickness; ox++) {
        if (ox * ox + oy * oy > thickness * thickness) continue;
        const px = Math.round(x + ox);
        const py = Math.round(y + oy);
        if (px >= 0 && px < width && py >= 0 && py < height) {
          pixels[py * width + px] = color;
        }
      }
    }
  }
}

function closestOrientation(
  candidates: ReturnType<typeof detectPanelBoundaryGeometry>,
  expected: number
): number {
  return candidates.reduce(
    (best, item) => Math.min(best, Math.abs(item.orientationDeg - expected), 180 - Math.abs(item.orientationDeg - expected)),
    180
  );
}

describe('panel boundary geometry experiment', () => {
  test('finds a dark horizontal separator', () => {
    const w = 640, h = 900;
    const pixels = image(w, h);
    drawStroke(pixels, w, h, 30, 430, 610, 430, 0xff202020, 3);
    const found = detectPanelBoundaryGeometry(w, h, pixels);
    expect(found.length).toBeGreaterThan(0);
    expect(closestOrientation(found, 0)).toBeLessThanOrEqual(4);
  });

  test('finds a chromatic separator with modest luminance contrast', () => {
    const w = 640, h = 900;
    const pixels = image(w, h, 0xff888888);
    drawStroke(pixels, w, h, 50, 180, 590, 790, 0xffa060a0, 4);
    const found = detectPanelBoundaryGeometry(w, h, pixels);
    expect(found.length).toBeGreaterThan(0);
    expect(closestOrientation(found, 48)).toBeLessThanOrEqual(5);
  });

  test('joins collinear fragments across a large interruption', () => {
    const w = 640, h = 900;
    const pixels = image(w, h);
    drawStroke(pixels, w, h, 30, 450, 610, 450, 0xff202020, 3, 250, 390);
    const found = detectPanelBoundaryGeometry(w, h, pixels);
    expect(found.length).toBeGreaterThan(0);
    const horizontal = found.find((item) => Math.abs(item.orientationDeg) <= 4 || Math.abs(item.orientationDeg - 180) <= 4);
    expect(horizontal).toBeDefined();
    expect(horizontal!.gapRatio).toBeGreaterThan(0.05);
  });
});
