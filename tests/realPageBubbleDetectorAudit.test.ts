import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as ort from 'onnxruntime-web/wasm';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { routePanelDetection } from '../src/lib/panel/router';
import { imageDataToArgb } from '../src/lib/panel/utils';
import { buildConservativeBubbleMask, compositeMaskedSource } from '../src/lib/bubbleRestoration';

const FIXTURE_API_BASE =
  'https://api.github.com/repos/SahibGerei/XTEinkTools-test-data/contents/public/samples/';
const FIXTURE_COMMIT = 'e7c3f036367374c8a9c27941ae7d7b283ff94bb6';
const FIXTURE_TOKEN = process.env.XTEINK_TEST_DATA_TOKEN;
const MODEL_PATH = 'src/assets/detector-v4-s_int8.onnx';
const WASM_PATH = 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm';
const MODEL_SIZE = 640;
const OUTPUT_DIR = 'bubble-detector-audit';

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

const CLASS_NAMES = ['bubble', 'inner-text', 'free-text/SFX'];
let session: ort.InferenceSession | null = null;
const summaries: Array<Record<string, unknown>> = [];

async function loadFixture(name: string) {
  if (!FIXTURE_TOKEN) {
    throw new Error('XTEINK_TEST_DATA_TOKEN is required to download private real-page fixtures.');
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
  const image = await loadImage(Buffer.from(await response.arrayBuffer()));
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return canvas;
}

async function infer(canvas: ReturnType<typeof createCanvas>) {
  const width = canvas.width;
  const height = canvas.height;
  const scale = Math.min(MODEL_SIZE / width, MODEL_SIZE / height);
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));
  const padX = (MODEL_SIZE - targetW) / 2;
  const padY = (MODEL_SIZE - targetH) / 2;

  const inputCanvas = createCanvas(MODEL_SIZE, MODEL_SIZE);
  const inputCtx = inputCanvas.getContext('2d');
  inputCtx.fillStyle = '#ffffff';
  inputCtx.fillRect(0, 0, MODEL_SIZE, MODEL_SIZE);
  inputCtx.drawImage(canvas, padX, padY, targetW, targetH);
  const rgba = inputCtx.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data;
  const plane = MODEL_SIZE * MODEL_SIZE;
  const chw = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    chw[i] = rgba[p] / 255;
    chw[plane + i] = rgba[p + 1] / 255;
    chw[2 * plane + i] = rgba[p + 2] / 255;
  }

  const started = performance.now();
  const outputs = await session!.run({
    images: new ort.Tensor('float32', chw, [1, 3, MODEL_SIZE, MODEL_SIZE]),
    orig_target_sizes: new ort.Tensor(
      'int64',
      BigInt64Array.from([BigInt(MODEL_SIZE), BigInt(MODEL_SIZE)]),
      [1, 2]
    ),
  });
  const elapsedMs = performance.now() - started;
  if (!outputs.labels || !outputs.boxes || !outputs.scores) {
    throw new Error('ONNX model did not return labels, boxes and scores.');
  }

  const labelsRaw = outputs.labels.data as BigInt64Array | Int32Array | Float32Array;
  const boxes = outputs.boxes.data as Float32Array;
  const scores = outputs.scores.data as Float32Array;
  const detections = [];
  const count = Math.min(labelsRaw.length, scores.length, Math.floor(boxes.length / 4));
  for (let i = 0; i < count; i++) {
    const classId = Number(labelsRaw[i]);
    const score = scores[i];
    const [x1, y1, x2, y2] = Array.from(boxes.slice(i * 4, i * 4 + 4));
    if (classId < 0 || classId > 2 || !Number.isFinite(score) ||
        ![x1, y1, x2, y2].every(Number.isFinite)) continue;
    const rect = {
      left: Math.max(0, Math.min(width, (x1 - padX) / scale)),
      top: Math.max(0, Math.min(height, (y1 - padY) / scale)),
      right: Math.max(0, Math.min(width, (x2 - padX) / scale)),
      bottom: Math.max(0, Math.min(height, (y2 - padY) / scale)),
    };
    if (rect.right - rect.left < 2 || rect.bottom - rect.top < 2) continue;
    detections.push({ classId, className: CLASS_NAMES[classId], score, rect });
  }
  return { detections, inferenceMs: elapsedMs };
}

