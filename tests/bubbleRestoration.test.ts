import { describe, expect, test } from 'bun:test';
import { buildConservativeBubbleMask } from '../src/lib/bubbleRestoration';

function makeFixture() {
  const width = 100;
  const height = 80;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba.set([150, 150, 150, 255], i * 4);
  }
  // A closed white balloon with a dark two-pixel contour.
  for (let y = 20; y <= 50; y++) {
    for (let x = 30; x <= 70; x++) {
      const p = (y * width + x) * 4;
      const border = x < 32 || x > 68 || y < 22 || y > 48;
      rgba.set(border ? [20, 20, 20, 255] : [255, 255, 255, 255], p);
    }
  }
  // Dark lettering inside the balloon.
  for (let x = 42; x <= 58; x++) {
    const p = (35 * width + x) * 4;
    rgba.set([10, 10, 10, 255], p);
  }
  return { rgba, width, height };
}

describe('conservative bubble restoration mask prototype', () => {
  test('keeps the connected balloon interior and nearby ink, not distant artwork', () => {
    const { rgba, width, height } = makeFixture();
    const result = buildConservativeBubbleMask(
      rgba, width, height,
      { left: 25, top: 15, right: 75, bottom: 55 },
      { x: 50, y: 30 },
      { dilationRadius: 2 }
    );

    expect(result).not.toBeNull();
    expect(result!.componentPixels).toBeGreaterThan(500);
    expect(result!.alpha[35 * width + 50]).toBe(255); // lettering
    expect(result!.alpha[21 * width + 50]).toBe(255); // contour
    expect(result!.alpha[10 * width + 10]).toBe(0); // distant artwork
    expect(result!.alpha[30 * width + 27]).toBe(0); // outside detection area
  });

  test('fails closed when the bright region escapes through an open contour', () => {
    const width = 40;
    const height = 40;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) rgba.set([255, 255, 255, 255], i * 4);
    expect(
      buildConservativeBubbleMask(
        rgba, width, height,
        { left: 5, top: 5, right: 35, bottom: 35 },
        { x: 20, y: 20 }
      )
    ).toBeNull();
  });

  test('fails closed when the text seed is outside the detected balloon', () => {
    const { rgba, width, height } = makeFixture();
    expect(
      buildConservativeBubbleMask(
        rgba, width, height,
        { left: 25, top: 15, right: 75, bottom: 55 },
        { x: 5, y: 5 }
      )
    ).toBeNull();
  });
});
