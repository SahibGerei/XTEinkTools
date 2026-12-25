import type { PanelRegion, Point } from '../types';
import { assessQuality, type QualityAssessment } from './qualityEvaluator';

export interface VirtualFrameOptions {
  padding?: number;
  padX?: number;
  padY?: number;
  frameThickness?: number;
  backgroundArgb?: number;
  frameArgb?: number;
}

export interface VirtualFrameCanvas {
  width: number;
  height: number;
  pixels: Uint32Array;
  offsetX: number;
  offsetY: number;
  originalWidth: number;
  originalHeight: number;
  padX: number;
  padY: number;
  padding?: number;
  frameThickness: number;
}

export interface BoundaryEdgeAudit {
  edgeIndex: number;
  pageEdge: boolean;
  support: number;
  longestRun: number;
  samples: number;
  status: 'page-edge' | 'supported' | 'weak';
}

export interface PanelOriginalAudit {
  regionIndex: number;
  edges: BoundaryEdgeAudit[];
  supportedInternalEdges: number;
  weakInternalEdges: number;
  meanInternalSupport: number;
}

export interface VirtualFrameExperimentResult<T> {
  analysis: VirtualFrameCanvas;
  detectorResult: T;
  regions: PanelRegion[];
  quality: QualityAssessment;
  boundaryAudits: PanelOriginalAudit[];
}

// Pixel words use the same logical 0xAARRGGBB packing as imageDataToArgb().
// Uint32 numeric reads are endian-independent; do not reinterpret as raw bytes.
function gray(argb: number): number {
  return (((argb >>> 16) & 255) * 299 +
    ((argb >>> 8) & 255) * 587 +
    (argb & 255) * 114) / 1000;
}

/**
 * Copies the source page into a larger analytical canvas. The optional black
 * frame is drawn only in the external padding; source pixels are never
 * overwritten. Coordinates returned by the detector must be mapped back.
 */
export function createVirtualFrameCanvas(
  width: number,
  height: number,
  argb: Uint32Array,
  options: VirtualFrameOptions = {}
): VirtualFrameCanvas {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid source dimensions');
  }
  if (argb.length !== width * height) {
    throw new Error('Source pixel buffer length does not match dimensions');
  }

  const basePadding = Math.max(0, Math.floor(options.padding ?? 24));
  const padX = Math.max(0, Math.floor(options.padX ?? basePadding));
  const padY = Math.max(0, Math.floor(options.padY ?? basePadding));
  const frameThickness = Math.max(0, Math.min(padX, padY, Math.floor(options.frameThickness ?? 2)));
  const backgroundArgb = (options.backgroundArgb ?? 0xffffffff) >>> 0;
  const frameArgb = (options.frameArgb ?? 0xff000000) >>> 0;
  const canvasWidth = width + padX * 2;
  const canvasHeight = height + padY * 2;
  const pixels = new Uint32Array(canvasWidth * canvasHeight);
  pixels.fill(backgroundArgb);

  for (let y = 0; y < height; y++) {
    pixels.set(
      argb.subarray(y * width, (y + 1) * width),
      (y + padY) * canvasWidth + padX
    );
  }

  // Draw a closed frame just outside the source rectangle, never over it.
  for (let t = 0; t < frameThickness; t++) {
    const left = padX - 1 - t;
    const right = padX + width + t;
    const top = padY - 1 - t;
    const bottom = padY + height + t;
    if (left < 0 || top < 0 || right >= canvasWidth || bottom >= canvasHeight) continue;
    for (let x = left; x <= right; x++) {
      pixels[top * canvasWidth + x] = frameArgb;
      pixels[bottom * canvasWidth + x] = frameArgb;
    }
    for (let y = top; y <= bottom; y++) {
      pixels[y * canvasWidth + left] = frameArgb;
      pixels[y * canvasWidth + right] = frameArgb;
    }
  }

  return {
    width: canvasWidth,
    height: canvasHeight,
    pixels,
    offsetX: padX,
    offsetY: padY,
    originalWidth: width,
    originalHeight: height,
    padX,
    padY,
    ...(padX === padY ? { padding: padX } : {}),
    frameThickness,
  };
}

function polygonArea(points: Point[]): number {
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    twiceArea += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twiceArea) / 2;
}

function clipAgainst(
  points: Point[],
  inside: (p: Point) => boolean,
  intersect: (a: Point, b: Point) => Point
): Point[] {
  if (points.length === 0) return [];
  const output: Point[] = [];
  let previous = points[points.length - 1];
  let previousInside = inside(previous);
  for (const current of points) {
    const currentInside = inside(current);
    if (currentInside) {
      if (!previousInside) output.push(intersect(previous, current));
      output.push(current);
    } else if (previousInside) {
      output.push(intersect(previous, current));
    }
    previous = current;
    previousInside = currentInside;
  }
  return output;
}


