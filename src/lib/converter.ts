declare global {
  interface Window {
    xteinkDesktop?: {
      extractRarArchive: (archive: ArrayBuffer) => Promise<Array<{ name: string; data: ArrayBuffer }>>;
    };
  }
}

import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  createLightThumbnailDataUrl,
  prepareCanvas,
  renderOriginalCanvas,
  renderPreviewCanvasAsync,
  writeBmpBytes,
  writeBookBytesAsync,
  writeBookBytesFromAsyncPages,
} from './encoders';
import { detectTextZoomsFromCanvas, extractBubbleZoomCanvases } from './bubbleDetector';
import { compressXtcz } from './lz4';
import { detectPanelsFromCanvas, detectPanelRegionsFromCanvas } from './panel/router';
import type {
  BubbleDetectionStatus,
  ConversionOptions,
  ReadingOrientation,
  SplitMode,
  ToolKind,
  Point,
} from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'];

function isImagePath(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return IMAGE_EXTENSIONS.includes(ext);
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function cropCanvas(
  src: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number
): HTMLCanvasElement {
  const out = makeCanvas(sw, sh);
  out.getContext('2d')!.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

export function detectArchiveSignature(buf: Uint8Array): 'zip' | 'rar' | 'unknown' {
  if (buf.length < 7) return 'unknown';
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x61 &&
    buf[2] === 0x72 &&
    buf[3] === 0x21 &&
    buf[4] === 0x1a &&
    buf[5] === 0x07 &&
    (buf[6] === 0x00 || buf[6] === 0x01)
  ) {
    return 'rar';
  }
  if (
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07)
  ) {
    return 'zip';
  }
  return 'unknown';
}

async function decodeImageBlobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    const canvas = makeCanvas(bmp.width, bmp.height);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    return canvas;
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image'));
      el.src = url;
    });
    const canvas = makeCanvas(img.naturalWidth, img.naturalHeight);
    canvas.getContext('2d')!.drawImage(img, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function extractArchiveImages(file: File): Promise<HTMLCanvasElement[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sig = detectArchiveSignature(bytes);

  if (sig === 'rar') {
    const desktopBridge = window.xteinkDesktop;
    if (!desktopBridge) throw new Error('RAR_UNSUPPORTED');
    const extracted = await desktopBridge.extractRarArchive(await file.arrayBuffer());
    const canvases: HTMLCanvasElement[] = [];
    for (const entry of extracted) {
      try {
        canvases.push(await decodeImageBlobToCanvas(new Blob([entry.data])));
      } catch {
        // Ignore unsupported or damaged image entries, matching CBZ handling.
      }
    }
    if (canvases.length === 0) throw new Error('NO_IMAGES_IN_ARCHIVE');
    return canvases;
  }
  if (sig !== 'zip') {
    throw new Error('INVALID_ARCHIVE');
  }

  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.values(zip.files)
    .filter((entry) => !entry.dir && !entry.name.startsWith('__MACOSX/') && isImagePath(entry.name))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  if (entries.length === 0) {
    throw new Error('NO_IMAGES_IN_ARCHIVE');
  }

  const canvases: HTMLCanvasElement[] = [];
  for (const entry of entries) {
    const blob = await entry.async('blob');
    try {
      const c = await decodeImageBlobToCanvas(blob);
      canvases.push(c);
    } catch {
      // Skip unreadable entry inside archive
    }
  }
  if (canvases.length === 0) {
    throw new Error('NO_IMAGES_IN_ARCHIVE');
  }
  return canvases;
}

function splitPage(
  src: HTMLCanvasElement,
  split: SplitMode,
  outW: number,
  outH: number
): HTMLCanvasElement[] {
  if ((split === 'RTL' || split === 'LTR') && src.width > src.height * 1.15) {
    const half = Math.floor(src.width / 2);
    const first = cropCanvas(src, split === 'RTL' ? half : 0, 0, half, src.height);
    const second = cropCanvas(src, split === 'RTL' ? 0 : half, 0, src.width - half, src.height);
    return [first, second];
  }
  if (split === 'Manhwa strip' && src.height > outH * 1.4) {
    const step = Math.max(1, Math.floor((src.width * outH) / outW));
    const stride = Math.max(1, Math.floor(step * 0.6));
    const pages: HTMLCanvasElement[] = [];
    let top = 0;
    while (top < src.height) {
      const h = Math.min(step, src.height - top);
      pages.push(cropCanvas(src, 0, top, src.width, h));
      if (top + h >= src.height) break;
      top += stride;
    }
    return pages;
  }
  return [src];
}

async function renderPdfPageToCanvas(file: File, pageNumber = 1): Promise<HTMLCanvasElement> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const doc = await loadingTask.promise;
  try {
    if (doc.numPages === 0) throw new Error('PDF contains no pages');
    const page = await doc.getPage(Math.min(pageNumber, doc.numPages));
    const baseVp = page.getViewport({ scale: 1 });
    const scale = 960 / Math.max(1, baseVp.width);
    const viewport = page.getViewport({ scale });
    const canvas = makeCanvas(viewport.width, viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    return canvas;
  } finally {
    await loadingTask.destroy();
  }
}

async function renderAllPdfPagesToCanvases(
  file: File,
  onProgress?: (msg: string) => void
): Promise<HTMLCanvasElement[]> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const doc = await loadingTask.promise;
  const pages: HTMLCanvasElement[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      onProgress?.(`PDF ${i} / ${doc.numPages}`);
      const page = await doc.getPage(i);
      const baseVp = page.getViewport({ scale: 1 });
      const scale = 960 / Math.max(1, baseVp.width);
      const viewport = page.getViewport({ scale });
      const canvas = makeCanvas(viewport.width, viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      pages.push(canvas);
    }
  } finally {
    await loadingTask.destroy();
  }
  return pages;
}

