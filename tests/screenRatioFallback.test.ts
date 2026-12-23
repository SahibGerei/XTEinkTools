import { describe, expect, test } from 'bun:test';
import { screenRatioHorizontalFallback } from '../src/lib/panel/screenRatioFallback';
import { assessCoverage } from '../src/lib/panel/coverageGuard';
import type { PanelRegion, Point } from '../src/lib/types';

const WIDTH = 320;
const HEIGHT = 480;

function makePage(gutter: number, bubbleHalfWidth = 42): Uint32Array {
  const pixels = new Uint32Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const inGutter = (y >= 130 && y <= 190) || (y >= 305 && y <= 334);
      if (inGutter) {
        pixels[y * WIDTH + x] = gutter;
      } else {
        const ink = ((x * 7 + y * 11) % 19) < 3;
        const shade = ink ? 18 : 190;
        pixels[y * WIDTH + x] = 0xff000000 | (shade << 16) | (shade << 8) | shade;
      }
    }
  }

  const cx = 160;
  const cy = 160;
  for (let y = cy - 15; y <= cy + 15; y++) {
    for (let x = cx - bubbleHalfWidth; x <= cx + bubbleHalfWidth; x++) {
      const dx = (x - cx) / bubbleHalfWidth;
      const dy = (y - cy) / 15;
      if (dx * dx + dy * dy <= 1) {
        pixels[y * WIDTH + x] = 0xffffffff;
      }
      if (dx * dx + dy * dy <= 1 && Math.abs(dx * dx + dy * dy - 1) < 0.12) {
        pixels[y * WIDTH + x] = 0xff101010;
      }
    }
  }
  for (let row = -1; row <= 1; row++) {
    const y = cy + row * 5;
    for (let x = cx - Math.max(5, Math.floor(bubbleHalfWidth * 0.48)); x <= cx + Math.max(5, Math.floor(bubbleHalfWidth * 0.48)); x++) {
      pixels[y * WIDTH + x] = 0xff101010;
    }
  }
  return pixels;
}

function makeSlantedPage(triangularMiddle = false): Uint32Array {
  const pixels = new Uint32Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const first = triangularMiddle ? 240 - 0.25 * x : 135 + 0.12 * x;
      const second = triangularMiddle ? 240 + 0.25 * x : 295 + 0.12 * x;
      const inFirstGutter = Math.abs(y - first) <= 9;
      const inSecondGutter = Math.abs(y - second) <= 9;
      if (inFirstGutter || inSecondGutter) {
        pixels[y * WIDTH + x] = 0xffeeeeee;
      } else {
        const ink = ((x * 13 + y * 17) % 23) < 5;
        const shade = ink ? 22 : 185;
        pixels[y * WIDTH + x] = 0xff000000 | (shade << 16) | (shade << 8) | shade;
      }
    }
  }
  return pixels;
}

function boundaryPoints(region: PanelRegion, side: 'top' | 'bottom'): Point[] {
  const polygon = region.polygon;
  if (!polygon || polygon.length < 6) throw new Error('Expected polygonal fallback region');
  const half = Math.floor(polygon.length / 2);
  return side === 'top'
    ? polygon.slice(0, half)
    : polygon.slice(half).slice().reverse();
}

function boundaryAt(region: PanelRegion, side: 'top' | 'bottom', x: number): number {
  const points = boundaryPoints(region, side);
  if (x <= points[0].x) return points[0].y;
  if (x >= points[points.length - 1].x) return points[points.length - 1].y;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (x <= b.x) {
      const t = (x - a.x) / Math.max(1, b.x - a.x);
      return a.y + (b.y - a.y) * t;
    }
  }
  return points[points.length - 1].y;
}

describe('screen-ratio fallback variable safe-gutter paths', () => {
  test.each([
    ['white', 0xffffffff],
    ['black', 0xff000000],
    ['coloured', 0xff2456a8],
  ])('routes around a speech bubble in a %s gutter', (_name, colour) => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT, 800, 480, makePage(colour));
    expect(regions).toHaveLength(3);
    expect(regions.every((region) => (region.polygon?.length ?? 0) >= 6)).toBe(true);

    const firstBoundary = boundaryAt(regions[0], 'bottom', WIDTH / 2);
    expect(firstBoundary < 145 || firstBoundary > 175).toBe(true);

    const secondBoundary = boundaryAt(regions[1], 'bottom', WIDTH / 2);
    expect(secondBoundary).toBeGreaterThanOrEqual(305);
    expect(secondBoundary).toBeLessThanOrEqual(334);
    expect(regions[0].top).toBe(0);
    expect(regions[2].bottom).toBe(HEIGHT);
  });

  test('avoids a narrow localized bubble instead of averaging it across the page', () => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT, 800, 480, makePage(0xffffffff, 13));
    const firstBoundary = boundaryAt(regions[0], 'bottom', WIDTH / 2);
    expect(firstBoundary < 145 || firstBoundary > 175).toBe(true);
  });

  test('follows a slanted gutter instead of forcing a horizontal cut', () => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT, 800, 480, makeSlantedPage());
    expect(regions).toHaveLength(3);
    const left = boundaryAt(regions[0], 'bottom', 12);
    const right = boundaryAt(regions[0], 'bottom', WIDTH - 12);
    expect(Math.abs(right - left)).toBeGreaterThan(20);
  });

  test('allows two boundaries to converge into a triangular middle panel', () => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT, 800, 480, makeSlantedPage(true));
    expect(regions).toHaveLength(3);
    const leftGap =
      boundaryAt(regions[1], 'bottom', 4) - boundaryAt(regions[1], 'top', 4);
    const rightGap =
      boundaryAt(regions[1], 'bottom', WIDTH - 4) - boundaryAt(regions[1], 'top', WIDTH - 4);
    expect(leftGap).toBeLessThanOrEqual(12);
    expect(rightGap).toBeGreaterThan(80);
    const coverage = assessCoverage(WIDTH, HEIGHT, regions);
    expect(coverage.coverage).toBeGreaterThan(0.95);
    expect(coverage.largestHole).toBeLessThan(0.02);
  });

  test('keeps proportional rectangular cuts when image pixels are unavailable', () => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT);
    expect(regions).toHaveLength(3);
    expect(regions.map((r) => r.bottom)).toEqual([160, 320, 480]);
    expect(regions.every((region) => !region.polygon)).toBe(true);
  });
});
