import modelAssetUrl from '../assets/detector-v4-s_int8.onnx?url';
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import type { BubbleWorkerRequest, BubbleWorkerResponse } from './bubbleDetector.worker';
import { sortVisualReadingOrder } from './readingOrder';
import {
  createLightThumbnailDataUrl,
  orientCanvas,
  renderOriginalCanvas,
  renderPreviewCanvasAsync,
} from './encoders';
import type {
  BubbleDetectionStatus,
  BubbleZoomItem,
  DitherAlgo,
  OutputMode,
  ReadingOrientation,
} from './types';

export interface BubbleRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface BubbleDetection {
  classId: number;
  score: number;
  rect: BubbleRect;
}

export interface DetectedBubble {
  rect: BubbleRect;
  textRect: BubbleRect;
  confidence: number;
  medianGlyphHeightPx: number;
  renderedGlyphHeightPx: number;
  needsZoom: boolean;
  kind: 'bubble' | 'text';
}

export interface BubblePageResult {
  bubbles: DetectedBubble[];
  freeText: BubbleDetection[];
  inferenceMs: number;
}

const MODEL_INPUT_SIZE = 640;
const MODEL_FALLBACK_URL =
  'https://huggingface.co/ogkalu/comic-text-and-bubble-detector/resolve/main/detector-v4-s_int8.onnx';
const ORT_WASM_FALLBACK_URL =
  'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm';

const MODEL_IDB_NAME = 'xteink-bubble-model-cache';
const MODEL_IDB_STORE = 'models';
const MODEL_IDB_KEY = 'detector-v4-s_int8.onnx';

let workerInstance: Worker | null = null;
let sessionReady = false;
let initPromise: Promise<void> | null = null;
let customModelBytes: ArrayBuffer | null = null;
let lastErrorDetail = '';
let nextRequestId = 1;

const pending = new Map<
  number,
  { resolve: (res: BubbleWorkerResponse) => void; reject: (err: Error) => void }
>();

export function getBubbleErrorDetail(): string {
  return lastErrorDetail;
}

export function resetBubbleDetector(): void {
  sessionReady = false;
  initPromise = null;
  lastErrorDetail = '';
}

function isLikelyHtml(bytes: Uint8Array): boolean {
  let i = 0;
  while (
    i < bytes.length &&
    i < 32 &&
    (bytes[i] === 0x20 ||
      bytes[i] === 0x09 ||
      bytes[i] === 0x0a ||
      bytes[i] === 0x0d ||
      bytes[i] === 0xef ||
      bytes[i] === 0xbb ||
      bytes[i] === 0xbf)
  ) {
    i++;
  }
  return i < bytes.length && bytes[i] === 0x3c; // '<'
}

function isValidModelBuffer(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 1024) return false;
  const head = new Uint8Array(buf, 0, Math.min(32, buf.byteLength));
  return !isLikelyHtml(head);
}

function isValidWasmBuffer(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const head = new Uint8Array(buf, 0, 4);
  return head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d;
}

function openModelCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(MODEL_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MODEL_IDB_STORE)) {
        db.createObjectStore(MODEL_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

async function readCachedModel(): Promise<ArrayBuffer | null> {
  try {
    const db = await openModelCacheDb();
    return await new Promise<ArrayBuffer | null>((resolve) => {
      const tx = db.transaction(MODEL_IDB_STORE, 'readonly');
      const store = tx.objectStore(MODEL_IDB_STORE);
      const req = store.get(MODEL_IDB_KEY);
      req.onsuccess = () => {
        const value = req.result;
        db.close();
        if (value instanceof ArrayBuffer && isValidModelBuffer(value)) {
          resolve(value);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

async function writeCachedModel(buf: ArrayBuffer): Promise<void> {
  const copy = buf.slice(0);
  try {
    const db = await openModelCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(MODEL_IDB_STORE, 'readwrite');
      tx.objectStore(MODEL_IDB_STORE).put(copy, MODEL_IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Cache persistence is best-effort
  }
}

class ModelNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelNotFoundError';
  }
}

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./bubbleDetector.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (event: MessageEvent<BubbleWorkerResponse>) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      entry.resolve(msg);
    };
    workerInstance.onerror = (err) => {
      const error = new Error(err.message || 'ONNX bubble detector worker error');
      for (const [, entry] of pending) {
        entry.reject(error);
      }
      pending.clear();
      workerInstance = null;
      sessionReady = false;
      initPromise = null;
    };
  }
  return workerInstance;
}

function sendWorkerRequest(
  req: BubbleWorkerRequest,
  transfer: Transferable[]
): Promise<BubbleWorkerResponse> {
  const worker = getWorker();
  return new Promise<BubbleWorkerResponse>((resolve, reject) => {
    pending.set(req.id, { resolve, reject });
    worker.postMessage(req, transfer);
  });
}

function resolveCandidateUrl(raw: string): string {
  try {
    return new URL(raw, document.baseURI).toString();
  } catch {
    return raw;
  }
}

function isSameOriginUrl(url: string): boolean {
  try {
    return new URL(url, document.baseURI).origin === window.location.origin;
  } catch {
    return false;
  }
}

async function fetchBinaryCandidate(
  url: string,
  kind: 'model' | 'wasm'
): Promise<{ buffer?: ArrayBuffer; error?: string }> {
  const sameOrigin = isSameOriginUrl(url);
  try {
    const res = await fetch(url, {
      credentials: sameOrigin ? 'same-origin' : 'omit',
      mode: sameOrigin ? 'same-origin' : 'cors',
      cache: sameOrigin ? 'no-cache' : 'default',
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      return { error: `${url} → HTTP ${res.status}` };
    }
    if (ct.includes('text/html')) {
      return { error: `${url} → text/html` };
    }
    const buf = await res.arrayBuffer();
    if (kind === 'wasm') {
      if (!isValidWasmBuffer(buf)) {
        return { error: `${url} → invalid WASM header (${buf.byteLength} B)` };
      }
    } else if (!isValidModelBuffer(buf)) {
      return { error: `${url} → HTML or truncated (${buf.byteLength} B)` };
    }
    return { buffer: buf };
  } catch (err) {
    return { error: `${url} → ${err instanceof Error ? err.message : String(err)}` };
  }
}

async function loadModelBuffer(): Promise<ArrayBuffer> {
  if (customModelBytes) {
    return customModelBytes.slice(0);
  }

  const errors: string[] = [];
  const localCandidates = Array.from(
    new Set([
      resolveCandidateUrl(modelAssetUrl),
      resolveCandidateUrl('models/detector-v4-s_int8.onnx'),
    ])
  );

  for (const url of localCandidates) {
    const attempt = await fetchBinaryCandidate(url, 'model');
    if (attempt.buffer) return attempt.buffer;
    if (attempt.error) errors.push(attempt.error);
  }

  const cached = await readCachedModel();
  if (cached) {
    return cached;
  }

  const remoteAttempt = await fetchBinaryCandidate(MODEL_FALLBACK_URL, 'model');
  if (remoteAttempt.buffer) {
    void writeCachedModel(remoteAttempt.buffer);
    return remoteAttempt.buffer;
  }
  if (remoteAttempt.error) errors.push(remoteAttempt.error);

  throw new ModelNotFoundError(errors.join('; '));
}

async function loadWasmBuffer(): Promise<ArrayBuffer> {
  const errors: string[] = [];
  const candidates = Array.from(
    new Set([
      resolveCandidateUrl(ortWasmUrl),
      resolveCandidateUrl('ort/ort-wasm-simd-threaded.wasm'),
      ORT_WASM_FALLBACK_URL,
    ])
  );

  for (const url of candidates) {
    const attempt = await fetchBinaryCandidate(url, 'wasm');
    if (attempt.buffer) return attempt.buffer;
    if (attempt.error) errors.push(attempt.error);
  }

  throw new Error(`WASM load failed: ${errors.join('; ')}`);
}

async function ensureWorkerSession(): Promise<void> {
  if (sessionReady) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const [modelBuffer, wasmBuffer] = await Promise.all([loadModelBuffer(), loadWasmBuffer()]);
    const res = await sendWorkerRequest(
      {
        id: nextRequestId++,
        type: 'init',
        modelBuffer,
        wasmBuffer,
      },
      [modelBuffer, wasmBuffer]
    );
    if (!res.ok) {
      throw new Error(res.error);
    }
    sessionReady = true;
    lastErrorDetail = '';
  })().catch((err) => {
    sessionReady = false;
    initPromise = null;
    lastErrorDetail = err instanceof Error ? err.message : String(err);
    throw err;
  });

  return initPromise;
}

/**
 * Allows the user to manually supply detector-v4-s_int8.onnx if static asset loading is blocked.
 */
export async function loadCustomBubbleModelFile(file: File): Promise<void> {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(32, buf.byteLength));
  if (buf.byteLength < 1024 || isLikelyHtml(head)) {
    throw new Error('Selected file is not a valid ONNX model');
  }
  customModelBytes = buf;
  resetBubbleDetector();
  await ensureWorkerSession();
}

function rectWidth(r: BubbleRect): number {
  return r.right - r.left;
}

function rectHeight(r: BubbleRect): number {
  return r.bottom - r.top;
}

function rectArea(r: BubbleRect): number {
  return Math.max(0, rectWidth(r)) * Math.max(0, rectHeight(r));
}

function clampRect(r: BubbleRect, w: number, h: number): BubbleRect {
  const left = Math.max(0, Math.min(w - 1, Math.floor(r.left)));
  const top = Math.max(0, Math.min(h - 1, Math.floor(r.top)));
  const right = Math.max(left + 1, Math.min(w, Math.floor(r.right)));
  const bottom = Math.max(top + 1, Math.min(h, Math.floor(r.bottom)));
  return { left, top, right, bottom };
}

function padRect(r: BubbleRect, pad: number, w: number, h: number): BubbleRect {
  return clampRect(
    {
      left: r.left - pad,
      top: r.top - pad,
      right: r.right + pad,
      bottom: r.bottom + pad,
    },
    w,
    h
  );
}

function intersectionArea(a: BubbleRect, b: BubbleRect): number {
  const iw = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const ih = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return iw * ih;
}

function iou(a: BubbleRect, b: BubbleRect): number {
  const inter = intersectionArea(a, b);
  if (inter <= 0) return 0;
  const union = Math.max(1, rectArea(a) + rectArea(b) - inter);
  return inter / union;
}

function suppressNms(input: BubbleDetection[]): BubbleDetection[] {
  const sorted = [...input].sort((a, b) => b.score - a.score);
  const kept: BubbleDetection[] = [];
  for (const d of sorted) {
    if (kept.every((k) => k.classId !== d.classId || iou(k.rect, d.rect) < 0.55)) {
      kept.push(d);
    }
  }
  return kept;
}

function estimateGlyphHeight(
  ctx: CanvasRenderingContext2D,
  r0: BubbleRect,
  w: number,
  h: number
): number {
  const r = clampRect(r0, w, h);
  const rw = rectWidth(r);
  const rh = rectHeight(r);
  if (rw < 6 || rh < 6) {
    return Math.max(7, Math.min(rw, rh) * 0.45);
  }
  const data = ctx.getImageData(r.left, r.top, rw, rh).data;
  const lum = new Uint8Array(rw * rh);
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < rw * rh; i++) {
    const p = i * 4;
    const v = ((data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000) | 0;
    lum[i] = v;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const threshold = lo + (hi - lo) * 0.45;
  const rows = new Int32Array(rh);
  let maxRow = 0;
  for (let y = 0; y < rh; y++) {
    let cnt = 0;
    const rowOff = y * rw;
    for (let x = 0; x < rw; x++) {
      if (lum[rowOff + x] <= threshold) cnt++;
    }
    rows[y] = cnt;
    if (cnt > maxRow) maxRow = cnt;
  }
  const floor = Math.max(2, Math.floor(maxRow * 0.14));
  const bands: number[] = [];
  let start = -1;
  for (let y = 0; y < rh; y++) {
    if (rows[y] >= floor && start < 0) start = y;
    if ((rows[y] < floor || y === rh - 1) && start >= 0) {
      const end = rows[y] < floor ? y : y + 1;
      if (end - start >= 4) bands.push(end - start);
      start = -1;
    }
  }
  if (bands.length > 0) {
    bands.sort((a, b) => a - b);
    const med = bands[bands.length >> 1];
    return Math.max(7, Math.min(48, med));
  }
  return Math.max(8, Math.min(32, Math.min(rw, rh) * 0.45));
}

function makeBubble(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  box: BubbleRect,
  text: BubbleRect,
  score: number,
  kind: 'bubble' | 'text',
  deviceWidth: number,
  deviceHeight: number,
  orientation: ReadingOrientation,
  minReadableGlyphPx: number
): DetectedBubble {
  const glyph = estimateGlyphHeight(ctx, text, w, h);
  const fit =
    orientation === 'Landscape'
      ? Math.min(deviceWidth / h, deviceHeight / w)
      : Math.min(deviceWidth / w, deviceHeight / h);
  const rendered = glyph * fit;
  return {
    rect: box,
    textRect: text,
    confidence: score,
    medianGlyphHeightPx: glyph,
    renderedGlyphHeightPx: rendered,
    needsZoom: rendered < minReadableGlyphPx,
    kind,
  };
}

/**
 * Runs offline ONNX detection (classes: 0=bubble, 1=inner text, 2=free text/SFX).
 * Fetches model & WASM on the main thread so session cookies/proxies always apply.
 */
export async function detectBubblesInCanvas(
  canvas: HTMLCanvasElement,
  deviceWidth: number,
  deviceHeight: number,
  minReadableGlyphPx = 11,
  includeFreeText = true,
  orientation: ReadingOrientation = 'Portrait',
  rtl = false
): Promise<BubblePageResult> {
  const origW = canvas.width;
  const origH = canvas.height;
  if (origW < 16 || origH < 16) {
    return { bubbles: [], freeText: [], inferenceMs: 0 };
  }

  await ensureWorkerSession();

  // Letterbox instead of stretching: preserve the panel's aspect ratio for the model.
  const scale = Math.min(MODEL_INPUT_SIZE / origW, MODEL_INPUT_SIZE / origH);
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));
  const padX = (MODEL_INPUT_SIZE - targetW) / 2;
  const padY = (MODEL_INPUT_SIZE - targetH) / 2;

  const scaled = document.createElement('canvas');
  scaled.width = MODEL_INPUT_SIZE;
  scaled.height = MODEL_INPUT_SIZE;
  const sCtx = scaled.getContext('2d', { willReadFrequently: true })!;
  sCtx.fillStyle = '#ffffff';
  sCtx.fillRect(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE);
  sCtx.drawImage(canvas, padX, padY, targetW, targetH);
  const img = sCtx.getImageData(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE).data;

  const plane = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
  const chw = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    const p = i * 4;
    chw[i] = img[p] / 255;
    chw[plane + i] = img[p + 1] / 255;
    chw[2 * plane + i] = img[p + 2] / 255;
  }

  const response = await sendWorkerRequest(
    {
      id: nextRequestId++,
      type: 'detect',
      chwBuffer: chw.buffer,
      // Ask the model for coordinates in the 640×640 letterboxed input space.
      origW: MODEL_INPUT_SIZE,
      origH: MODEL_INPUT_SIZE,
    },
    [chw.buffer]
  );

  if (!response.ok) {
    lastErrorDetail = response.error;
    throw new Error(response.error);
  }

  const labels = response.labels ?? [];
  const boxes = response.boxes ?? new Float32Array(0);
  const scores = response.scores ?? new Float32Array(0);
  const inferenceMs = response.inferenceMs ?? 0;

  const count = Math.min(scores.length, labels.length, Math.floor(boxes.length / 4));
  const rawFound: BubbleDetection[] = [];
  for (let i = 0; i < count; i++) {
    const label = labels[i];
    const score = scores[i];
    if (!Number.isFinite(score) || score < 0.30 || label < 0 || label > 2) continue;
    const x1 = boxes[i * 4];
    const y1 = boxes[i * 4 + 1];
    const x2 = boxes[i * 4 + 2];
    const y2 = boxes[i * 4 + 3];
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    // Map detections from the letterboxed model image back to source-panel coordinates.
    const rect = clampRect(
      {
        left: (x1 - padX) / scale,
        top: (y1 - padY) / scale,
        right: (x2 - padX) / scale,
        bottom: (y2 - padY) / scale,
      },
      origW,
      origH
    );
    if (rectWidth(rect) >= 12 && rectHeight(rect) >= 12) {
      rawFound.push({ classId: label, score, rect });
    }
  }

  const raw = suppressNms(rawFound);
  const bubbles = raw.filter((d) => d.classId === 0 && d.score >= 0.35);
  const textBoxes = raw.filter((d) => d.classId === 1);
  const freeText = raw.filter((d) => d.classId === 2 && d.score >= 0.50);

  const assigned = new Map<number, BubbleDetection[]>();
  const assignedSet = new Set<BubbleDetection>();
  for (const t of textBoxes) {
    let bestIdx = -1;
    let bestOverlap = 0;
    const tArea = Math.max(1, rectArea(t.rect));
    for (let i = 0; i < bubbles.length; i++) {
      const overlap = intersectionArea(t.rect, bubbles[i].rect) / tArea;
      if (overlap >= 0.30 && overlap > bestOverlap) {
        bestOverlap = overlap;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const list = assigned.get(bestIdx) ?? [];
      list.push(t);
      assigned.set(bestIdx, list);
      assignedSet.add(t);
    }
  }

  const srcCtx = canvas.getContext('2d', { willReadFrequently: true })!;
  const foundBubbles: DetectedBubble[] = [];
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    const inner = assigned.get(i) ?? [];
    if (inner.length === 0 && b.score < 0.60) continue;
    let tr: BubbleRect = b.rect;
    if (inner.length > 0) {
      const q = padRect(
        {
          left: Math.min(...inner.map((x) => x.rect.left)),
          top: Math.min(...inner.map((x) => x.rect.top)),
          right: Math.max(...inner.map((x) => x.rect.right)),
          bottom: Math.max(...inner.map((x) => x.rect.bottom)),
        },
        10,
        origW,
        origH
      );
      tr = {
        left: Math.max(b.rect.left, q.left),
        top: Math.max(b.rect.top, q.top),
        right: Math.min(b.rect.right, q.right),
        bottom: Math.min(b.rect.bottom, q.bottom),
      };
    }
    foundBubbles.push(
      makeBubble(
        srcCtx,
        origW,
        origH,
        b.rect,
        tr,
        b.score,
        'bubble',
        deviceWidth,
        deviceHeight,
        orientation,
        minReadableGlyphPx
      )
    );
  }

  const orphanText: DetectedBubble[] = [];
  for (const t of textBoxes) {
    if (assignedSet.has(t) || t.score < 0.55) continue;
    const r = padRect(t.rect, 14, origW, origH);
    orphanText.push(
      makeBubble(
        srcCtx,
        origW,
        origH,
        r,
        t.rect,
        t.score,
        'text',
        deviceWidth,
        deviceHeight,
        orientation,
        minReadableGlyphPx
      )
    );
  }

  const all = sortVisualReadingOrder(
    [...foundBubbles, ...orphanText],
    (item) => item.rect,
    rtl
  );

  const dedupFreeText = includeFreeText
    ? freeText.filter((f) => {
        const fArea = Math.max(1, rectArea(f.rect));
        return all.every((b) => intersectionArea(f.rect, b.textRect) / fArea < 0.6);
      })
    : [];

  return {
    bubbles: all,
    freeText: dedupFreeText,
    inferenceMs,
  };
}

