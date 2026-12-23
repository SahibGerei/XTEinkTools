import { describe, expect, test } from 'bun:test';
import { screenRatioHorizontalFallback } from '../src/lib/panel/screenRatioFallback';

const WIDTH = 320;
const HEIGHT = 480;

function makePage(gutter: number, bubbleHalfWidth = 42): Uint32Array {
  const pixels = new Uint32Array(WIDTH * HEIGHT);
  // Textured panel artwork: repeated fine strokes create many candidate edges.
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const inGutter = (y >= 145 && y <= 174) || (y >= 305 && y <= 334);
      if (inGutter) {
        pixels[y * WIDTH + x] = gutter;
      } else {
        const ink = ((x * 7 + y * 11) % 19) < 3;
        const shade = ink ? 18 : 190;
        pixels[y * WIDTH + x] = 0xff000000 | (shade << 16) | (shade << 8) | shade;
      }
    }
  }

  // A speech bubble crosses the ideal first proportional cut (y=160).
  // Its contour and lettering should make that exact cut less attractive.
  const cx = 160;
  const cy = 160;
  for (let y = cy - 15; y <= cy + 15; y++) {
    for (let x = cx - bubbleHalfWidth; x <= cx + bubbleHalfWidth; x++) {
      const dx = (x - cx) / bubbleHalfWidth;
      const dy = (y - cy) / 15;
      if (dx * dx + dy * dy <= 1 && Math.abs(dx * dx + dy * dy - 1) < 0.12) {
        pixels[y * WIDTH + x] = 0xff101010;
      }
    }
  }
  for (let row = -1; row <= 1; row++) {
    const y = cy + row * 5;
    for (let x = cx - Math.max(5, Math.floor(bubbleHalfWidth * 0.48)); x <= cx + Math.max(5, Math.floor(bubbleHalfWidth * 0.48)); x++) pixels[y * WIDTH + x] = 0xff101010;
  }
  return pixels;
}

describe('screen-ratio fallback safe gutter search', () => {
  test.each([
    ['white', 0xffffffff],
    ['black', 0xff000000],
    ['coloured', 0xff2456a8],
  ])('moves cuts toward a %s gutter instead of through a bubble', (_name, colour) => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT, 800, 480, makePage(colour));
    expect(regions).toHaveLength(3);
    const firstCut = regions[0].bottom;
    const secondCut = regions[1].bottom;
    // The bubble occupies y=145..175 inside this nominal gutter, so the
    // fallback must choose a nearby line outside the bubble rather than
    // treating every visually quiet part of the gutter as safe.
    expect(firstCut).toBeLessThan(145);
    expect(firstCut).toBeGreaterThanOrEqual(124);
    expect(secondCut).toBeGreaterThanOrEqual(305);
    expect(secondCut).toBeLessThanOrEqual(334);
    expect(regions[0].top).toBe(0);
    expect(regions[2].bottom).toBe(HEIGHT);
  });

  test('avoids a narrow localized bubble instead of diluting it across the page width', () => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT, 800, 480, makePage(0xffffffff, 13));
    const firstCut = regions[0].bottom;
    expect(firstCut).toBeLessThan(145);
    expect(firstCut).toBeGreaterThanOrEqual(124);
  });

  test('keeps proportional cuts when image pixels are unavailable', () => {
    const regions = screenRatioHorizontalFallback(WIDTH, HEIGHT);
    expect(regions).toHaveLength(3);
    expect(regions.map((r) => r.bottom)).toEqual([160, 320, 480]);
  });
});
