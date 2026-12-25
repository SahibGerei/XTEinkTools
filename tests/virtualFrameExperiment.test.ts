import { describe, expect, test } from 'bun:test';
import type { PanelRegion } from '../src/lib/types';
import {
  auditRegionsOnOriginal,
  clipPolygonToPage,
  createVirtualFrameCanvas,
  mapRegionsToOriginal,
  runVirtualFrameCExperiment,
} from '../src/lib/panel/virtualFrameExperiment';

const W = 40;
const H = 30;

function makePage(): Uint32Array {
  const pixels = new Uint32Array(W * H);
  pixels.fill(0xffeeeeee);
  // A continuous dark separator at x=20.
  for (let y = 0; y < H; y++) {
    pixels[y * W + 20] = 0xff101010;
  }
  return pixels;
}

describe('isolated virtual-frame C+ experiment', () => {
  test('keeps every source pixel intact and draws the frame only in external padding', () => {
    const source = makePage();
    const before = new Uint32Array(source);
    const frame = createVirtualFrameCanvas(W, H, source, { padding: 8, frameThickness: 2 });

    expect(frame.width).toBe(W + 16);
    expect(frame.height).toBe(H + 16);
    expect(Array.from(source)).toEqual(Array.from(before));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        expect(frame.pixels[(y + 8) * frame.width + x + 8]).toBe(source[y * W + x]);
      }
    }
    expect(frame.pixels[7 * frame.width + 8]).toBe(0xff000000);
    expect(frame.pixels[6 * frame.width + 8]).toBe(0xff000000);
    expect(frame.pixels[5 * frame.width + 8]).toBe(0xffffffff);
  });

  test('clips polygons as geometry instead of clipping vertices independently', () => {
    const clipped = clipPolygonToPage([
      { x: -10, y: 5 },
      { x: 20, y: -10 },
      { x: 50, y: 20 },
      { x: 20, y: 40 },
    ], W, H);

    expect(clipped.length).toBeGreaterThanOrEqual(4);
    expect(clipped.every((p) => p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H)).toBe(true);
    expect(clipped.some((p) => p.x === 0)).toBe(true);
    expect(clipped.some((p) => p.y === 0)).toBe(true);
    expect(clipped.some((p) => p.x === W)).toBe(true);
    expect(clipped.some((p) => p.y === H)).toBe(true);
  });

  test('maps padded polygon coordinates back to original page coordinates', () => {
    const frame = createVirtualFrameCanvas(W, H, makePage(), { padding: 8 });
    const regions: PanelRegion[] = [{
      left: 8, top: 8, right: 48, bottom: 38,
      polygon: [
        { x: 8, y: 8 }, { x: 48, y: 8 },
        { x: 48, y: 38 }, { x: 8, y: 38 },
      ],
    }];
    const mapped = mapRegionsToOriginal(regions, frame);
    expect(mapped).toHaveLength(1);
    expect(mapped[0].left).toBe(0);
    expect(mapped[0].top).toBe(0);
    expect(mapped[0].right).toBe(W);
    expect(mapped[0].bottom).toBe(H);
    expect(mapped[0].polygon?.[0]).toEqual({ x: 0, y: 0 });
  });

  test('audits a real internal edge on the original image and labels page edges separately', () => {
    const pixels = makePage();
    const regions: PanelRegion[] = [
      { left: 0, top: 0, right: 20, bottom: H },
      { left: 20, top: 0, right: W, bottom: H },
    ];
    const audit = auditRegionsOnOriginal(W, H, pixels, regions);
    expect(audit).toHaveLength(2);
    expect(audit[0].edges.some((edge) => edge.pageEdge && edge.status === 'page-edge')).toBe(true);
    expect(audit[0].edges.some((edge) => edge.status === 'supported')).toBe(true);
  });

  test('runs the injected detector on the padded copy but quality-checks mapped regions on source pixels', () => {
    const original = makePage();
    const result = runVirtualFrameCExperiment(
      W,
      H,
      original,
      (width, height, pixels) => {
        expect(width).toBe(W + 16);
        expect(height).toBe(H + 16);
        expect(pixels[7 * width + 8]).toBe(0xff000000);
        return {
          regions: [
            { left: 8, top: 8, right: 28, bottom: 38 },
            { left: 28, top: 8, right: 48, bottom: 38 },
          ],
        };
      },
      { padding: 8, frameThickness: 2 }
    );
    expect(result.regions).toHaveLength(2);
    expect(result.regions[0].left).toBe(0);
    expect(result.regions[0].right).toBe(20);
    expect(result.quality).toBeDefined();
    expect(result.boundaryAudits).toHaveLength(2);
  });
  test('supports asymmetric padding and clamps frame thickness to the smaller padding axis', () => {
    const frame = createVirtualFrameCanvas(W, H, makePage(), {
      padX: 5, padY: 9, frameThickness: 20,
    });
    expect(frame.width).toBe(W + 10);
    expect(frame.height).toBe(H + 18);
    expect(frame.offsetX).toBe(5);
    expect(frame.offsetY).toBe(9);
    // The frame stays outside the source even when requested thickness exceeds padding.
    expect(frame.pixels[8 * frame.width + 5]).toBe(0xff000000);
    expect(frame.pixels[9 * frame.width + 5]).not.toBe(0xff000000);
  });

  test('rejects fully external, zero-area, collinear and self-intersecting mapped polygons', () => {
    const frame = createVirtualFrameCanvas(W, H, makePage(), { padding: 8 });
    const invalid: PanelRegion[] = [
      { left: 60, top: 4, right: 70, bottom: 20,
        polygon: [{ x: 60, y: 4 }, { x: 70, y: 4 }, { x: 70, y: 20 }, { x: 60, y: 20 }] },
      { left: 2, top: 2, right: 8, bottom: 2,
        polygon: [{ x: 2, y: 2 }, { x: 5, y: 2 }, { x: 8, y: 2 }] },
      { left: 2, top: 2, right: 8, bottom: 8,
        polygon: [{ x: 2, y: 2 }, { x: 8, y: 8 }, { x: 2, y: 8 }, { x: 8, y: 2 }] },
    ];
    expect(mapRegionsToOriginal(invalid, frame)).toHaveLength(0);
  });

  test('recomputes bbox from the clipped slanted polygon and preserves survivor order', () => {
    const frame = createVirtualFrameCanvas(W, H, makePage(), { padding: 8 });
    const mapped = mapRegionsToOriginal([
      { left: 0, top: 0, right: 1, bottom: 1,
        polygon: [{ x: 90, y: 90 }, { x: 100, y: 90 }, { x: 100, y: 100 }] },
      { left: 0, top: 0, right: 99, bottom: 99,
        polygon: [{ x: 3, y: 13 }, { x: 33, y: 3 }, { x: 43, y: 23 }, { x: 13, y: 33 }] },
      { left: 0, top: 0, right: 1, bottom: 1,
        polygon: [{ x: 100, y: 2 }, { x: 110, y: 2 }, { x: 110, y: 12 }] },
      { left: 0, top: 0, right: 1, bottom: 1,
        polygon: [{ x: 28, y: 8 }, { x: 48, y: 8 }, { x: 48, y: 38 }, { x: 28, y: 38 }] },
    ], frame);
    expect(mapped).toHaveLength(2);
    expect(mapped[0].left).toBe(0);
    expect(mapped[0].top).toBe(0);
    expect(mapped[0].right).toBe(35);
    expect(mapped[0].bottom).toBe(25);
    expect(mapped[0].polygon?.every(p => p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H)).toBe(true);
    // The surviving second candidate remains after the first: mapping never sorts RTL/LTR order.
    expect(mapped[1].left).toBe(20);
    expect(mapped[1].right).toBe(40);
  });

  test('padding-only pixel noise cannot self-confirm or alter source quality', () => {
    const original = makePage();
    const run = (noise: boolean) => runVirtualFrameCExperiment(
      W, H, original,
      (_width, _height, pixels) => {
        if (noise) {
          for (let y = 0; y < pixels.length; y++) {
            if (y < 8 * (W + 16) || y >= (H + 8) * (W + 16)) pixels[y] = 0xff000000;
          }
        }
        return { regions: [
          { left: 8, top: 8, right: 28, bottom: 38 },
          { left: 28, top: 8, right: 48, bottom: 38 },
        ] };
      },
      { padding: 8, frameThickness: 2 }
    );
    const clean = run(false);
    const noisy = run(true);
    expect(noisy.quality).toEqual(clean.quality);
  });

  test('does not treat a page edge as supported evidence for either adjacent region', () => {
    const audit = auditRegionsOnOriginal(W, H, makePage(), [
      { left: 0, top: 0, right: 20, bottom: H },
      { left: 20, top: 0, right: W, bottom: H },
    ]);
    for (const region of audit) {
      expect(region.edges.filter(edge => edge.pageEdge).every(edge => edge.status === 'page-edge' && edge.support === 0)).toBe(true);
    }
    expect(audit[1].edges.some(edge => edge.status === 'supported' && !edge.pageEdge)).toBe(true);
  });


  test('handles an empty detector result without leaking padded coordinates into quality', () => {
    const result = runVirtualFrameCExperiment(
      W, H, makePage(),
      () => ({ regions: [] }),
      { padX: 11, padY: 6, frameThickness: 6 }
    );
    expect(result.regions).toHaveLength(0);
    expect(result.quality.accepted).toBe(false);
    expect(result.quality.reasons).toContain('fewer_than_two_regions');
    expect(result.boundaryAudits).toHaveLength(0);
  });

  test('supports zero padding without invalid indices or frame writes', () => {
    const source = makePage();
    const frame = createVirtualFrameCanvas(W, H, source, {
      padding: 0, frameThickness: 2,
    });
    expect(frame.width).toBe(W);
    expect(frame.height).toBe(H);
    expect(frame.offsetX).toBe(0);
    expect(frame.offsetY).toBe(0);
    expect(frame.padding).toBe(0);
    expect(frame.frameThickness).toBe(0);
    expect(frame.pixels).toEqual(source);
  });

  test('preserves logical ARGB words including partial alpha and exposes frame metadata', () => {
    const source = new Uint32Array(W * H);
    source.fill(0x7f123456);
    const before = new Uint32Array(source);
    const frame = createVirtualFrameCanvas(W, H, source, {
      padding: 3, frameThickness: 2,
    });
    expect(source).toEqual(before);
    expect(frame.padding).toBe(3);
    expect(frame.padX).toBe(3);
    expect(frame.padY).toBe(3);
    expect(frame.frameThickness).toBe(2);
    expect(frame.pixels[3 * frame.width + 3]).toBe(0x7f123456);
  });

  test('treats a one-pixel near-page boundary as page-edge within tolerance', () => {
    const audit = auditRegionsOnOriginal(W, H, makePage(), [
      { left: 1, top: 0, right: 20, bottom: H,
        polygon: [{ x: 1, y: 0 }, { x: 20, y: 0 }, { x: 20, y: H }, { x: 1, y: H }] },
    ]);
    expect(audit[0].edges.some(edge => edge.pageEdge && edge.status === 'page-edge')).toBe(true);
  });
});
