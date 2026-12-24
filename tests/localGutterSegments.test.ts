import { describe, expect, test } from 'bun:test';
import { detectLocalGutterSegments } from '../src/lib/panel/localGutterSegments';

const WIDTH = 320;
const HEIGHT = 480;

function makeTJunctionPage(): Uint32Array {
  const pixels = new Uint32Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const shade = ((x * 13 + y * 17) % 29) < 10 ? 28 : 185;
      pixels[y * WIDTH + x] = 0xff000000 | (shade << 16) | (shade << 8) | shade;
    }
  }

  // Local horizontal gutter in the left half, meeting a vertical gutter.
  for (let y = 194; y <= 210; y++) {
    for (let x = 8; x <= 176; x++) pixels[y * WIDTH + x] = 0xffeeeeee;
  }
  for (let y = 30; y <= 210; y++) {
    for (let x = 168; x <= 184; x++) pixels[y * WIDTH + x] = 0xffeeeeee;
  }
  return pixels;
}

describe('local gutter segment detection', () => {
  test('preserves finite endpoints at a T-junction', () => {
    const segments = detectLocalGutterSegments(WIDTH, HEIGHT, makeTJunctionPage());
    const horizontal = segments.filter((s) =>
      s.axis === 'horizontal' && Math.abs(s.coordinate - 202) <= 8
    );
    const vertical = segments.filter((s) =>
      s.axis === 'vertical' && Math.abs(s.coordinate - 176) <= 8
    );

    expect(horizontal.length).toBeGreaterThan(0);
    expect(vertical.length).toBeGreaterThan(0);
    const h = horizontal[0];
    const v = vertical[0];
    expect(h.start).toBeLessThan(30);
    expect(h.end).toBeLessThan(220);
    expect(v.start).toBeLessThan(70);
    expect(v.end).toBeGreaterThan(180);
    expect(v.end).toBeLessThan(260);
  });

  test('does not emit page-spanning cuts for a local separator', () => {
    const segments = detectLocalGutterSegments(WIDTH, HEIGHT, makeTJunctionPage());
    const localHorizontal = segments.filter((s) =>
      s.axis === 'horizontal' && Math.abs(s.coordinate - 202) <= 8
    );
    expect(localHorizontal.every((s) => s.end - s.start < WIDTH * 0.75)).toBe(true);
  });


  test('detects wide gutters whose centre is still uniform at the near probe', () => {
    const pixels = makeTJunctionPage();
    // Widen the vertical gutter to 41 px. A fixed +/-9 px contrast probe
    // remains inside the gutter and incorrectly reports no boundary.
    for (let y = 30; y <= 210; y++) {
      for (let x = 150; x <= 190; x++) pixels[y * WIDTH + x] = 0xffeeeeee;
    }
    const segments = detectLocalGutterSegments(WIDTH, HEIGHT, pixels);
    const wideVertical = segments.filter((s) =>
      s.axis === 'vertical' && s.coordinate >= 145 && s.coordinate <= 195 &&
      s.start < 70 && s.end > 180
    );
    expect(wideVertical.length).toBeGreaterThan(0);
    // A single 41 px gutter should not become a stack of parallel boundaries.
    expect(wideVertical.length).toBeLessThanOrEqual(3);
  });

  test('rejects invalid image buffers', () => {
    expect(detectLocalGutterSegments(WIDTH, HEIGHT, new Uint32Array(10))).toEqual([]);
  });
});