function cropRectToCanvas(canvas: HTMLCanvasElement, r: BubbleRect): HTMLCanvasElement | null {
  const clamped = clampRect(r, canvas.width, canvas.height);
  const w = clamped.right - clamped.left;
  const h = clamped.bottom - clamped.top;
  if (w < 2 || h < 2) return null;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(canvas, clamped.left, clamped.top, w, h, 0, 0, w, h);
  return out;
}

/**
 * Composes an enlarged bubble/text pop-out callout on top of a semi-transparent faded panel
 * in the reader's upright viewport, then rotates to match the target e-ink screen orientation.
 */
function composeBubbleOverlayCanvas(
  panel: HTMLCanvasElement,
  rect: BubbleRect,
  deviceWidth: number,
  deviceHeight: number,
  orientation: ReadingOrientation,
  flipClockwise: boolean,
  medianGlyphHeightPx?: number
): HTMLCanvasElement | null {
  const clamped = clampRect(rect, panel.width, panel.height);
  const cropW = clamped.right - clamped.left;
  const cropH = clamped.bottom - clamped.top;
  if (cropW < 2 || cropH < 2) return null;

  const isLandscape = orientation === 'Landscape';
  const readW = isLandscape ? deviceHeight : deviceWidth;
  const readH = isLandscape ? deviceWidth : deviceHeight;
  const shortSide = Math.min(readW, readH);

  const out = document.createElement('canvas');
  out.width = readW;
  out.height = readH;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, readW, readH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1) Draw the full panel faded (semi-transparent over white) as spatial context
  const panelFitScale = Math.min(
    readW / Math.max(1, panel.width),
    readH / Math.max(1, panel.height)
  );
  const panelDrawW = panel.width * panelFitScale;
  const panelDrawH = panel.height * panelFitScale;
  const panelX = (readW - panelDrawW) / 2;
  const panelY = (readH - panelDrawH) / 2;

  ctx.save();
  ctx.globalAlpha = 0.36;
  ctx.drawImage(panel, panelX, panelY, panelDrawW, panelDrawH);
  ctx.restore();

  // 2) Compute callout frame dimensions and readable zoom scale
  const margin = Math.max(10, Math.round(shortSide * 0.025));
  const frameOuter = Math.max(3, Math.round(shortSide * 0.0085));
  const frameInner = Math.max(3, Math.round(shortSide * 0.0085));
  const frameTotal = frameOuter + frameInner;

  let maxImgW = Math.max(60, Math.round(readW * 0.76) - frameTotal * 2);
  let maxImgH = Math.max(60, Math.round(readH * 0.88) - frameTotal * 2);
  let maxFitScale = Math.min(maxImgW / cropW, maxImgH / cropH);
  if (maxFitScale < panelFitScale * 1.25) {
    maxImgW = Math.max(60, readW - margin * 2 - frameTotal * 2);
    maxImgH = Math.max(60, readH - margin * 2 - frameTotal * 2);
    maxFitScale = Math.min(maxImgW / cropW, maxImgH / cropH);
  }

  const minZoomScale = panelFitScale * 1.65;
  const targetGlyphScale =
    medianGlyphHeightPx && medianGlyphHeightPx > 0
      ? 21 / Math.max(4, medianGlyphHeightPx)
      : maxFitScale;
  const zoomScale = Math.min(maxFitScale, Math.max(minZoomScale, targetGlyphScale));

  const imgW = Math.max(1, Math.round(cropW * zoomScale));
  const imgH = Math.max(1, Math.round(cropH * zoomScale));
  const outerW = imgW + frameTotal * 2;
  const outerH = imgH + frameTotal * 2;

  // 3) Anchor callout over the bubble's original location on the faded panel
  const origCx = panelX + ((clamped.left + clamped.right) / 2) * panelFitScale;
  const origCy = panelY + ((clamped.top + clamped.bottom) / 2) * panelFitScale;
  const outerLeft = Math.round(
    Math.max(margin, Math.min(readW - outerW - margin, origCx - outerW / 2))
  );
  const outerTop = Math.round(
    Math.max(margin, Math.min(readH - outerH - margin, origCy - outerH / 2))
  );

  // 4) Draw crisp drop shadow + dark outer frame + white inner mat + enlarged bubble crop
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
  ctx.shadowBlur = Math.max(6, Math.round(shortSide * 0.025));
  ctx.shadowOffsetX = Math.max(2, Math.round(shortSide * 0.006));
  ctx.shadowOffsetY = Math.max(2, Math.round(shortSide * 0.008));
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(outerLeft, outerTop, outerW, outerH);
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(
    outerLeft + frameOuter,
    outerTop + frameOuter,
    outerW - frameOuter * 2,
    outerH - frameOuter * 2
  );

  ctx.drawImage(
    panel,
    clamped.left,
    clamped.top,
    cropW,
    cropH,
    outerLeft + frameTotal,
    outerTop + frameTotal,
    imgW,
    imgH
  );

  return orientCanvas(out, orientation, flipClockwise);
}

