import { afterAll, describe, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { diagnoseJunctionTopology, detectJunctionTopology, routePanelDetection } from '../src/lib/panel/router';
import { detectTopologyContact } from '../src/lib/panel/topologyContact';
import { detectHybridTopology } from '../src/lib/panel/hybridTopology';
import { assessQuality } from '../src/lib/panel/qualityEvaluator';
import { mergeHorizontalBands } from '../src/lib/panel/horizontalBandMerge';
import { detectRowLocal } from '../src/lib/panel/rowLocal';
import { imageDataToArgb } from '../src/lib/panel/utils';
import { detectLocalGutterSegments } from '../src/lib/panel/localGutterSegments';
import type { PanelRegion } from '../src/lib/types';

const FIXTURE_API_BASE =
  'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/';
const FIXTURE_COMMIT = 'e7c3f036367374c8a9c27941ae7d7b283ff94bb6';
const FIXTURE_TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;

const FIXTURES = [
  'M7_Bleach_Ch278_01.jpg',
  'M7_Bleach_Ch278_05.png',
  'M7_Bleach_Ch278_06.png',
  'M7_Bleach_Ch278_08.png',
  'M7_Bleach_Ch278_10.png',
  'M7_Bleach_Ch278_11.png',
  'M7_Bleach_Ch278_12.png',
  'M7_Bleach_Ch278_13.png',
  'M7_Bleach_Ch278_20.png',
  '1493356440_0.27364200.webp',
  '1572211395_0.93485700.webp',
  '1572725508_0.87927700.webp',
  '1572725509_0.09568500.webp',
  '1600800448_0.48308200.webp',
  '1684348777_0.99696600.webp',
  '1684348802_0.85221900.webp',
] as const;

type OverlayKind = 'bubble-contour' | 'text-lines' | 'bubble-tail' | 'combined';
const OVERLAY_KINDS: OverlayKind[] = [
  'bubble-contour',
  'text-lines',
  'bubble-tail',
  'combined',
];

const downloads: Buffer[] = [];
const DEBUG_DIR = 'panel-isolation-debug';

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

function detect(width: number, height: number, rgba: Uint8ClampedArray) {
  return routePanelDetection(width, height, imageDataToArgb(rgba, width, height), true);
}

function overlay(
  canvas: ReturnType<typeof createCanvas>,
  regions: PanelRegion[],
  kind: OverlayKind
) {
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 700));

  // Probe one compact bubble in the first region only. Fallback regions can span
  // several real frames, so adding a balloon to every coarse band risks painting
  // over an actual inter-panel gutter and invalidating the experiment.
  for (const [regionIndex, r] of regions.entries()) {
    if (regionIndex > 0) continue;
    const rw = r.right - r.left;
    const rh = r.bottom - r.top;
    if (rw < 48 || rh < 48) continue;
    // Place a compact bubble in the left interior of each detected region.
    // Centering it in a full-width band can put the synthetic shape directly on
    // a real vertical gutter, which would invalidate the isolation experiment.
    const cx = r.left + rw * 0.18;
    const cy = r.top + rh * 0.50;
    const rx = Math.max(6, Math.min(rw * 0.035, rh * 0.08));
    const ry = Math.max(4, Math.min(rh * 0.035, rw * 0.035));

    if (kind === 'bubble-contour') {
      // Outline only: do not erase page content when isolating contour sensitivity.
      ctx.strokeStyle = '#000000';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (kind === 'combined') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000000';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (kind === 'text-lines' || kind === 'combined') {
      // Short lettering-like strokes sized to fit a compact speech balloon.
      ctx.strokeStyle = '#000000';
      for (let row = -1; row <= 1; row++) {
        const y = cy + row * Math.max(2, ry * 0.34);
        ctx.beginPath();
        ctx.moveTo(cx - rx * 0.42, y);
        ctx.lineTo(cx + rx * 0.42, y);
        ctx.stroke();
      }
    }

    if (kind === 'bubble-tail' || kind === 'combined') {
      // A short, attached two-segment tail, kept inside the same panel region.
      ctx.strokeStyle = '#000000';
      ctx.beginPath();
      ctx.moveTo(cx + rx * 0.10, cy + ry * 0.72);
      ctx.lineTo(cx + rx * 0.30, cy + ry * 1.42);
      ctx.lineTo(cx + rx * 0.48, cy + ry * 0.78);
      ctx.stroke();
    }
  }
  return out;
}

