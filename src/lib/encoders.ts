import SparkMD5 from 'spark-md5';
import { runDitherWorker } from './ditherClient';
import type { DitherAlgo, OutputMode, ReadingOrientation, ScaleMode } from './types';

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

export function orientCanvas(
  src: HTMLCanvasElement,
  orientation: ReadingOrientation,
  clockwise: boolean
): HTMLCanvasElement {
  if (orientation !== 'Landscape') return src;
  const out = makeCanvas(src.height, src.width);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.save();
  if (clockwise) {
    ctx.translate(out.width, 0);
    ctx.rotate(Math.PI / 2);
  } else {
    ctx.translate(0, out.height);
    ctx.rotate(-Math.PI / 2);
  }
  ctx.drawImage(src, 0, 0);
  ctx.restore();
  return out;
}

export function prepareCanvas(
  src: HTMLCanvasElement,
  outW: number,
  outH: number,
  scale: ScaleMode,
  zoom = 1,
  panX = 0,
  panY = 0
): HTMLCanvasElement {
  const out = makeCanvas(outW, outH);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const clampedZoom = Math.min(4, Math.max(0.5, zoom));
  if (scale === 'Stretch') {
    const w = outW * clampedZoom;
    const h = outH * clampedZoom;
    const left = (outW - w) / 2 + panX;
    const top = (outH - h) / 2 + panY;
    ctx.drawImage(src, left, top, w, h);
    return out;
  }

  const baseFactor =
    scale === 'Fill / crop'
      ? Math.max(outW / src.width, outH / src.height)
      : Math.min(outW / src.width, outH / src.height);
  const factor = baseFactor * clampedZoom;
  const w = src.width * factor;
  const h = src.height * factor;
  const left = (outW - w) / 2 + panX;
  const top = (outH - h) / 2 + panY;
  ctx.drawImage(src, left, top, w, h);
  return out;
}

export function imageDataToGray(data: Uint8ClampedArray, count: number): Int32Array {
  const gray = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    gray[i] = ((data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000) | 0;
  }
  return gray;
}

export function diffuse(
  a: Int32Array,
  w: number,
  h: number,
  levels: number,
  algo: DitherAlgo
): void {
  if (algo === 'None') return;

  let dx: number[];
  let dy: number[];
  let weights: number[];
  let denom: number;

  if (algo === 'Atkinson') {
    dx = [1, 2, -1, 0, 1, 0];
    dy = [0, 0, 1, 1, 1, 2];
    weights = [1, 1, 1, 1, 1, 1];
    denom = 8;
  } else if (algo === 'Floyd-Steinberg') {
    dx = [1, -1, 0, 1];
    dy = [0, 1, 1, 1];
    weights = [7, 3, 5, 1];
    denom = 16;
  } else {
    // Stucki (12 taps, sum = 42)
    dx = [1, 2, -2, -1, 0, 1, 2, -2, -1, 0, 1, 2];
    dy = [0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2];
    weights = [8, 4, 2, 4, 8, 4, 2, 1, 2, 4, 2, 1];
    denom = 42;
  }

  const maxLevel = levels - 1;
  const kLen = dx.length;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let old = a[i];
      if (old < 0) old = 0;
      else if (old > 255) old = 255;
      const q = ((old * maxLevel + 127) / 255) | 0;
      const newV = ((q * 255) / maxLevel) | 0;
      const err = old - newV;
      a[i] = newV;
      for (let k = 0; k < kLen; k++) {
        const nx = x + dx[k];
        const ny = y + dy[k];
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          const ni = ny * w + nx;
          let nv = a[ni] + (((err * weights[k]) / denom) | 0);
          if (nv < 0) nv = 0;
          else if (nv > 255) nv = 255;
          a[ni] = nv;
        }
      }
    }
  }
}

