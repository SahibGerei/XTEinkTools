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
});
