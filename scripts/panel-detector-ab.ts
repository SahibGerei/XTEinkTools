import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { routePanelDetection as baselineRoute } from '../baseline/src/lib/panel/router';
import { imageDataToArgb as baselineToArgb } from '../baseline/src/lib/panel/utils';
import { routePanelDetection as experimentalRoute } from '../experimental/src/lib/panel/router';
import { imageDataToArgb as experimentalToArgb } from '../experimental/src/lib/panel/utils';

const API_BASE =
  'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/';
const FIXTURE_COMMIT = 'e7c3f036367374c8a9c27941ae7d7b283ff94bb6';
const TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;
const OUT = 'panel-detector-ab-audit';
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

async function loadFixture(name: string) {
  if (!TOKEN) throw new Error('XTEINK_TEST_DATA_TOKEN is missing.');
  const response = await fetch(
    API_BASE + encodeURIComponent(name) + `?ref=${FIXTURE_COMMIT}`,
    {
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        Accept: 'application/vnd.github.raw',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    }
  );
  if (!response.ok) throw new Error(`Fixture download failed: ${name} (HTTP ${response.status})`);
  const image = await loadImage(Buffer.from(await response.arrayBuffer()));
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const rgba = ctx.getImageData(0, 0, image.width, image.height).data;
  return { canvas, width: image.width, height: image.height, rgba };
}

function drawOverlay(source: ReturnType<typeof createCanvas>, regions: any[], label: string, stroke: string) {
  const canvas = createCanvas(source.width, source.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0);
  ctx.strokeStyle = stroke;
  ctx.fillStyle = stroke;
  ctx.lineWidth = Math.max(2, Math.round(Math.min(source.width, source.height) / 500));
  ctx.font = `bold ${Math.max(14, Math.round(source.width / 35))}px sans-serif`;
  regions.forEach((r, i) => {
    ctx.strokeRect(r.left, r.top, r.right - r.left, r.bottom - r.top);
    ctx.fillText(String(i + 1), r.left + 4, r.top + Math.max(14, Math.round(source.width / 35)));
  });
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillRect(4, 4, Math.min(source.width - 8, 230), 28);
  ctx.fillStyle = '#111111';
  ctx.fillText(label, 10, 24);
  return canvas;
}

function compact(result: ReturnType<typeof baselineRoute>, width: number, height: number) {
  return {
    pageType: result.pageType,
    detector: result.detector,
    count: result.regions.length,
    regions: result.regions.map((r) => ({
      left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      normalized: {
        left: Number((r.left / width).toFixed(5)),
        top: Number((r.top / height).toFixed(5)),
        right: Number((r.right / width).toFixed(5)),
        bottom: Number((r.bottom / height).toFixed(5)),
      },
      ...(r.polygon ? { polygon: r.polygon } : {}),
    })),
  };
}

await mkdir(OUT, { recursive: true });
const pages: any[] = [];
for (const name of FIXTURES) {
  const fixture = await loadFixture(name);
  const baseline = baselineRoute(
    fixture.width, fixture.height,
    baselineToArgb(fixture.rgba, fixture.width, fixture.height), true
  );
  const experimental = experimentalRoute(
    fixture.width, fixture.height,
    experimentalToArgb(fixture.rgba, fixture.width, fixture.height), true
  );
  const base = compact(baseline, fixture.width, fixture.height);
  const exp = compact(experimental, fixture.width, fixture.height);
  const safe = name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const baseOverlay = drawOverlay(fixture.canvas, baseline.regions, `BASELINE: ${base.count}`, '#0066ff');
  const expOverlay = drawOverlay(fixture.canvas, experimental.regions, `EXPERIMENT: ${exp.count}`, '#ff2d55');
  await writeFile(join(OUT, `${safe}__baseline.png`), baseOverlay.toBuffer('image/png'));
  await writeFile(join(OUT, `${safe}__experiment.png`), expOverlay.toBuffer('image/png'));
  pages.push({
    fixture: name,
    width: fixture.width,
    height: fixture.height,
    countDelta: exp.count - base.count,
    samePageType: baseline.pageType === experimental.pageType,
    sameDetector: baseline.detector === experimental.detector,
    baseline: base,
    experimental: exp,
  });
  console.log(
    `[panel-ab] ${name}: baseline=${base.count} (${base.detector}), ` +
    `experiment=${exp.count} (${exp.detector}), delta=${exp.count - base.count}`
  );
}

const report = {
  baselineRef: 'f629bf369e616ef65eea81887ce48767e84c7569',
  experimentalRef: 'c34c7e8905bf7fdc92663676b4df3b51b66d7ec0',
  fixtureRepo: 'SahibGerei/XTEinkTools-test-data',
  fixtureCommit: FIXTURE_COMMIT,
  fixtureCount: pages.length,
  summary: {
    pagesWithFewerExperimentalRegions: pages.filter((p) => p.countDelta < 0).length,
    pagesWithMoreExperimentalRegions: pages.filter((p) => p.countDelta > 0).length,
    pagesWithSameRegionCount: pages.filter((p) => p.countDelta === 0).length,
    totalBaselineRegions: pages.reduce((n, p) => n + p.baseline.count, 0),
    totalExperimentalRegions: pages.reduce((n, p) => n + p.experimental.count, 0),
  },
  pages,
};
await writeFile(join(OUT, 'comparison.json'), JSON.stringify(report, null, 2));
console.log('[panel-ab-summary] ' + JSON.stringify(report.summary));