function summarizeStages(width: number, height: number, rgba: Uint8ClampedArray) {
  const argb = imageDataToArgb(rgba, width, height);
  const rowLocal = detectRowLocal(width, height, argb, true);
  const merged = rowLocal ? mergeHorizontalBands(width, height, rowLocal) : null;
  const topology = detectTopologyContact(width, height, argb, true);
  const hybrid = detectHybridTopology(width, height, argb, true);
  const summarize = (regions: ReturnType<typeof detectTopologyContact> | null) => {
    if (!regions?.length) return { count: 0, boxes: [], quality: null };
    const quality = assessQuality(width, height, argb, regions);
    return {
      count: regions.length,
      boxes: regions.map(({ left, top, right, bottom }) => ({ left, top, right, bottom })),
      quality: {
        score: Number(quality.score.toFixed(3)),
        accepted: quality.accepted,
        coverage: Number(quality.coverage.toFixed(3)),
        boundaryContinuity: Number(quality.boundaryContinuity.toFixed(3)),
        readability: Number(quality.readability.toFixed(3)),
        reasons: quality.reasons,
      },
    };
  };
  return {
    rowLocal: summarize(rowLocal),
    merged: summarize(merged),
    topology: summarize(topology),
    hybrid: summarize(hybrid),
    junction: summarize(detectJunctionTopology(width, height, argb, true)),
    junctionTrace: diagnoseJunctionTopology(width, height, argb),
    localGutterSegments: detectLocalGutterSegments(width, height, argb),
  };
}