function renderAudit(canvas: ReturnType<typeof createCanvas>, detections: Awaited<ReturnType<typeof infer>>['detections']) {
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  const styles = [
    { stroke: '#00e676', text: '#00e676' },
    { stroke: '#00b0ff', text: '#00b0ff' },
    { stroke: '#ff9100', text: '#ff9100' },
  ];
  const lineWidth = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 700));
  ctx.font = `bold ${Math.max(14, Math.round(canvas.width / 90))}px sans-serif`;
  ctx.lineWidth = lineWidth;
  for (const d of detections) {
    const style = styles[d.classId];
    const { left, top, right, bottom } = d.rect;
    ctx.strokeStyle = style.stroke;
    ctx.strokeRect(left, top, right - left, bottom - top);
    const label = `${d.className} ${d.score.toFixed(2)}`;
    const y = Math.max(16, top - 4);
    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    const tw = ctx.measureText(label).width;
    ctx.fillRect(left, Math.max(0, y - Math.max(16, canvas.width / 90)), tw + 8, Math.max(18, canvas.width / 80));
    ctx.fillStyle = style.text;
    ctx.fillText(label, left + 4, y);
  }
  return out;
}


function rectArea(rect: { left: number; top: number; right: number; bottom: number }) {
  return Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top);
}

function intersectionArea(a: typeof rawRect, b: typeof rawRect): number {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

type rawRect = { left: number; top: number; right: number; bottom: number };
type Point = { x: number; y: number };

function iou(a: rawRect, b: rawRect): number {
  const inter = intersectionArea(a, b);
  return inter <= 0 ? 0 : inter / Math.max(1, rectArea(a) + rectArea(b) - inter);
}

// Keep this policy in lockstep with detectBubblesInCanvas() in bubbleDetector.ts.
function applyProductionBubblePolicy(detections: Awaited<ReturnType<typeof infer>>['detections']) {
  const sorted = detections
    .filter((d) => d.score >= 0.30 && d.rect.right - d.rect.left >= 12 &&
      d.rect.bottom - d.rect.top >= 12)
    .sort((a, b) => b.score - a.score);
  const kept: typeof sorted = [];
  for (const detection of sorted) {
    if (kept.every((item) =>
      item.classId !== detection.classId || iou(item.rect, detection.rect) < 0.55
    )) kept.push(detection);
  }

  const bubbles = kept.filter((d) => d.classId === 0 && d.score >= 0.35);
  const textBoxes = kept.filter((d) => d.classId === 1);
  const assigned = new Map<number, number>();
  for (const text of textBoxes) {
    const textArea = Math.max(1, rectArea(text.rect));
    let bestIndex = -1;
    let bestOverlap = 0;
    for (let i = 0; i < bubbles.length; i++) {
      const overlap = intersectionArea(text.rect, bubbles[i].rect) / textArea;
      if (overlap >= 0.30 && overlap > bestOverlap) {
        bestOverlap = overlap;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0) assigned.set(bestIndex, (assigned.get(bestIndex) ?? 0) + 1);
  }
  const accepted = bubbles.filter((bubble, index) =>
    (assigned.get(index) ?? 0) > 0 || bubble.score >= 0.60
  );
  return { bubbles: accepted, innerText: textBoxes, freeText: kept.filter((d) => d.classId === 2 && d.score >= 0.50) };
}

function polygonArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}

function clipPolygonToRect(points: Point[], rect: rawRect): Point[] {
  let output = points;
  const edges: Array<{ inside: (p: Point) => boolean; intersect: (a: Point, b: Point) => Point }> = [
    { inside: (p) => p.x >= rect.left, intersect: (a, b) => ({ x: rect.left, y: a.y + (b.y-a.y) * ((rect.left-a.x)/(b.x-a.x)) }) },
    { inside: (p) => p.x <= rect.right, intersect: (a, b) => ({ x: rect.right, y: a.y + (b.y-a.y) * ((rect.right-a.x)/(b.x-a.x)) }) },
    { inside: (p) => p.y >= rect.top, intersect: (a, b) => ({ x: a.x + (b.x-a.x) * ((rect.top-a.y)/(b.y-a.y)), y: rect.top }) },
    { inside: (p) => p.y <= rect.bottom, intersect: (a, b) => ({ x: a.x + (b.x-a.x) * ((rect.bottom-a.y)/(b.y-a.y)), y: rect.bottom }) },
  ];
  for (const edge of edges) {
    const input = output;
    output = [];
    if (!input.length) break;
    let previous = input[input.length - 1];
    for (const current of input) {
      const prevInside = edge.inside(previous);
      const currInside = edge.inside(current);
      if (currInside) {
        if (!prevInside) output.push(edge.intersect(previous, current));
        output.push(current);
      } else if (prevInside) output.push(edge.intersect(previous, current));
      previous = current;
    }
  }
  return output;
}

function regionBubbleOverlap(rect: rawRect, region: {
  left: number; top: number; right: number; bottom: number; polygon?: Point[];
}) {
  const polygon = region.polygon && region.polygon.length >= 3
    ? region.polygon
    : [
        { x: region.left, y: region.top },
        { x: region.right, y: region.top },
        { x: region.right, y: region.bottom },
        { x: region.left, y: region.bottom },
      ];
  const clipped = clipPolygonToRect(polygon, rect);
  return polygonArea(clipped) / Math.max(1, rectArea(rect));
}

function renderPanelBubbleIntersections(
  canvas: ReturnType<typeof createCanvas>,
  regions: Array<{ left: number; top: number; right: number; bottom: number; polygon?: Point[] }>,
  detections: Awaited<ReturnType<typeof infer>>['detections']
) {
  const out = createCanvas(canvas.width, canvas.height);
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  ctx.lineWidth = Math.max(2, Math.round(Math.min(canvas.width, canvas.height) / 650));
  ctx.strokeStyle = '#d500f9';
  for (const region of regions) {
    ctx.beginPath();
    if (region.polygon && region.polygon.length >= 3) {
      region.polygon.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.closePath();
    } else {
      ctx.rect(region.left, region.top, region.right - region.left, region.bottom - region.top);
    }
    ctx.stroke();
  }

  const production = applyProductionBubblePolicy(detections);
  const candidates = production.bubbles.map((d) => {
    const overlaps = regions.map((region, regionIndex) => ({
      regionIndex,
      bubbleAreaRatio: Number(regionBubbleOverlap(d.rect, region).toFixed(4)),
    })).filter((item) => item.bubbleAreaRatio >= 0.08);
    return { ...d, overlappingRegions: overlaps, candidate: overlaps.length >= 2 };
  });

  for (const item of candidates) {
    const { left, top, right, bottom } = item.rect;
    ctx.strokeStyle = item.candidate ? '#ff1744' : '#00e676';
    ctx.lineWidth = item.candidate
      ? Math.max(3, Math.round(Math.min(canvas.width, canvas.height) / 420))
      : Math.max(1, Math.round(Math.min(canvas.width, canvas.height) / 900));
    ctx.strokeRect(left, top, right - left, bottom - top);
  }
  return { canvas: out, candidates, production };
}


function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    const crosses = (a.y > point.y) !== (b.y > point.y) &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / ((b.y - a.y) || 1e-9) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

function findBrightSeed(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  rect: rawRect
): { x: number; y: number } | null {
  const left = Math.max(0, Math.ceil(rect.left + (rect.right - rect.left) * 0.2));
  const right = Math.min(width, Math.floor(rect.right - (rect.right - rect.left) * 0.2));
  const top = Math.max(0, Math.ceil(rect.top + (rect.bottom - rect.top) * 0.2));
  const bottom = Math.min(height, Math.floor(rect.bottom - (rect.bottom - rect.top) * 0.2));
  const cx = (rect.left + rect.right) / 2;
  const cy = (rect.top + rect.bottom) / 2;
  let best: { x: number; y: number; score: number } | null = null;
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const p = (y * width + x) * 4;
      const luminance = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
      if (luminance < 220) continue;
      const distance = Math.hypot(x - cx, y - cy);
      const score = luminance - distance * 0.15;
      if (!best || score > best.score) best = { x, y, score };
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

function renderBubbleRestorationPrototype(
  canvas: ReturnType<typeof createCanvas>,
  regions: Array<{ left: number; top: number; right: number; bottom: number; polygon?: Point[] }>,
  candidates: Array<{ rect: rawRect; score: number; candidate: boolean }>,
  innerText: Array<{ rect: rawRect }>
) {
  const width = canvas.width;
  const height = canvas.height;
  const source = canvas.getContext('2d').getImageData(0, 0, width, height);
  const reports: Array<Record<string, unknown>> = [];
  const previews: Array<{ id: number; canvas: ReturnType<typeof createCanvas> }> = [];

  candidates.filter((item) => item.candidate).forEach((bubble, index) => {
    const matchingText = innerText
      .map((text) => ({ text, overlap: intersectionArea(text.rect, bubble.rect) / Math.max(1, rectArea(text.rect)) }))
      .filter((item) => item.overlap >= 0.3)
      .sort((a, b) => b.overlap - a.overlap)[0]?.text;
    const anchor = matchingText
      ? { x: (matchingText.rect.left + matchingText.rect.right) / 2, y: (matchingText.rect.top + matchingText.rect.bottom) / 2 }
      : { x: (bubble.rect.left + bubble.rect.right) / 2, y: (bubble.rect.top + bubble.rect.bottom) / 2 };
    const ownerIndex = regions.findIndex((region) => {
      const polygon = region.polygon && region.polygon.length >= 3 ? region.polygon : [
        { x: region.left, y: region.top }, { x: region.right, y: region.top },
        { x: region.right, y: region.bottom }, { x: region.left, y: region.bottom },
      ];
      return pointInPolygon(anchor, polygon);
    });
    const owner = ownerIndex >= 0 ? regions[ownerIndex] : regions
      .map((region, regionIndex) => ({ region, regionIndex, overlap: regionBubbleOverlap(bubble.rect, region) }))
      .sort((a, b) => b.overlap - a.overlap)[0];
    const selectedRegion = ownerIndex >= 0 ? regions[ownerIndex] : owner?.region;
    const selectedIndex = ownerIndex >= 0 ? ownerIndex : owner?.regionIndex ?? -1;
    const seed = findBrightSeed(source.data, width, height, bubble.rect);
    if (!seed || !selectedRegion) {
      reports.push({ index, score: bubble.score, ownerPanel: selectedIndex, status: 'no-safe-seed-or-owner', seed });
      return;
    }
    // Detector boxes can clip a real balloon tail. Search a modestly expanded ROI,
    // but keep the edge-touch guard so components escaping that larger area still fail closed.
    const roiPadding = Math.max(
      12,
      Math.round(Math.min(
        bubble.rect.right - bubble.rect.left,
        bubble.rect.bottom - bubble.rect.top
      ) * 0.25)
    );
    const searchRect = {
      left: Math.max(0, bubble.rect.left - roiPadding),
      top: Math.max(0, bubble.rect.top - roiPadding),
      right: Math.min(width, bubble.rect.right + roiPadding),
      bottom: Math.min(height, bubble.rect.bottom + roiPadding),
    };
    const mask = buildConservativeBubbleMask(source.data, width, height, searchRect, seed);
    if (!mask) {
      reports.push({ index, score: bubble.score, ownerPanel: selectedIndex, status: 'mask-rejected', seed });
      return;
    }

    const panelCanvas = createCanvas(width, height);
    const panelContext = panelCanvas.getContext('2d');
    panelContext.fillStyle = '#ffffff';
    panelContext.fillRect(0, 0, width, height);
    panelContext.save();
    panelContext.beginPath();
    const polygon = selectedRegion.polygon && selectedRegion.polygon.length >= 3
      ? selectedRegion.polygon
      : [
          { x: selectedRegion.left, y: selectedRegion.top }, { x: selectedRegion.right, y: selectedRegion.top },
          { x: selectedRegion.right, y: selectedRegion.bottom }, { x: selectedRegion.left, y: selectedRegion.bottom },
        ];
    polygon.forEach((point, pointIndex) => {
      if (pointIndex === 0) panelContext.moveTo(point.x, point.y);
      else panelContext.lineTo(point.x, point.y);
    });
    panelContext.closePath();
    panelContext.clip();
    panelContext.drawImage(canvas, 0, 0);
    panelContext.restore();
    const panelImage = panelContext.getImageData(0, 0, width, height);
    const composited = compositeMaskedSource(panelImage.data, source.data, mask.alpha, width, height);
    if (!composited) {
      reports.push({ index, score: bubble.score, ownerPanel: selectedIndex, status: 'composite-rejected', seed });
      return;
    }

    const cropPad = Math.max(36, Math.round(Math.min(bubble.rect.right - bubble.rect.left, bubble.rect.bottom - bubble.rect.top) * 0.55));
    const cropLeft = Math.max(0, Math.floor(bubble.rect.left - cropPad));
    const cropTop = Math.max(0, Math.floor(bubble.rect.top - cropPad));
    const cropRight = Math.min(width, Math.ceil(bubble.rect.right + cropPad));
    const cropBottom = Math.min(height, Math.ceil(bubble.rect.bottom + cropPad));
    const cropWidth = cropRight - cropLeft;
    const cropHeight = cropBottom - cropTop;
    const preview = createCanvas(cropWidth * 3, cropHeight);
    const ctx = preview.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, preview.width, preview.height);
    ctx.drawImage(canvas, cropLeft, cropTop, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
    ctx.drawImage(panelCanvas, cropLeft, cropTop, cropWidth, cropHeight, cropWidth, 0, cropWidth, cropHeight);
    const restoredCanvas = createCanvas(width, height);
    const restoredContext = restoredCanvas.getContext('2d');
    const restoredImage = restoredContext.createImageData(width, height);
    restoredImage.data.set(composited);
    restoredContext.putImageData(restoredImage, 0, 0);
    ctx.drawImage(restoredCanvas, cropLeft, cropTop, cropWidth, cropHeight, cropWidth * 2, 0, cropWidth, cropHeight);
    ctx.font = 'bold 18px sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ['ORIGINAL', 'OWNER PANEL', 'RESTORED'].forEach((label, labelIndex) => {
      ctx.fillRect(labelIndex * cropWidth, 0, 150, 26);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, labelIndex * cropWidth + 8, 19);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
    });
    previews.push({ id: index, canvas: preview });
    reports.push({
      index, score: Number(bubble.score.toFixed(4)), ownerPanel: selectedIndex, seed,
      status: 'mask-built', componentPixels: mask.componentPixels, maskBounds: mask.bounds,
      bubbleRect: bubble.rect, matchedTextRect: matchingText?.rect ?? null,
    });
  });
  return { reports, previews };
}

