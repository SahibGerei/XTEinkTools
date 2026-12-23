import { afterAll, describe, expect, test } from 'bun:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { routePanelDetection } from '../src/lib/panel/router';
import { imageDataToArgb } from '../src/lib/panel/utils';
import type { PanelRegion } from '../src/lib/types';

// Pin the fixture repository to an immutable commit so CI results are reproducible.
const FIXTURE_API_BASE =
  'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/';
const FIXTURE_COMMIT = 'e7c3f036367374c8a9c27941ae7d7b283ff94bb6';
const FIXTURE_TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;

const FIXTURES = [
  // Approved page regressions used during detector development.
  'M7_Bleach_Ch278_01.jpg',
  'M7_Bleach_Ch278_05.png',
  'M7_Bleach_Ch278_06.png',
  'M7_Bleach_Ch278_08.png',
  'M7_Bleach_Ch278_10.png',
  'M7_Bleach_Ch278_11.png',
  'M7_Bleach_Ch278_12.png',
  'M7_Bleach_Ch278_13.png',
  'M7_Bleach_Ch278_20.png',
  // Every WebP fixture currently published by the test-data repository.
  '1493356440_0.27364200.webp',
  '1572211395_0.93485700.webp',
  '1572725508_0.87927700.webp',
  '1572725509_0.09568500.webp',
  '1600800448_0.48308200.webp',
  '1684348777_0.99696600.webp',
  '1684348802_0.85221900.webp',
] as const;

const downloads: Buffer[] = [];

async function loadFixture(name: string) {
  if (!FIXTURE_TOKEN) {
    throw new Error(
      'XTEINK_TEST_DATA_TOKEN is required: XTEinkTools-test-data is private. ' +
      'Add a fine-grained read-only token as the XTEINK_TEST_DATA_TOKEN Actions secret.'
    );
  }
  const response = await fetch(
    FIXTURE_API_BASE + encodeURIComponent(name) + `?ref=${FIXTURE_COMMIT}`,
    {
      headers: {
        Authorization: `Bearer ${FIXTURE_TOKEN}`,
        Accept: 'application/vnd.github.raw',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    }
  );
  if (!response.ok) throw new Error(`Fixture download failed: ${name} (HTTP ${response.status})`);
  const bytes = Buffer.from(await response.arrayBuffer());
  downloads.push(bytes);
  const image = await loadImage(bytes);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const rgba = ctx.getImageData(0, 0, image.width, image.height).data;
  return { width: image.width, height: image.height, canvas, rgba };
}

function detect(width: number, height: number, rgba: Uint8ClampedArray): PanelRegion[] {
  const argb = imageDataToArgb(rgba, width, height);
  return routePanelDetection(width, height, argb, true).regions;
}

function overlayBubbleInEachPanel(
  canvas: ReturnType<typeof createCanvas>,
  regions: PanelRegion[]
) {
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineWidth = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 500));

  for (const r of regions) {
    const rw = r.right - r.left;
    const rh = r.bottom - r.top;
    // Keep generated speech content well inside each detected crop.
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const rx = Math.max(8, Math.min(rw * 0.19, rh * 0.28));
    const ry = Math.max(6, Math.min(rh * 0.13, rw * 0.12));
    if (rw < 30 || rh < 30 || cx - rx < r.left + 2 || cx + rx > r.right - 2) continue;

    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.35, cy + ry * 0.9);
    ctx.lineTo(cx - rx * 0.55, cy + ry * 1.35);
    ctx.lineTo(cx - rx * 0.05, cy + ry * 1.05);
    ctx.stroke();

    // Short lettering-like strokes inside the balloon.
    for (let row = -1; row <= 1; row++) {
      const y = cy + row * Math.max(2, ry * 0.34);
      ctx.beginPath();
      ctx.moveTo(cx - rx * 0.55, y);
      ctx.lineTo(cx + rx * 0.55, y);
      ctx.stroke();
    }
  }
  return out;
}

describe('real-page panel/bubble isolation and image decoding', () => {
  for (const name of FIXTURES) {
    test(`${name}: decodes and produces valid panel regions`, async () => {
      const fixture = await loadFixture(name);
      expect(fixture.width).toBeGreaterThan(0);
      expect(fixture.height).toBeGreaterThan(0);
      expect(fixture.rgba.length).toBe(fixture.width * fixture.height * 4);

      const regions = detect(fixture.width, fixture.height, fixture.rgba);
      expect(regions.length).toBeGreaterThan(0);
      for (const r of regions) {
        expect(r.left).toBeGreaterThanOrEqual(0);
        expect(r.top).toBeGreaterThanOrEqual(0);
        expect(r.right).toBeLessThanOrEqual(fixture.width);
        expect(r.bottom).toBeLessThanOrEqual(fixture.height);
        expect(r.right).toBeGreaterThan(r.left);
        expect(r.bottom).toBeGreaterThan(r.top);
      }

      // Re-run the production router after adding bubbles, tails and lettering
      // within the detected panel crops. The panel geometry must remain identical.
      const withBubbles = overlayBubbleInEachPanel(fixture.canvas, regions);
      const bubbleRgba = withBubbles.getContext('2d').getImageData(
        0, 0, fixture.width, fixture.height
      ).data;
      const after = detect(fixture.width, fixture.height, bubbleRgba);
      expect(after).toEqual(regions);
    }, 120_000);
  }
});

afterAll(() => {
  downloads.length = 0;
});