describe('real-page panel isolation: independent bubble and lettering perturbations', () => {
  for (const name of FIXTURES) {
    test(`${name}: bubble contours, lettering and tails are tested independently`, async () => {
      const fixture = await loadFixture(name);
      expect(fixture.width).toBeGreaterThan(0);
      expect(fixture.height).toBeGreaterThan(0);
      expect(fixture.rgba.length).toBe(fixture.width * fixture.height * 4);

      const baseline = detect(fixture.width, fixture.height, fixture.rgba);
      const regions = baseline.regions;
      if (baseline.detector.startsWith('screen_ratio_horizontal_fallback_')) {
        const diagnostic = createCanvas(fixture.width, fixture.height);
        const diagnosticCtx = diagnostic.getContext('2d');
        diagnosticCtx.drawImage(fixture.canvas, 0, 0);
        diagnosticCtx.strokeStyle = '#ff00ff';
        diagnosticCtx.lineWidth = Math.max(3, Math.round(Math.min(fixture.width, fixture.height) / 250));
        diagnosticCtx.setLineDash([12, 8]);
        for (const region of regions.slice(0, -1)) {
          if (region.polygon && region.polygon.length >= 6) {
            const half = Math.floor(region.polygon.length / 2);
            const boundary = region.polygon.slice(half).reverse();
            diagnosticCtx.beginPath();
            boundary.forEach((point, index) => {
              if (index === 0) diagnosticCtx.moveTo(point.x, point.y);
              else diagnosticCtx.lineTo(point.x, point.y);
            });
            diagnosticCtx.stroke();
          } else {
            const y = region.bottom;
            diagnosticCtx.beginPath();
            diagnosticCtx.moveTo(0, y);
            diagnosticCtx.lineTo(fixture.width, y);
            diagnosticCtx.stroke();
          }
        }
        diagnosticCtx.setLineDash([]);
        await mkdir(DEBUG_DIR, { recursive: true });
        const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
        await writeFile(join(DEBUG_DIR, `${safeName}__fallback-cuts.png`), diagnostic.toBuffer('image/png'));
        await writeFile(join(DEBUG_DIR, `${safeName}__fallback-cuts.json`), JSON.stringify({
          fixture: name, width: fixture.width, height: fixture.height,
          route: baseline.detector, regions, cuts: regions.slice(0, -1).map((region) => region.bottom),
        }, null, 2));
      }
      const isDiagnosticPage = /M7_Bleach_Ch278_(11|12|13)\.png$/.test(name) ||
        name === '1684348777_0.99696600.webp' ||
        name === '1684348802_0.85221900.webp';
      const baselineStages = isDiagnosticPage
        ? summarizeStages(fixture.width, fixture.height, fixture.rgba)
        : null;
      if (baselineStages) {
        console.log(
          `[panel-stage-baseline] ${name} | route=${baseline.detector} | ` +
          JSON.stringify(baselineStages)
        );
      }
      expect(regions.length).toBeGreaterThan(0);
      for (const r of regions) {
        expect(r.left).toBeGreaterThanOrEqual(0);
        expect(r.top).toBeGreaterThanOrEqual(0);
        expect(r.right).toBeLessThanOrEqual(fixture.width);
        expect(r.bottom).toBeLessThanOrEqual(fixture.height);
        expect(r.right).toBeGreaterThan(r.left);
        expect(r.bottom).toBeGreaterThan(r.top);
      }

      const failures: string[] = [];
      for (const kind of OVERLAY_KINDS) {
        const changed = overlay(fixture.canvas, regions, kind);
        const rgba = changed.getContext('2d').getImageData(
          0, 0, fixture.width, fixture.height
        ).data;
        const result = detect(fixture.width, fixture.height, rgba);
        const sameGeometry = JSON.stringify(result.regions) === JSON.stringify(regions);
        const sameRoute = result.pageType === baseline.pageType && result.detector === baseline.detector;
        if (isDiagnosticPage) {
          const changedStages = summarizeStages(fixture.width, fixture.height, rgba);
          console.log(
            `[panel-stage-variant] ${name} | overlay=${kind} | route=${result.detector} | ` +
            JSON.stringify(changedStages)
          );
        }
        console.log(
          `[panel-isolation] ${name} | ${kind} | panels ${regions.length}->${result.regions.length} | ` +
          `pageType ${baseline.pageType}->${result.pageType} | detector ${baseline.detector}->${result.detector} | ` +
          `geometry=${sameGeometry} route=${sameRoute}`
        );
        if (!sameGeometry) {
          const rawBaseline = detectRowLocal(
            fixture.width, fixture.height,
            imageDataToArgb(fixture.rgba, fixture.width, fixture.height), true
          );
          const rawActual = detectRowLocal(
            fixture.width, fixture.height,
            imageDataToArgb(rgba, fixture.width, fixture.height), true
          );
          const mergedBaseline = rawBaseline
            ? mergeHorizontalBands(fixture.width, fixture.height, rawBaseline)
            : null;
          const mergedActual = rawActual
            ? mergeHorizontalBands(fixture.width, fixture.height, rawActual)
            : null;
          const qualityBaseline = mergedBaseline
            ? assessQuality(fixture.width, fixture.height,
                imageDataToArgb(fixture.rgba, fixture.width, fixture.height), mergedBaseline)
            : null;
          const qualityActual = mergedActual
            ? assessQuality(fixture.width, fixture.height,
                imageDataToArgb(rgba, fixture.width, fixture.height), mergedActual)
            : null;
          console.log(
            `[panel-isolation-debug] ${name} | ${kind} | raw ` +
            `baseline=${JSON.stringify(rawBaseline)} actual=${JSON.stringify(rawActual)} | ` +
            `merged baseline=${JSON.stringify(mergedBaseline)} actual=${JSON.stringify(mergedActual)} | ` +
            `quality baseline=${JSON.stringify(qualityBaseline)} actual=${JSON.stringify(qualityActual)}`
          );
          await mkdir(DEBUG_DIR, { recursive: true });
          const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
          const baselinePath = join(DEBUG_DIR, `${safeName}__baseline.png`);
          const variantPath = join(DEBUG_DIR, `${safeName}__${kind}.png`);
          const metadataPath = join(DEBUG_DIR, `${safeName}__${kind}.json`);
          await writeFile(baselinePath, fixture.canvas.toBuffer('image/png'));
          await writeFile(variantPath, changed.toBuffer('image/png'));
          await writeFile(metadataPath, JSON.stringify({
            fixture: name,
            overlay: kind,
            width: fixture.width,
            height: fixture.height,
            baseline: { pageType: baseline.pageType, detector: baseline.detector, regions },
            actual: { pageType: result.pageType, detector: result.detector, regions: result.regions },
          }, null, 2));
          failures.push(
            `${kind}: geometry=${sameGeometry}, route=${sameRoute}, ` +
            `panels ${regions.length}->${result.regions.length}, ` +
            `baseline=${JSON.stringify(regions)}, actual=${JSON.stringify(result.regions)}`
          );
        }
      }
      expect(failures, failures.join('\\n')).toEqual([]);
    }, 180_000);
  }
});

afterAll(() => {
  downloads.length = 0;
});