async function buildZoomItem(
  panel: HTMLCanvasElement,
  target: ZoomTargetSpec,
  deviceWidth: number,
  deviceHeight: number,
  mode: OutputMode,
  dither: DitherAlgo,
  orientation: ReadingOrientation,
  flipClockwise: boolean
): Promise<BubbleZoomItem | null> {
  const thumbCrop = cropRectToCanvas(panel, target.rect);
  const overlay = composeBubbleOverlayCanvas(
    panel,
    target.rect,
    deviceWidth,
    deviceHeight,
    orientation,
    flipClockwise,
    target.medianGlyphHeightPx
  );
  if (!thumbCrop || !overlay) return null;

  // Overlay is already oriented to deviceWidth x deviceHeight
  const origCanvas = renderOriginalCanvas(
    overlay,
    deviceWidth,
    deviceHeight,
    'Fit / white margins',
    1,
    0,
    0,
    'Portrait',
    flipClockwise
  );
  const zoomed = await renderPreviewCanvasAsync(
    overlay,
    deviceWidth,
    deviceHeight,
    mode,
    dither,
    'Fit / white margins',
    1,
    0,
    0,
    'Portrait',
    flipClockwise
  );
  return {
    thumb: createLightThumbnailDataUrl(thumbCrop, orientation, flipClockwise),
    preview: zoomed.toDataURL('image/png'),
    originalPreview: origCanvas.toDataURL('image/png'),
    kind: target.kind,
    renderedPx: target.renderedPx,
  };
}

