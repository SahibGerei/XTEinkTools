import { describe, expect, test } from 'bun:test';
import { buildConservativeBubbleMask, compositeMaskedSource } from '../src/lib/bubbleRestoration';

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

  test('fails closed when a narrow bright leak reaches the search-box edge', () => {
    const width = 40;
    const height = 40;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) rgba.set([100, 100, 100, 255], i * 4);

    // A plausible balloon interior connected to the ROI edge by a thin opening.
    for (let y = 12; y <= 27; y++) {
      for (let x = 12; x <= 27; x++) rgba.set([255, 255, 255, 255], (y * width + x) * 4);
    }
    for (let x = 27; x < 35; x++) rgba.set([255, 255, 255, 255], (20 * width + x) * 4);

    expect(
      buildConservativeBubbleMask(
        rgba, width, height,
        { left: 5, top: 5, right: 35, bottom: 35 },
        { x: 20, y: 20 }
      )
    ).toBeNull();
  });

  test('accepts a balloon clipped by the detector box when the expanded ROI contains it', () => {
    const width = 60;
    const height = 60;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) rgba.set([150, 150, 150, 255], i * 4);

    // Closed balloon extends below the detector's tight box.
    for (let y = 15; y <= 45; y++) {
      for (let x = 20; x <= 40; x++) {
        const border = x === 20 || x === 40 || y === 15 || y === 45;
        rgba.set(border ? [20, 20, 20, 255] : [255, 255, 255, 255], (y * width + x) * 4);
      }
    }
    const seed = { x: 30, y: 25 };
    expect(
      buildConservativeBubbleMask(
        rgba, width, height,
        { left: 15, top: 10, right: 45, bottom: 34 },
        seed
      )
    ).toBeNull();

    const expanded = buildConservativeBubbleMask(
      rgba, width, height,
      { left: 5, top: 5, right: 55, bottom: 55 },
      seed
    );
    expect(expanded).not.toBeNull();
    expect(expanded!.componentPixels).toBeGreaterThan(300);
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


describe('masked bubble pixel compositing', () => {
  test('copies only masked source pixels and leaves surrounding artwork unchanged', () => {
    const width = 4;
    const height = 2;
    const destination = new Uint8ClampedArray(width * height * 4);
    const source = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      destination.set([30, 40, 50, 255], i * 4);
      source.set([220, 210, 200, 255], i * 4);
    }
    const originalDestination = new Uint8ClampedArray(destination);
    const mask = new Uint8Array(width * height);
    mask[1] = 255;
    mask[5] = 128;

    const result = compositeMaskedSource(destination, source, mask, width, height);
    expect(result).not.toBeNull();
    expect(Array.from(result!.slice(0, 4))).toEqual(Array.from(originalDestination.slice(0, 4)));
    expect(Array.from(result!.slice(4, 8))).toEqual([220, 210, 200, 255]);
    expect(result![5 * 4]).toBeGreaterThan(30);
    expect(result![5 * 4]).toBeLessThan(220);
    expect(Array.from(destination)).toEqual(Array.from(originalDestination));
    expect(source[4]).toBe(220);
  });

  test('rejects mismatched buffers instead of partially compositing', () => {
    const result = compositeMaskedSource(
      new Uint8ClampedArray(16),
      new Uint8ClampedArray(12),
      new Uint8Array(4),
      2,
      2
    );
    expect(result).toBeNull();
  });
});
