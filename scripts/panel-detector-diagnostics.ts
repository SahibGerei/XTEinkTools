import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadImage } from '@napi-rs/canvas';
import { routePanelDetection as baseRoute, detectJunctionTopology as baseJunction } from '../baseline/src/lib/panel/router';
import { imageDataToArgb as baseToArgb } from '../baseline/src/lib/panel/utils';
import { detectRowLocal as baseRow, hasConfirmedFullWidthGutters as baseGutters } from '../baseline/src/lib/panel/rowLocal';
import { detectTopologyContact as baseTopology } from '../baseline/src/lib/panel/topologyContact';
import { detectHybridTopology as baseHybrid } from '../baseline/src/lib/panel/hybridTopology';
import { detectLocalZone as baseLocal } from '../baseline/src/lib/panel/localZone';
import { detectThreeBand as baseThree, detectFullWidthReadingBands as baseFull } from '../baseline/src/lib/panel/threeBand';
import { screenRatioHorizontalFallback as baseRatio } from '../baseline/src/lib/panel/screenRatioFallback';
import { assessQuality as baseQuality } from '../baseline/src/lib/panel/qualityEvaluator';
import { routePanelDetection as expRoute, detectJunctionTopology as expJunction } from '../experimental/src/lib/panel/router';
import { imageDataToArgb as expToArgb } from '../experimental/src/lib/panel/utils';
import { detectRowLocal as expRow, hasConfirmedFullWidthGutters as expGutters } from '../experimental/src/lib/panel/rowLocal';
import { detectTopologyContact as expTopology } from '../experimental/src/lib/panel/topologyContact';
import { detectHybridTopology as expHybrid } from '../experimental/src/lib/panel/hybridTopology';
import { detectLocalZone as expLocal } from '../experimental/src/lib/panel/localZone';
import { detectThreeBand as expThree, detectFullWidthReadingBands as expFull } from '../experimental/src/lib/panel/threeBand';
import { screenRatioHorizontalFallback as expRatio } from '../experimental/src/lib/panel/screenRatioFallback';
import { assessQuality as expQuality } from '../experimental/src/lib/panel/qualityEvaluator';

const NAME = '1493356440_0.27364200.webp';
const TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;
const URL = 'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/' + encodeURIComponent(NAME) + '?ref=e7c3f036367374c8a9c27941ae7d7b283ff94bb6';

async function main() {
  if (!TOKEN) throw new Error('XTEINK_TEST_DATA_TOKEN is missing.');
  const response = await fetch(URL, { headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github.raw', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (!response.ok) throw new Error(`Fixture download failed: HTTP ${response.status}`);
  const image = await loadImage(Buffer.from(await response.arrayBuffer()));
  const rgba = createImageData(image.width, image.height);
  const canvas = new OffscreenCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, image.width, image.height).data;
  const report: any = { fixture: NAME, width: image.width, height: image.height, variants: {} };

  for (const [label, toArgb, route, row, gutters, topology, hybrid, local, three, full, junction, ratio, quality] of [
    ['baseline', baseToArgb, baseRoute, baseRow, baseGutters, baseTopology, baseHybrid, baseLocal, baseThree, baseFull, baseJunction, baseRatio, baseQuality],
    ['experiment', expToArgb, expRoute, expRow, expGutters, expTopology, expHybrid, expLocal, expThree, expFull, expJunction, expRatio, expQuality],
  ] as const) {
    const argb = toArgb(data, image.width, image.height);
    const assess = (regions: any[] | null) => regions === null ? null : ({ count: regions.length, quality: quality(image.width, image.height, argb, regions), regions });
    const rowResult = row(image.width, image.height, argb, true);
    const topologyResult = topology(image.width, image.height, argb, true);
    const hybridResult = hybrid(image.width, image.height, argb, true);
    const localResult = local(image.width, image.height, argb, true);
    const threeResult = three(image.width, image.height, argb, true);
    const fullResult = full(image.width, image.height, argb);
    const junctionResult = junction(image.width, image.height, argb, true);
    const ratioResult = ratio(image.width, image.height, 800, 480, argb);
    const routed = route(image.width, image.height, argb, true);
    report.variants[label] = {
      route: { pageType: routed.pageType, detector: routed.detector, ...assess(routed.regions) },
      rowLocal: assess(rowResult),
      rowLocalConfirmedFullWidthGutters: rowResult ? gutters(image.width, image.height, argb, rowResult) : false,
      topologyContact: assess(topologyResult),
      hybridTopology: assess(hybridResult),
      localZone: assess(localResult),
      threeBand: assess(threeResult),
      fullWidthBands: assess(fullResult),
      recursiveJunction: assess(junctionResult),
      screenRatioFallback: assess(ratioResult),
    };
  }
  await mkdir('panel-detector-ab-diagnostics', { recursive: true });
  await writeFile(join('panel-detector-ab-diagnostics', '1493356440-diagnostics.json'), JSON.stringify(report, null, 2));
  console.log('[panel-diagnostics] ' + JSON.stringify(Object.fromEntries(Object.entries(report.variants).map(([k,v]: any) => [k, {pageType:v.route.pageType, detector:v.route.detector, candidates:Object.fromEntries(['rowLocal','topologyContact','hybridTopology','localZone','threeBand','fullWidthBands','recursiveJunction'].map(n => [n, v[n] ? {count:v[n].count, accepted:v[n].quality.accepted, reasons:v[n].quality.reasons, score:v[n].quality.score} : null]))}] ))));
}

function createImageData(width: number, height: number) { return { width, height }; }
await main();