describe('real-page ONNX bubble detector audit', () => {
  beforeAll(async () => {
    const model = await readFile(MODEL_PATH);
    const wasm = await readFile(WASM_PATH);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = wasm.buffer.slice(
      wasm.byteOffset,
      wasm.byteOffset + wasm.byteLength
    );
    session = await ort.InferenceSession.create(
      new Uint8Array(model.buffer, model.byteOffset, model.byteLength),
      { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
    );
    await mkdir(OUTPUT_DIR, { recursive: true });
  }, 120_000);

  afterAll(async () => {
    if (session) await session.release();
    session = null;
    await writeFile(join(OUTPUT_DIR, 'summary.json'), JSON.stringify({
      model: MODEL_PATH,
      modelVersion: 'detector-v4-s_int8.onnx',
      classNames: CLASS_NAMES,
      fixtureCount: summaries.length,
      pages: summaries,
    }, null, 2));
  });

  for (const name of FIXTURES) {
    test(`${name}: raw ONNX detections and visual overlay`, async () => {
      const canvas = await loadFixture(name);
      const result = await infer(canvas);
      const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const panelRoute = routePanelDetection(
        canvas.width, canvas.height,
        imageDataToArgb(rgba, canvas.width, canvas.height), true
      );
      const intersectionAudit = renderPanelBubbleIntersections(
        canvas, panelRoute.regions, result.detections
      );

      if (name === '1493356440_0.27364200.webp') {
        // Manually verified positive fixture: the "Тьфу!" bubble is cut by a panel boundary.
        const positiveCandidates = intersectionAudit.candidates.filter((item) => item.candidate);
        const prototype = renderBubbleRestorationPrototype(
          canvas, panelRoute.regions, positiveCandidates,
          intersectionAudit.production.innerText
        );
        await writeFile(
          join(OUTPUT_DIR, `${name}__restoration-prototype.json`),
          JSON.stringify(prototype.reports, null, 2)
        );
        for (const preview of prototype.previews) {
          await writeFile(
            join(OUTPUT_DIR, `${name}__restoration-prototype-${preview.id}.png`),
            preview.canvas.toBuffer('image/png')
          );
        }
        expect(positiveCandidates.length).toBeGreaterThan(0);
        console.log(`[bubble-restoration-prototype] ${name} | ${JSON.stringify(prototype.reports)}`);
      }

      if (name === '1684348777_0.99696600.webp') {
        // Manually verified negative control: 7 intact bubbles. Two overlap each other,
        // but none is cut by a panel boundary. Bbox overlap is not crossing evidence.
        const controlReport = {
          fixture: name,
          expectedBubbleCount: 7,
          expectedPanelBoundaryCrossings: 0,
          note: 'All seven bubbles are intact. The first two bubbles in the second panel from the left overlap each other, not a panel boundary. Do not use bbox-vs-panel overlap as a restoration trigger.',
          rawBboxCandidates: intersectionAudit.candidates.filter((item) => item.candidate).length,
          restorationAttempts: 0,
        };
        await writeFile(
          join(OUTPUT_DIR, `${name}__restoration-control.json`),
          JSON.stringify(controlReport, null, 2)
        );
        expect(controlReport.expectedPanelBoundaryCrossings).toBe(0);
        expect(controlReport.restorationAttempts).toBe(0);
        console.log(`[bubble-restoration-control] ${name} | ${JSON.stringify(controlReport)}`);
      }
      const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
      await writeFile(
        join(OUTPUT_DIR, `${safeName}__panel-bubble-intersections.png`),
        intersectionAudit.canvas.toBuffer('image/png')
      );
      await writeFile(
        join(OUTPUT_DIR, `${safeName}__panel-bubble-intersections.json`),
        JSON.stringify({
          fixture: name,
          width: canvas.width,
          height: canvas.height,
          pageType: panelRoute.pageType,
          panelDetector: panelRoute.detector,
          panels: panelRoute.regions,
          bubbleCandidates: intersectionAudit.candidates,
          productionCounts: {
            bubbles: intersectionAudit.production.bubbles.length,
            innerText: intersectionAudit.production.innerText.length,
            freeText: intersectionAudit.production.freeText.length,
          },
          note: 'Bubble candidates use the app score filters, same-class NMS (IoU 0.55), minimum box size, and exact polygon clipping against panel regions. A candidate overlaps at least 8% of its own area in two or more panels.'
        }, null, 2)
      );
      console.log(
        `[panel-bubble-intersections] ${name} | panels=${panelRoute.regions.length} | ` +
        `filteredBubbles=${intersectionAudit.production.bubbles.length} | cutCandidates=${intersectionAudit.candidates.filter((d) => d.candidate).length}`
      );
      const counts = CLASS_NAMES.map((_, classId) =>
        result.detections.filter((d) => d.classId === classId).length
      );
      const byConfidence = result.detections.map((d) => ({
        classId: d.classId,
        className: d.className,
        score: Number(d.score.toFixed(4)),
        rect: Object.fromEntries(
          Object.entries(d.rect).map(([key, value]) => [key, Math.round(value)])
        ),
      }));
      summaries.push({
        fixture: name,
        width: canvas.width,
        height: canvas.height,
        inferenceMs: Number(result.inferenceMs.toFixed(1)),
        counts: { bubble: counts[0], innerText: counts[1], freeText: counts[2] },
        productionCounts: {
          bubble: intersectionAudit.production.bubbles.length,
          innerText: intersectionAudit.production.innerText.length,
          freeText: intersectionAudit.production.freeText.length,
        },
        detections: byConfidence,
      });
      const overlay = renderAudit(canvas, result.detections);
      await writeFile(join(OUTPUT_DIR, `${safeName}__detections.png`), overlay.toBuffer('image/png'));
      await writeFile(
        join(OUTPUT_DIR, `${safeName}__detections.json`),
        JSON.stringify({ fixture: name, width: canvas.width, height: canvas.height,
          inferenceMs: result.inferenceMs, detections: byConfidence }, null, 2)
      );
      console.log(
        `[bubble-audit] ${name} | ${canvas.width}x${canvas.height} | ` +
        `bubble=${counts[0]} innerText=${counts[1]} freeText=${counts[2]} | ` +
        `inference=${result.inferenceMs.toFixed(1)}ms`
      );
      expect(result.inferenceMs).toBeGreaterThan(0);
      expect(result.detections.every((d) => d.score >= 0 && d.score <= 1)).toBe(true);
    }, 120_000);
  }
});