export interface TextZoomDetectionResult {
  items: BubbleZoomItem[];
  status: BubbleDetectionStatus;
  errorDetail?: string;
}

interface ZoomTargetSpec {
  rect: BubbleRect;
  kind: 'bubble' | 'text';
  renderedPx?: number;
  medianGlyphHeightPx?: number;
}

function selectZoomTargets(
  panel: HTMLCanvasElement,
  analysis: BubblePageResult,
  rtl = false
): ZoomTargetSpec[] {
  const candidates: { target: ZoomTargetSpec; orderRect: BubbleRect }[] = [];
  const bubbleCandidates = analysis.bubbles.filter(
    (item) => item.kind === 'bubble' && item.needsZoom
  );
  for (const item of bubbleCandidates.slice(0, 10)) {
    // Prefer the full speech bubble contour when it isn't overly padded by a long tail.
    const useFullBubble = rectArea(item.rect) <= rectArea(item.textRect) * 2.6;
    const rect = useFullBubble
      ? item.rect
      : padRect(item.textRect, 14, panel.width, panel.height);
    candidates.push({
      orderRect: item.rect,
      target: {
        rect,
        kind: 'bubble',
        renderedPx: Math.round(item.renderedGlyphHeightPx * 10) / 10,
        medianGlyphHeightPx: item.medianGlyphHeightPx,
      },
    });
  }

  // Orphan inner-text detections and free-text/SFX share one limit of 3 extra views.
  const textCandidates: { target: ZoomTargetSpec; orderRect: BubbleRect }[] = [];
  for (const item of analysis.bubbles.filter((b) => b.kind === 'text' && b.needsZoom)) {
    textCandidates.push({
      orderRect: item.rect,
      target: {
        rect: item.rect,
        kind: 'text',
        renderedPx: Math.round(item.renderedGlyphHeightPx * 10) / 10,
        medianGlyphHeightPx: item.medianGlyphHeightPx,
      },
    });
  }
  for (const item of analysis.freeText) {
    textCandidates.push({
      orderRect: item.rect,
      target: { rect: padRect(item.rect, 10, panel.width, panel.height), kind: 'text' },
    });
  }
  candidates.push(...sortVisualReadingOrder(textCandidates, (candidate) => candidate.orderRect, rtl).slice(0, 3));

  return sortVisualReadingOrder(candidates, (candidate) => candidate.orderRect, rtl)
    .slice(0, 13)
    .map((candidate) => candidate.target);
}