export function renderPreviewCanvas(
  page: HTMLCanvasElement,
  outW: number,
  outH: number,
  mode: OutputMode,
  dither: DitherAlgo,
  scale: ScaleMode,
  zoom = 1,
  panX = 0,
  panY = 0,
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true
): HTMLCanvasElement {
  const oriented = orientCanvas(page, orientation, flipClockwise);
  const prepared = prepareCanvas(oriented, outW, outH, scale, zoom, panX, panY);
  const ctx = prepared.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, outW, outH);
  const count = outW * outH;
  const gray = imageDataToGray(img.data, count);
  const is2 = mode.startsWith('2');
  if (dither !== 'None') {
    diffuse(gray, outW, outH, is2 ? 4 : 2, dither);
  }
  const out = img.data;
  for (let i = 0; i < count; i++) {
    const g = gray[i];
    const value = is2
      ? g < 42
        ? 0
        : g < 127
          ? 85
          : g < 212
            ? 170
            : 255
      : g >= 128
        ? 255
        : 0;
    const p = i * 4;
    out[p] = value;
    out[p + 1] = value;
    out[p + 2] = value;
    out[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return prepared;
}

export function renderOriginalCanvas(
  page: HTMLCanvasElement,
  outW: number,
  outH: number,
  scale: ScaleMode,
  zoom = 1,
  panX = 0,
  panY = 0,
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true
): HTMLCanvasElement {
  const oriented = orientCanvas(page, orientation, flipClockwise);
  return prepareCanvas(oriented, outW, outH, scale, zoom, panX, panY);
}

export async function renderPreviewCanvasAsync(
  page: HTMLCanvasElement,
  outW: number,
  outH: number,
  mode: OutputMode,
  dither: DitherAlgo,
  scale: ScaleMode,
  zoom = 1,
  panX = 0,
  panY = 0,
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true
): Promise<HTMLCanvasElement> {
  const oriented = orientCanvas(page, orientation, flipClockwise);
  const prepared = prepareCanvas(oriented, outW, outH, scale, zoom, panX, panY);
  const ctx = prepared.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, outW, outH);
  const workerOut = await runDitherWorker(img, mode, dither);
  if (workerOut) {
    ctx.putImageData(workerOut, 0, 0);
    return prepared;
  }
  // Fallback if Worker unavailable
  const count = outW * outH;
  const gray = imageDataToGray(img.data, count);
  const is2 = mode.startsWith('2');
  if (dither !== 'None') {
    diffuse(gray, outW, outH, is2 ? 4 : 2, dither);
  }
  const out = img.data;
  for (let i = 0; i < count; i++) {
    const g = gray[i];
    const value = is2
      ? g < 42
        ? 0
        : g < 127
          ? 85
          : g < 212
            ? 170
            : 255
      : g >= 128
        ? 255
        : 0;
    const p = i * 4;
    out[p] = value;
    out[p + 1] = value;
    out[p + 2] = value;
    out[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return prepared;
}

export function createThumbnailDataUrl(
  canvas: HTMLCanvasElement,
  width = 72,
  height = 120
): string {
  const thumb = makeCanvas(width, height);
  const ctx = thumb.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(canvas, 0, 0, width, height);
  return thumb.toDataURL('image/jpeg', 0.82);
}

/**
 * Lightweight aspect-fit thumbnail without heavy dithering so large archives open instantly.
 */
export function createLightThumbnailDataUrl(
  src: HTMLCanvasElement,
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true,
  width = 72,
  height = 120
): string {
  const oriented = orientCanvas(src, orientation, flipClockwise);
  const thumb = makeCanvas(width, height);
  const ctx = thumb.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const factor = Math.min(width / Math.max(1, oriented.width), height / Math.max(1, oriented.height));
  const dw = oriented.width * factor;
  const dh = oriented.height * factor;
  ctx.drawImage(oriented, (width - dw) / 2, (height - dh) / 2, dw, dh);
  return thumb.toDataURL('image/jpeg', 0.72);
}

function md5First8Bytes(bytes: Uint8Array): Uint8Array {
  const spark = new SparkMD5.ArrayBuffer();
  spark.append(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  const hex = spark.end();
  const out = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function encodePageBlob(
  bitmap: HTMLCanvasElement,
  outW: number,
  outH: number,
  mode: OutputMode,
  dither: DitherAlgo
): Uint8Array {
  const is2 = mode.startsWith('2');
  const ctx = bitmap.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, outW, outH);
  const gray = imageDataToGray(img.data, outW * outH);
  if (dither !== 'None') {
    diffuse(gray, outW, outH, is2 ? 4 : 2, dither);
  }

  let data: Uint8Array;
  if (!is2) {
    data = new Uint8Array(Math.ceil((outW * outH) / 8));
    for (let i = 0; i < gray.length; i++) {
      if (gray[i] >= 128) {
        data[i >> 3] |= 1 << (7 - (i & 7));
      }
    }
  } else {
    const colBytes = Math.ceil(outH / 8);
    const planeSize = colBytes * outW;
    const p0 = new Uint8Array(planeSize);
    const p1 = new Uint8Array(planeSize);
    for (let x = 0; x < outW; x++) {
      const col = outW - 1 - x;
      const colOffset = col * colBytes;
      for (let y = 0; y < outH; y++) {
        const g = gray[y * outW + x];
        const v = g < 42 ? 3 : g < 127 ? 2 : g < 212 ? 1 : 0;
        const idx = colOffset + (y >> 3);
        const bit = 1 << (7 - (y & 7));
        if (v & 1) p0[idx] |= bit;
        if (v & 2) p1[idx] |= bit;
      }
    }
    data = new Uint8Array(planeSize * 2);
    data.set(p0, 0);
    data.set(p1, planeSize);
  }

  const md5 = md5First8Bytes(data);
  const blob = new Uint8Array(22 + data.length);
  const view = new DataView(blob.buffer);
  blob[0] = 0x58; // 'X'
  blob[1] = 0x54; // 'T'
  blob[2] = is2 ? 0x48 : 0x47; // 'H' or 'G'
  blob[3] = 0;
  view.setUint16(4, outW, true);
  view.setUint16(6, outH, true);
  blob[8] = 0;
  blob[9] = 0;
  view.setUint32(10, data.length, true);
  blob.set(md5, 14);
  blob.set(data, 22);
  return blob;
}

export function writeBookBytes(
  pages: HTMLCanvasElement[],
  outW: number,
  outH: number,
  mode: OutputMode,
  dither: DitherAlgo,
  scale: ScaleMode,
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true,
  keepCoverPortrait = true
): Uint8Array {
  if (pages.length === 0) {
    throw new Error('No pages to encode');
  }
  const blobs = pages.map((page, index) => {
    const pageOrientation = index === 0 && keepCoverPortrait ? 'Portrait' : orientation;
    const oriented = orientCanvas(page, pageOrientation, flipClockwise);
    const prepared = prepareCanvas(oriented, outW, outH, scale);
    return encodePageBlob(prepared, outW, outH, mode, dither);
  });

  const indexOffset = 56 + 256;
  const dataOffset = indexOffset + blobs.length * 16;
  let totalDataSize = 0;
  for (const b of blobs) totalDataSize += b.length;

  const out = new Uint8Array(dataOffset + totalDataSize);
  const view = new DataView(out.buffer);
  const is2 = mode.startsWith('2');

  // Header (56 bytes LE)
  out[0] = 0x58; // 'X'
  out[1] = 0x54; // 'T'
  out[2] = 0x43; // 'C'
  out[3] = is2 ? 0x48 : 0x00; // 'H' or 0
  view.setUint16(4, 1, true);
  view.setUint16(6, blobs.length, true);
  out[8] = 0;
  out[9] = 1;
  out[10] = 0;
  out[11] = 0;
  view.setUint32(12, 1, true);
  view.setBigUint64(16, BigInt(56), true);
  view.setBigUint64(24, BigInt(indexOffset), true);
  view.setBigUint64(32, BigInt(dataOffset), true);
  view.setBigUint64(40, BigInt(0), true);
  view.setBigUint64(48, BigInt(56), true);

  // Metadata (256 bytes at offset 56)
  const title = new TextEncoder().encode('XTEink Web');
  out.set(title, 56);
  view.setUint32(56 + 240, Math.floor(Date.now() / 1000), true);
  view.setUint16(56 + 244, 0, true);
  view.setUint16(56 + 246, 0, true);

  // Index & blobs
  let rel = dataOffset;
  let idxPos = indexOffset;
  for (const blob of blobs) {
    const bv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    const w = bv.getUint16(4, true);
    const h = bv.getUint16(6, true);
    view.setBigUint64(idxPos, BigInt(rel), true);
    view.setUint32(idxPos + 8, blob.length, true);
    view.setUint16(idxPos + 12, w, true);
    view.setUint16(idxPos + 14, h, true);
    idxPos += 16;

    out.set(blob, rel);
    rel += blob.length;
  }

  return out;
}

function packPageBlobFromValues(
  values: Int32Array | Uint8ClampedArray,
  stride: number,
  outW: number,
  outH: number,
  mode: OutputMode
): Uint8Array {
  const is2 = mode.startsWith('2');
  const count = outW * outH;
  let data: Uint8Array;
  if (!is2) {
    data = new Uint8Array(Math.ceil(count / 8));
    for (let i = 0; i < count; i++) {
      if (values[i * stride] >= 128) {
        data[i >> 3] |= 1 << (7 - (i & 7));
      }
    }
  } else {
    const colBytes = Math.ceil(outH / 8);
    const planeSize = colBytes * outW;
    const p0 = new Uint8Array(planeSize);
    const p1 = new Uint8Array(planeSize);
    for (let x = 0; x < outW; x++) {
      const col = outW - 1 - x;
      const colOffset = col * colBytes;
      for (let y = 0; y < outH; y++) {
        const g = values[(y * outW + x) * stride];
        const v = g < 42 ? 3 : g < 127 ? 2 : g < 212 ? 1 : 0;
        const idx = colOffset + (y >> 3);
        const bit = 1 << (7 - (y & 7));
        if (v & 1) p0[idx] |= bit;
        if (v & 2) p1[idx] |= bit;
      }
    }
    data = new Uint8Array(planeSize * 2);
    data.set(p0, 0);
    data.set(p1, planeSize);
  }

  const md5 = md5First8Bytes(data);
  const blob = new Uint8Array(22 + data.length);
  const view = new DataView(blob.buffer);
  blob[0] = 0x58; // 'X'
  blob[1] = 0x54; // 'T'
  blob[2] = is2 ? 0x48 : 0x47; // 'H' or 'G'
  blob[3] = 0;
  view.setUint16(4, outW, true);
  view.setUint16(6, outH, true);
  blob[8] = 0;
  blob[9] = 0;
  view.setUint32(10, data.length, true);
  blob.set(md5, 14);
  blob.set(data, 22);
  return blob;
}

function assembleBookContainer(blobs: Uint8Array[], mode: OutputMode): Uint8Array {
  const indexOffset = 56 + 256;
  const dataOffset = indexOffset + blobs.length * 16;
  let totalDataSize = 0;
  for (const b of blobs) totalDataSize += b.length;

  const out = new Uint8Array(dataOffset + totalDataSize);
  const view = new DataView(out.buffer);
  const is2 = mode.startsWith('2');

  out[0] = 0x58; // 'X'
  out[1] = 0x54; // 'T'
  out[2] = 0x43; // 'C'
  out[3] = is2 ? 0x48 : 0x00; // 'H' or 0
  view.setUint16(4, 1, true);
  view.setUint16(6, blobs.length, true);
  out[8] = 0;
  out[9] = 1;
  out[10] = 0;
  out[11] = 0;
  view.setUint32(12, 1, true);
  view.setBigUint64(16, BigInt(56), true);
  view.setBigUint64(24, BigInt(indexOffset), true);
  view.setBigUint64(32, BigInt(dataOffset), true);
  view.setBigUint64(40, BigInt(0), true);
  view.setBigUint64(48, BigInt(56), true);

  const title = new TextEncoder().encode('XTEink Web');
  out.set(title, 56);
  view.setUint32(56 + 240, Math.floor(Date.now() / 1000), true);
  view.setUint16(56 + 244, 0, true);
  view.setUint16(56 + 246, 0, true);

  let rel = dataOffset;
  let idxPos = indexOffset;
  for (const blob of blobs) {
    const bv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    const w = bv.getUint16(4, true);
    const h = bv.getUint16(6, true);
    view.setBigUint64(idxPos, BigInt(rel), true);
    view.setUint32(idxPos + 8, blob.length, true);
    view.setUint16(idxPos + 12, w, true);
    view.setUint16(idxPos + 14, h, true);
    idxPos += 16;

    out.set(blob, rel);
    rel += blob.length;
  }

  return out;
}

export async function writeBookBytesAsync(
  pages: HTMLCanvasElement[],
  outW: number,
  outH: number,
  mode: OutputMode,
  dither: DitherAlgo,
  scale: ScaleMode,
  orientation: ReadingOrientation = 'Portrait',
  flipClockwise = true,
  keepCoverPortrait = true,
  onProgress?: (msg: string) => void,
  pageOrientations?: ReadingOrientation[]
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('No pages to encode');
  }
  const blobs: Uint8Array[] = [];
  for (let i = 0; i < pages.length; i++) {
    const pageOrientation =
      pageOrientations?.[i] ?? (i === 0 && keepCoverPortrait ? 'Portrait' : orientation);
    const oriented = orientCanvas(pages[i], pageOrientation, flipClockwise);
    const prepared = prepareCanvas(oriented, outW, outH, scale);
    const ctx = prepared.getContext('2d', { willReadFrequently: true })!;
    const img = ctx.getImageData(0, 0, outW, outH);
    const workerOut = await runDitherWorker(img, mode, dither);
    if (workerOut) {
      blobs.push(packPageBlobFromValues(workerOut.data, 4, outW, outH, mode));
    } else {
      const gray = imageDataToGray(img.data, outW * outH);
      if (dither !== 'None') {
        diffuse(gray, outW, outH, mode.startsWith('2') ? 4 : 2, dither);
      }
      blobs.push(packPageBlobFromValues(gray, 1, outW, outH, mode));
    }
    if (onProgress && ((i + 1) % 5 === 0 || i === pages.length - 1)) {
      onProgress(`${i + 1} / ${pages.length}`);
    }
  }
  return assembleBookContainer(blobs, mode);
}


export async function writeBookBytesFromAsyncPages(
  pages: AsyncIterable<{ canvas: HTMLCanvasElement; orientation: ReadingOrientation }>,
  outW: number,
  outH: number,
  mode: OutputMode,
  dither: DitherAlgo,
  scale: ScaleMode,
  flipClockwise = true,
  onProgress?: (msg: string) => void
): Promise<Uint8Array> {
  const blobs: Uint8Array[] = [];
  for await (const item of pages) {
    const canvas = item.canvas;
    let oriented: HTMLCanvasElement | null = null;
    let prepared: HTMLCanvasElement | null = null;
    try {
      oriented = orientCanvas(canvas, item.orientation, flipClockwise);
      prepared = prepareCanvas(oriented, outW, outH, scale);
      const ctx = prepared.getContext('2d', { willReadFrequently: true })!;
      const img = ctx.getImageData(0, 0, outW, outH);
      const workerOut = await runDitherWorker(img, mode, dither);
      if (workerOut) {
        blobs.push(packPageBlobFromValues(workerOut.data, 4, outW, outH, mode));
      } else {
        const gray = imageDataToGray(img.data, outW * outH);
        if (dither !== 'None') {
          diffuse(gray, outW, outH, mode.startsWith('2') ? 4 : 2, dither);
        }
        blobs.push(packPageBlobFromValues(gray, 1, outW, outH, mode));
      }
      if (onProgress && (blobs.length % 5 === 0)) onProgress(`${blobs.length} pages`);
    } finally {
      if (prepared) {
        prepared.width = 0;
        prepared.height = 0;
      }
      if (oriented && oriented !== canvas) {
        oriented.width = 0;
        oriented.height = 0;
      }
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  if (blobs.length === 0) throw new Error('No pages to encode');
  return assembleBookContainer(blobs, mode);
}

export function writeBmpBytes(
  bitmap: HTMLCanvasElement,
  dither: DitherAlgo = 'None'
): Uint8Array {
  const w = bitmap.width;
  const h = bitmap.height;
  const row = Math.floor((w + 31) / 32) * 4;
  const imageSize = row * h;
  const offset = 14 + 40 + 8;
  const out = new Uint8Array(offset + imageSize);
  const view = new DataView(out.buffer);

  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, offset + imageSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, offset, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, w, true);
  view.setInt32(22, h, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 1, true);
  view.setUint32(30, 0, true);
  view.setUint32(34, imageSize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  view.setUint32(46, 2, true);
  view.setUint32(50, 2, true);
  view.setUint32(54, 0x00000000, true);
  view.setUint32(58, 0x00ffffff, true);

  const ctx = bitmap.getContext('2d', { willReadFrequently: true })!;
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const gray = imageDataToGray(pixels, w * h);
  if (dither !== 'None') {
    diffuse(gray, w, h, 2, dither);
  }
  for (let y = h - 1; y >= 0; y--) {
    const rowOut = offset + (h - 1 - y) * row;
    const rowSrc = y * w;
    for (let x = 0; x < w; x++) {
      if (gray[rowSrc + x] >= 128) {
        out[rowOut + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }
  return out;
}