function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-7 && Math.abs(a.y - b.y) < 1e-7;
}

function cleanPolygon(points: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const point of points) {
    if (!deduped.length || !samePoint(deduped[deduped.length - 1], point)) deduped.push(point);
  }
  if (deduped.length > 1 && samePoint(deduped[0], deduped[deduped.length - 1])) deduped.pop();
  let changed = true;
  while (changed && deduped.length >= 3) {
    changed = false;
    for (let i = 0; i < deduped.length; i++) {
      const a = deduped[(i + deduped.length - 1) % deduped.length];
      const b = deduped[i];
      const c = deduped[(i + 1) % deduped.length];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-7) {
        deduped.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return deduped;
}

function orientation(a: Point, b: Point, c: Point): number {
  const value = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  return Math.abs(value) < 1e-7 ? 0 : value > 0 ? 1 : -1;
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return o1 !== o2 && o3 !== o4;
}

function isSimplePolygon(points: Point[]): boolean {
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    for (let j = i + 1; j < points.length; j++) {
      if (j === i || j === (i + 1) % points.length || (j + 1) % points.length === i) continue;
      const c = points[j], d = points[(j + 1) % points.length];
      if (segmentsIntersect(a, b, c, d)) return false;
    }
  }
  return true;
}

/** Sutherland-Hodgman clipping against the original page rectangle. */
export function clipPolygonToPage(
  polygon: Point[],
  width: number,
  height: number
): Point[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return [];
  let points = cleanPolygon(polygon.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  if (points.length < 3 || polygonArea(points) < 1 || !isSimplePolygon(points)) return [];
  points = clipAgainst(points, (p) => p.x >= 0, (a, b) => ({
    x: 0, y: a.y + (b.y - a.y) * ((0 - a.x) / (b.x - a.x)),
  }));
  points = clipAgainst(points, (p) => p.x <= width, (a, b) => ({
    x: width, y: a.y + (b.y - a.y) * ((width - a.x) / (b.x - a.x)),
  }));
  points = clipAgainst(points, (p) => p.y >= 0, (a, b) => ({
    x: a.x + (b.x - a.x) * ((0 - a.y) / (b.y - a.y)), y: 0,
  }));
  points = clipAgainst(points, (p) => p.y <= height, (a, b) => ({
    x: a.x + (b.x - a.x) * ((height - a.y) / (b.y - a.y)), y: height,
  }));
  points = cleanPolygon(points).map((p) => ({
    x: Math.abs(p.x) < 1e-7 ? 0 : Math.abs(p.x - width) < 1e-7 ? width : p.x,
    y: Math.abs(p.y) < 1e-7 ? 0 : Math.abs(p.y - height) < 1e-7 ? height : p.y,
  }));
  if (points.length < 3 || polygonArea(points) < 1 || !isSimplePolygon(points)) return [];
  return points;
}

function polygonForRegion(region: PanelRegion): Point[] {
  if (region.polygon && region.polygon.length >= 3) return region.polygon;
  return [
    { x: region.left, y: region.top },
    { x: region.right, y: region.top },
    { x: region.right, y: region.bottom },
    { x: region.left, y: region.bottom },
  ];
}

/** Maps detector geometry back to source coordinates and clips true polygons. */
export function mapRegionsToOriginal(
  regions: PanelRegion[],
  frame: VirtualFrameCanvas
): PanelRegion[] {
  const mapped: PanelRegion[] = [];
  for (const region of regions) {
    const shifted = polygonForRegion(region).map((p) => ({
      x: p.x - frame.offsetX,
      y: p.y - frame.offsetY,
    }));
    const polygon = clipPolygonToPage(shifted, frame.originalWidth, frame.originalHeight);
    if (polygon.length < 3 || polygonArea(polygon) < 1) continue;
    const xs = polygon.map((p) => p.x);
    const ys = polygon.map((p) => p.y);
    const left = Math.max(0, Math.floor(Math.min(...xs)));
    const top = Math.max(0, Math.floor(Math.min(...ys)));
    const right = Math.min(frame.originalWidth, Math.ceil(Math.max(...xs)));
    const bottom = Math.min(frame.originalHeight, Math.ceil(Math.max(...ys)));
    if (right <= left || bottom <= top) continue;
    mapped.push({ left, top, right, bottom, polygon });
  }
  return mapped;
}

function isPageEdge(a: Point, b: Point, width: number, height: number): boolean {
  const eps = 1.01;
  return (
    (Math.abs(a.x) <= eps && Math.abs(b.x) <= eps) ||
    (Math.abs(a.x - width) <= eps && Math.abs(b.x - width) <= eps) ||
    (Math.abs(a.y) <= eps && Math.abs(b.y) <= eps) ||
    (Math.abs(a.y - height) <= eps && Math.abs(b.y - height) <= eps)
  );
}

function auditEdge(
  argb: Uint32Array,
  width: number,
  height: number,
  a: Point,
  b: Point,
  edgeIndex: number
): BoundaryEdgeAudit {
  const pageEdge = isPageEdge(a, b, width, height);
  if (pageEdge) {
    return { edgeIndex, pageEdge: true, support: 0, longestRun: 0, samples: 0, status: 'page-edge' };
  }

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const samples = Math.max(8, Math.min(240, Math.ceil(length / 4)));
  const nx = -dy / Math.max(1e-6, length);
  const ny = dx / Math.max(1e-6, length);
  let hits = 0;
  let run = 0;
  let longestRun = 0;

  for (let i = 0; i < samples; i++) {
    const t = (i + 0.5) / samples;
    const x = a.x + dx * t;
    const y = a.y + dy * t;
    let strongest = 0;
    // Look for a real transition close to the proposed edge, on the original.
    for (let offset = -4; offset < 4; offset++) {
      const ax = Math.round(x + nx * offset);
      const ay = Math.round(y + ny * offset);
      const bx = Math.round(x + nx * (offset + 1));
      const by = Math.round(y + ny * (offset + 1));
      if (ax < 0 || ax >= width || bx < 0 || bx >= width ||
          ay < 0 || ay >= height || by < 0 || by >= height) continue;
      const va = gray(argb[ay * width + ax]);
      const vb = gray(argb[by * width + bx]);
      strongest = Math.max(strongest, Math.abs(va - vb));
    }
    if (strongest >= 28) {
      hits++;
      run++;
      longestRun = Math.max(longestRun, run);
    } else {
      run = 0;
    }
  }

  const support = hits / samples;
  const longestRunRatio = longestRun / samples;
  const status = support >= 0.22 && longestRunRatio >= 0.08 ? 'supported' : 'weak';
  return { edgeIndex, pageEdge: false, support, longestRun: longestRunRatio, samples, status };
}

/**
 * Diagnostic only: checks candidate polygon edges against the ORIGINAL page.
 * It does not reject or mutate regions and does not infer bubble cuts from
 * bubble bounding-box overlap.
 */
export function auditRegionsOnOriginal(
  width: number,
  height: number,
  argb: Uint32Array,
  regions: PanelRegion[]
): PanelOriginalAudit[] {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid original dimensions');
  }
  if (argb.length !== width * height) throw new Error('Original pixel buffer length mismatch');
  return regions.map((region, regionIndex) => {
    const polygon = polygonForRegion(region);
    const edges = polygon.map((a, edgeIndex) =>
      auditEdge(argb, width, height, a, polygon[(edgeIndex + 1) % polygon.length], edgeIndex)
    );
    const internal = edges.filter((edge) => !edge.pageEdge);
    const supportedInternalEdges = internal.filter((edge) => edge.status === 'supported').length;
    const weakInternalEdges = internal.length - supportedInternalEdges;
    const meanInternalSupport = internal.length
      ? internal.reduce((sum, edge) => sum + edge.support, 0) / internal.length
      : 0;
    return { regionIndex, edges, supportedInternalEdges, weakInternalEdges, meanInternalSupport };
  });
}

/**
 * Runs an injected detector on the virtual canvas, maps its geometry back,
 * then evaluates all quality evidence on the untouched original image.
 */
export function runVirtualFrameCExperiment<T extends { regions: PanelRegion[] }>(
  width: number,
  height: number,
  originalArgb: Uint32Array,
  detector: (width: number, height: number, argb: Uint32Array) => T,
  options: VirtualFrameOptions = {}
): VirtualFrameExperimentResult<T> {
  const analysis = createVirtualFrameCanvas(width, height, originalArgb, options);
  const detectorResult = detector(analysis.width, analysis.height, analysis.pixels);
  const regions = mapRegionsToOriginal(detectorResult.regions, analysis);
  const quality = assessQuality(width, height, originalArgb, regions);
  const boundaryAudits = auditRegionsOnOriginal(width, height, originalArgb, regions);
  return { analysis, detectorResult, regions, quality, boundaryAudits };
}