async function extractVideoFrames(
  file: File,
  fps: number,
  maxFrames = 5000,
  onProgress?: (msg: string) => void
): Promise<HTMLCanvasElement[]> {
  if (!(fps > 0 && fps <= 10)) {
    throw new Error('FPS must be between 0 and 10');
  }
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Failed to load video metadata'));
    });

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('Could not determine video duration');
    }

    const step = 1 / fps;
    const frames: HTMLCanvasElement[] = [];
    let t = 0;

    while (t < duration && frames.length < maxFrames) {
      const target = Math.min(t, Math.max(0, duration - 0.01));
      if (!(Math.abs(video.currentTime - target) < 0.001 && video.readyState >= 2)) {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => {
            cleanup();
            resolve();
          }, 4000);
          const onSeeked = () => {
            cleanup();
            resolve();
          };
          const onError = () => {
            cleanup();
            reject(new Error('Failed to seek video frame'));
          };
          const cleanup = () => {
            window.clearTimeout(timer);
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
          };
          video.addEventListener('seeked', onSeeked);
          video.addEventListener('error', onError);
          video.currentTime = target;
        });
      }
      const c = makeCanvas(video.videoWidth || 480, video.videoHeight || 800);
      c.getContext('2d')!.drawImage(video, 0, 0, c.width, c.height);
      frames.push(c);
      t += step;
      if (maxFrames > 1 && frames.length % 5 === 0) {
        onProgress?.(`${frames.length} frames`);
      }
    }

    if (frames.length === 0) {
      throw new Error('Could not extract video frames');
    }
    return frames;
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

export function splitAllPages(
  rawPages: HTMLCanvasElement[],
  split: SplitMode,
  outW: number,
  outH: number
): HTMLCanvasElement[] {
  const result: HTMLCanvasElement[] = [];
  for (const src of rawPages) {
    result.push(...splitPage(src, split, outW, outH));
  }
  return result;
}