export interface TextZoomCanvasesResult {
  canvases: HTMLCanvasElement[];
  status: BubbleDetectionStatus;
  errorDetail?: string;
}

export async function extractBubbleZoomCanvases(
  panel: HTMLCanvasElement,
  deviceWidth: number,
  deviceHeight: number,
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true,
  rtl = false
): Promise<TextZoomCanvasesResult> {
  try {
    const analysis = await detectBubblesInCanvas(
      panel,
      deviceWidth,
      deviceHeight,
      11,
      true,
      orientation,
      rtl
    );
    const targets = selectZoomTargets(panel, analysis, rtl);
    const canvases: HTMLCanvasElement[] = [];
    for (const target of targets) {
      const overlay = composeBubbleOverlayCanvas(
        panel,
        target.rect,
        deviceWidth,
        deviceHeight,
        orientation,
        flipClockwise,
        target.medianGlyphHeightPx
      );
      if (overlay) canvases.push(overlay);
    }
    return { canvases, status: 'ready' };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    lastErrorDetail = detail;
    if (err instanceof ModelNotFoundError) {
      return { canvases: [], status: 'missing', errorDetail: detail };
    }
    return { canvases: [], status: 'error', errorDetail: detail };
  }
}

export async function detectTextZoomsFromCanvas(
  panel: HTMLCanvasElement,
  deviceWidth: number,
  deviceHeight: number,
  mode: OutputMode = '1-bit XTC',
  dither: DitherAlgo = 'Stucki',
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true,
  rtl = false
): Promise<TextZoomDetectionResult> {
  try {
    const analysis = await detectBubblesInCanvas(
      panel,
      deviceWidth,
      deviceHeight,
      11,
      true,
      orientation,
      rtl
    );
    const items: BubbleZoomItem[] = [];
    for (const target of selectZoomTargets(panel, analysis, rtl)) {
      const built = await buildZoomItem(
        panel,
        target,
        deviceWidth,
        deviceHeight,
        mode,
        dither,
        orientation,
        flipClockwise
      );
      if (built) items.push(built);
    }
    return { items, status: 'ready' };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    lastErrorDetail = detail;
    if (err instanceof ModelNotFoundError) {
      return { items: [], status: 'missing', errorDetail: detail };
    }
    return { items: [], status: 'error', errorDetail: detail };
  }
}
