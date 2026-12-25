import { describe, expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { routePanelDetection } from '../src/lib/panel/router';
import { assessQuality } from '../src/lib/panel/qualityEvaluator';
import { imageDataToArgb } from '../src/lib/panel/utils';
import {
  auditRegionsOnOriginal,
  mapRegionsToOriginal,
  createVirtualFrameCanvas,
} from '../src/lib/panel/virtualFrameExperiment';

const API = 'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/';
const FIXTURE_COMMIT = 'e7c3f036367374c8a9c27941ae7d7b283ff94bb6';
const TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;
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
const OUT = 'virtual-frame-abc-audit';

async function loadFixture(name: string) {
  if (!TOKEN) throw new Error('XTEINK_TEST_DATA_TOKEN is required for private fixtures');
  const response = await fetch(API + encodeURIComponent(name) + `?ref=${FIXTURE_COMMIT}`, {
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github.raw',
      'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!response.ok) throw new Error(`Fixture download failed: ${name} (HTTP ${response.status})`);
  const image = await loadImage(Buffer.from(await response.arrayBuffer()));
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const rgba = ctx.getImageData(0, 0, image.width, image.height).data;
  return { width: image.width, height: image.height, canvas, rgba };
}

function drawRegions(canvas: ReturnType<typeof createCanvas>, regions: Array<{
  left: number; top: number; right: number; bottom: number;
  polygon?: Array<{x:number;y:number}>
}>, color: string) {
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 650));
  regions.forEach((r, i) => {
    ctx.beginPath();
    if (r.polygon && r.polygon.length >= 3) {
      r.polygon.forEach((p, j) => j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath();
    } else ctx.rect(r.left, r.top, r.right-r.left, r.bottom-r.top);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `bold ${Math.max(14, Math.round(canvas.width / 80))}px sans-serif`;
    ctx.fillText(String(i + 1), r.left + 8, r.top + Math.max(18, canvas.width / 80));
  });
  return out;
}

function compactQuality(width: number, height: number, pixels: Uint32Array, regions: any[]) {
  const q = assessQuality(width, height, pixels, regions);
  return {
    score: Number(q.score.toFixed(4)), accepted: q.accepted,
    coverage: Number(q.coverage.toFixed(4)),
    boundaryContinuity: Number(q.boundaryContinuity.toFixed(4)),
    readability: Number(q.readability.toFixed(4)),
    uncoveredContent: Number(q.uncoveredContent.toFixed(4)),
    reasons: q.reasons,
  };
}

describe('real-page virtual-frame A/B/C comparison (diagnostic only)', () => {
  test('compares A=current, B=virtual frame, C=virtual frame plus original-only audit', async () => {
    await mkdir(OUT, { recursive: true });
    const reports: Array<Record<string, unknown>> = [];
    for (const name of FIXTURES) {
      const page = await loadFixture(name);
      const { width, height, rgba, canvas } = page;
      const original = imageDataToArgb(rgba, width, height);

      // A: current production route, untouched page.
      const a = routePanelDetection(width, height, original, true);

      // B: same router on a padded copy; map all geometry back to source coordinates.
      const frame = createVirtualFrameCanvas(width, height, original, {
        padding: 24, frameThickness: 2,
      });
      const bRaw = routePanelDetection(frame.width, frame.height, frame.pixels, true);
      const bRegions = mapRegionsToOriginal(bRaw.regions, frame);

      // C: same B geometry, but all edge evidence is audited against original pixels only.
      // This is intentionally diagnostic: it does not yet reject or restore any panel/bubble.
      const cAudit = auditRegionsOnOriginal(width, height, original, bRegions);
      const cSummary = cAudit.map((entry) => ({
        regionIndex: entry.regionIndex,
        supportedInternalEdges: entry.supportedInternalEdges,
        weakInternalEdges: entry.weakInternalEdges,
        meanInternalSupport: Number(entry.meanInternalSupport.toFixed(4)),
        edges: entry.edges.map((edge) => ({
          edgeIndex: edge.edgeIndex, status: edge.status,
          support: Number(edge.support.toFixed(4)),
          longestRun: Number(edge.longestRun.toFixed(4)),
        })),
      }));

      const aImage = drawRegions(canvas, a.regions, '#ff3d00');
      const bImage = drawRegions(canvas, bRegions, '#00b0ff');
      const cImage = drawRegions(canvas, bRegions, '#00c853');
      const safe = name.replace(/[^a-zA-Z0-9._-]/g, '_');
      await writeFile(join(OUT, `${safe}__A-current.png`), aImage.toBuffer('image/png'));
      await writeFile(join(OUT, `${safe}__B-virtual-frame.png`), bImage.toBuffer('image/png'));
      await writeFile(join(OUT, `${safe}__C-original-audit.png`), cImage.toBuffer('image/png'));

      const report = {
        fixture: name, width, height,
        A: { route: a.detector, pageType: a.pageType, count: a.regions.length,
          regions: a.regions, quality: compactQuality(width, height, original, a.regions) },
        B: { route: bRaw.detector, pageType: bRaw.pageType, rawCount: bRaw.regions.length,
          count: bRegions.length, regions: bRegions,
          quality: compactQuality(width, height, original, bRegions) },
        C: { sameGeometryAsB: true, audit: cSummary,
          supportedInternalEdges: cAudit.reduce((n, r) => n + r.supportedInternalEdges, 0),
          weakInternalEdges: cAudit.reduce((n, r) => n + r.weakInternalEdges, 0) },
        delta: { panelCount: bRegions.length - a.regions.length,
          geometryChanged: JSON.stringify(a.regions) !== JSON.stringify(bRegions) },
      };
      reports.push(report);
      console.log(`[virtual-frame-abc] ${name} | ${JSON.stringify({
        A: report.A, B: report.B, C: report.C, delta: report.delta,
      })}`);
    }
    await writeFile(join(OUT, 'summary.json'), JSON.stringify({
      fixtureCommit: FIXTURE_COMMIT,
      method: 'A=current route; B=route on virtual frame then map; C=B plus original-pixel boundary audit (diagnostic only)',
      reports,
    }, null, 2));
    expect(reports).toHaveLength(FIXTURES.length);
  }, 900_000);
});