export async function extractPanelPages(
  file: File,
  panelOrder: ConversionOptions['panelOrder'],
  onProgress?: (msg: string) => void
): Promise<HTMLCanvasElement[]> {
  const lower = file.name.toLowerCase();
  const isArchive =
    lower.endsWith('.cbz') || lower.endsWith('.zip') || lower.endsWith('.cbr') || lower.endsWith('.rar');
  const rtl = panelOrder.startsWith('Манга');
  const panels: HTMLCanvasElement[] = [];
  let pageCount = 0;
  let totalPages = 1;

  // Decode and analyze one source page at a time. Keeping every full-size source
  // canvas alongside all detected panel crops caused a large transient RAM spike.
  const appendPage = async (source: HTMLCanvasElement) => {
    pageCount++;
    if (pageCount === 1) {
      // Preserve the cover as one complete page; panel detection starts on page 2.
      panels.push(source);
      onProgress?.(`1 / ${totalPages} · 1 (обложка)`);
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const detected = detectPanelsFromCanvas(source, rtl);
    panels.push(...detected);
    onProgress?.(`${pageCount} / ${totalPages} · ${panels.length}`);
  };

  if (!isArchive) {
    await appendPage(await decodeImageBlobToCanvas(file));
  } else {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const signature = detectArchiveSignature(bytes);
    if (signature === 'rar') {
      // The signature buffer is no longer needed; avoid retaining a second archive-sized copy.
      bytes.fill(0);
      const desktopBridge = window.xteinkDesktop;
      if (!desktopBridge) throw new Error('RAR_UNSUPPORTED');
      const extracted = await desktopBridge.extractRarArchive(await file.arrayBuffer());
      totalPages = extracted.filter((entry) => isImagePath(entry.name)).length;
      for (let i = 0; i < extracted.length; i++) {
        const entry = extracted[i];
        if (!isImagePath(entry.name)) continue;
        try {
          await appendPage(await decodeImageBlobToCanvas(new Blob([entry.data])));
        } catch {
          // Ignore unsupported or damaged image entries, matching CBZ handling.
        } finally {
          // Release the native extraction buffer as soon as its page is decoded.
          entry.data = new ArrayBuffer(0);
        }
      }
    } else if (signature === 'zip') {
      const zip = await JSZip.loadAsync(bytes);
      const entries = Object.values(zip.files)
        .filter((entry) => !entry.dir && !entry.name.startsWith('__MACOSX/') && isImagePath(entry.name))
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
      totalPages = entries.length;
      for (const entry of entries) {
        try {
          const blob = await entry.async('blob');
          await appendPage(await decodeImageBlobToCanvas(blob));
        } catch {
          // Skip unreadable entries inside the archive.
        }
      }
    } else {
      throw new Error('INVALID_ARCHIVE');
    }
  }

  if (pageCount === 0 || panels.length === 0) throw new Error('NO_IMAGES_IN_ARCHIVE');
  return panels;
}


export interface PanelPageDescriptor {
  source: Blob;
  sourcePageIndex: number;
  left: number;
  top: number;
  width: number;
  height: number;
  polygon?: Point[];
}

export async function extractPanelDescriptors(
  file: File,
  panelOrder: ConversionOptions['panelOrder'],
  onProgress?: (msg: string) => void
): Promise<PanelPageDescriptor[]> {
  const lower = file.name.toLowerCase();
  const isArchive =
    lower.endsWith('.cbz') || lower.endsWith('.zip') || lower.endsWith('.cbr') || lower.endsWith('.rar');
  const rtl = panelOrder.startsWith('Манга');
  const descriptors: PanelPageDescriptor[] = [];
  let pageCount = 0;
  let totalPages = 1;

  const appendPage = async (blob: Blob) => {
    const source = await decodeImageBlobToCanvas(blob);
    pageCount++;
    const regions =
      pageCount === 1
        ? [{ left: 0, top: 0, right: source.width, bottom: source.height }]
        : detectPanelRegionsFromCanvas(source, rtl);
    for (const region of regions) {
      descriptors.push({
        source: blob,
        sourcePageIndex: pageCount - 1,
        left: region.left,
        top: region.top,
        width: region.right - region.left,
        height: region.bottom - region.top,
        ...(region.polygon ? { polygon: region.polygon } : {}),
      });
    }
    // The compressed source Blob is retained; the decoded full-resolution Canvas is not.
    source.width = 0;
    source.height = 0;
    onProgress?.(`${pageCount} / ${totalPages} · ${descriptors.length}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  };

  if (!isArchive) {
    totalPages = 1;
    await appendPage(file);
  } else {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const signature = detectArchiveSignature(bytes);
    if (signature === 'rar') {
      const desktopBridge = window.xteinkDesktop;
      if (!desktopBridge) throw new Error('RAR_UNSUPPORTED');
      const extracted = await desktopBridge.extractRarArchive(await file.arrayBuffer());
      totalPages = extracted.filter((entry) => isImagePath(entry.name)).length;
      for (const entry of extracted) {
        if (!isImagePath(entry.name)) continue;
        try {
          const blob = new Blob([entry.data]);
          await appendPage(blob);
        } catch {
          // Ignore unsupported or damaged image entries, as in the existing archive path.
        } finally {
          entry.data = new ArrayBuffer(0);
        }
      }
    } else if (signature === 'zip') {
      const zip = await JSZip.loadAsync(bytes);
      const entries = Object.values(zip.files)
        .filter((entry) => !entry.dir && !entry.name.startsWith('__MACOSX/') && isImagePath(entry.name))
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
      totalPages = entries.length;
      for (const entry of entries) {
        try {
          await appendPage(await entry.async('blob'));
        } catch {
          // Skip unreadable entries inside the archive.
        }
      }
    } else {
      throw new Error('INVALID_ARCHIVE');
    }
  }

  if (descriptors.length === 0) throw new Error('NO_IMAGES_IN_ARCHIVE');
  return descriptors;
}

export async function loadPanelDescriptorCanvas(
  descriptor: PanelPageDescriptor
): Promise<HTMLCanvasElement> {
  const source = await decodeImageBlobToCanvas(descriptor.source);
  if (
    descriptor.left === 0 &&
    descriptor.top === 0 &&
    descriptor.width === source.width &&
    descriptor.height === source.height
  ) {
    return source;
  }
  const crop = makeCanvas(descriptor.width, descriptor.height);
  const ctx = crop.getContext('2d')!;
  if (descriptor.polygon && descriptor.polygon.length >= 3) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, descriptor.width, descriptor.height);
    ctx.beginPath();
    descriptor.polygon.forEach((point, index) => {
      const x = point.x - descriptor.left;
      const y = point.y - descriptor.top;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.clip();
  }
  ctx.drawImage(
    source,
    descriptor.left,
    descriptor.top,
    descriptor.width,
    descriptor.height,
    0,
    0,
    descriptor.width,
    descriptor.height
  );
  source.width = 0;
  source.height = 0;
  return crop;
}

export async function renderPagePreviewPair(
  page: HTMLCanvasElement,
  index: number,
  opts: ConversionOptions,
  forceFit: boolean
): Promise<{ previewUrl: string; originalUrl: string }> {
  const orientation = index === 0 && opts.keepCoverPortrait ? 'Portrait' : opts.orientation;
  const previewW = orientation === 'Landscape' ? opts.outH : opts.outW;
  const previewH = orientation === 'Landscape' ? opts.outW : opts.outH;
  const scale = forceFit ? 'Fit / white margins' : opts.scale;
  const origCanvas = renderOriginalCanvas(
    page,
    previewW,
    previewH,
    scale,
    1,
    0,
    0,
    orientation,
    opts.flipClockwise
  );
  const rendered = await renderPreviewCanvasAsync(
    page,
    previewW,
    previewH,
    opts.mode,
    opts.dither,
    scale,
    1,
    0,
    0,
    orientation,
    opts.flipClockwise
  );
  return {
    previewUrl: rendered.toDataURL('image/png'),
    originalUrl: origCanvas.toDataURL('image/png'),
  };
}

export function renderLightThumbnail(
  page: HTMLCanvasElement,
  index: number,
  opts: ConversionOptions
): string {
  const orientation = index === 0 && opts.keepCoverPortrait ? 'Portrait' : opts.orientation;
  const width = orientation === 'Landscape' ? 120 : 72;
  const height = orientation === 'Landscape' ? 72 : 120;
  return createLightThumbnailDataUrl(page, orientation, opts.flipClockwise, width, height);
}

export async function detectPanelBubbles(
  panel: HTMLCanvasElement,
  index: number,
  opts: ConversionOptions
) {
  const orientation = index === 0 && opts.keepCoverPortrait ? 'Portrait' : opts.orientation;
  return detectTextZoomsFromCanvas(
    panel,
    opts.outW,
    opts.outH,
    opts.mode,
    opts.dither,
    orientation,
    opts.flipClockwise,
    opts.panelOrder.startsWith('Манга')
  );
}

export async function buildSinglePreview(
  file: File,
  kind: ToolKind,
  opts: ConversionOptions,
  sourceCache?: HTMLCanvasElement | null
): Promise<{ previewUrl: string | null; originalUrl: string | null; source: HTMLCanvasElement | null }> {
  let source = sourceCache ?? null;
  if (!source) {
    if (kind === 'pdf') {
      source = await renderPdfPageToCanvas(file, 1);
    } else if (kind === 'image') {
      source = await decodeImageBlobToCanvas(file);
    } else if (kind === 'video') {
      const frames = await extractVideoFrames(file, 1, 1);
      source = frames[0] ?? null;
    } else {
      return { previewUrl: null, originalUrl: null, source: null };
    }
  }
  if (!source) return { previewUrl: null, originalUrl: null, source: null };

  const scale = kind === 'image' ? opts.scale : 'Fit / white margins';
  const zoom = kind === 'image' ? opts.imageZoom : 1;
  const panX = kind === 'image' ? opts.imagePanX : 0;
  const panY = kind === 'image' ? opts.imagePanY : 0;

  const orientation = opts.orientation;
  const previewW = orientation === 'Landscape' ? opts.outH : opts.outW;
  const previewH = orientation === 'Landscape' ? opts.outW : opts.outH;
  const origCanvas = renderOriginalCanvas(
    source, previewW, previewH, scale, zoom, panX, panY, orientation, opts.flipClockwise
  );
  const rendered = await renderPreviewCanvasAsync(
    source, previewW, previewH, opts.mode, opts.dither, scale, zoom, panX, panY,
    orientation, opts.flipClockwise
  );
  return {
    previewUrl: rendered.toDataURL('image/png'),
    originalUrl: origCanvas.toDataURL('image/png'),
    source,
  };
}

export function getOutputExtension(kind: ToolKind, mode: ConversionOptions['mode']): string {
  if (kind === 'compress') return '.xtcz';
  if (kind === 'image' && mode === '1-bit BMP') return '.bmp';
  return mode.startsWith('2') ? '.xtch' : '.xtc';
}

export async function convertFilesToBytes(
  kind: ToolKind,
  files: File[],
  opts: ConversionOptions,
  onProgress?: (msg: string) => void
): Promise<{
  bytes: Uint8Array;
  fileName: string;
  pageCount?: number;
  bubbleZoomCount?: number;
  bubbleStatus?: BubbleDetectionStatus;
}> {
  if (kind !== 'web' && files.length === 0) {
    throw new Error('NO_SOURCE');
  }

  const original = files[0]?.name ?? 'WebPage';
  const dotIdx = original.lastIndexOf('.');
  const base = (dotIdx >= 0 ? original.slice(0, dotIdx) : original) || 'XTEink_export';
  const ext = getOutputExtension(kind, opts.mode);
  const fileName = base + ext;

  if (kind === 'compress') {
    const raw = new Uint8Array(await files[0].arrayBuffer());
    return { bytes: compressXtcz(raw), fileName };
  }

  if (kind === 'web') {
    throw new Error('WEB_CORS_UNSUPPORTED');
  }

  if (kind === 'cbz') {
    const rawPages = await extractArchiveImages(files[0]);
    const pages = splitAllPages(rawPages, opts.split, opts.outW, opts.outH);
    const bytes = await writeBookBytesAsync(
      pages,
      opts.outW,
      opts.outH,
      opts.mode,
      opts.dither,
      opts.scale,
      opts.orientation,
      opts.flipClockwise,
      opts.keepCoverPortrait,
      onProgress
    );
    return { bytes, fileName };
  }

  if (kind === 'panel') {
    const descriptors = await extractPanelDescriptors(files[0], opts.panelOrder, onProgress);
    let bubbleZoomCount = 0;
    let bubbleStatus: BubbleDetectionStatus = 'idle';
    let detectorFailed = false;

    async function* exportPages(): AsyncGenerator<{
      canvas: HTMLCanvasElement;
      orientation: ReadingOrientation;
    }> {
      for (let i = 0; i < descriptors.length; i++) {
        const panel = await loadPanelDescriptorCanvas(descriptors[i]);
        const panelOrientation = i === 0 && opts.keepCoverPortrait ? 'Portrait' : opts.orientation;
        let overlays: HTMLCanvasElement[] = [];

        // Detect before yielding: the encoder releases the panel canvas immediately after encoding it.
        if (i > 0 && opts.includeBubbleZooms && !detectorFailed) {
          const res = await extractBubbleZoomCanvases(
            panel,
            opts.outW,
            opts.outH,
            panelOrientation,
            opts.flipClockwise,
            opts.panelOrder.startsWith('Манга')
          );
          if (res.status === 'ready') {
            bubbleStatus = 'ready';
            overlays = res.canvases;
            bubbleZoomCount += overlays.length;
          } else {
            bubbleStatus = res.status;
            detectorFailed = true;
          }
        }

        yield { canvas: panel, orientation: panelOrientation };
        for (const overlay of overlays) {
          // Bubble zoom canvases are already rotated to device dimensions.
          yield { canvas: overlay, orientation: 'Portrait' };
        }
        onProgress?.(`${i + 1} / ${descriptors.length} · +${bubbleZoomCount}`);
      }
    }

    const bytes = await writeBookBytesFromAsyncPages(
      exportPages(),
      opts.outW,
      opts.outH,
      opts.mode,
      opts.dither,
      'Fit / white margins',
      opts.flipClockwise,
      onProgress
    );
    return {
      bytes,
      fileName,
      pageCount: descriptors.length + bubbleZoomCount,
      bubbleZoomCount,
      bubbleStatus,
    };
  }

  if (kind === 'image') {
    const canvases: HTMLCanvasElement[] = [];
    for (const f of files) {
      canvases.push(await decodeImageBlobToCanvas(f));
    }
    const prepared = canvases.map((c) =>
      prepareCanvas(c, opts.outW, opts.outH, opts.scale, opts.imageZoom, opts.imagePanX, opts.imagePanY)
    );
    if (opts.mode === '1-bit BMP') {
      return { bytes: writeBmpBytes(prepared[0], opts.dither), fileName };
    }
    const bytes = await writeBookBytesAsync(
      prepared,
      opts.outW,
      opts.outH,
      opts.mode,
      opts.dither,
      'Stretch',
      'Portrait',
      true,
      true,
      onProgress
    );
    return { bytes, fileName };
  }

  if (kind === 'video') {
    const frames = await extractVideoFrames(files[0], opts.fps, 5000, onProgress);
    const bytes = await writeBookBytesAsync(
      frames,
      opts.outW,
      opts.outH,
      opts.mode,
      opts.dither,
      'Fit / white margins',
      'Portrait',
      true,
      true,
      onProgress
    );
    return { bytes, fileName };
  }

  throw new Error(`Unsupported tool kind: ${kind}`);
}
