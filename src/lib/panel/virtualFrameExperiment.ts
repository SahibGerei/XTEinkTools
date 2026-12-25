import type { PanelRegion, Point } from '../types';
import { assessQuality, type QualityAssessment } from './qualityEvaluator';

export interface VirtualFrameOptions {
  padding?: number;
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

  const padding = Math.max(1, Math.floor(options.padding ?? 24));
  const frameThickness = Math.max(0, Math.min(padding, Math.floor(options.frameThickness ?? 2)));
  const backgroundArgb = (options.backgroundArgb ?? 0xffffffff) >>> 0;
  const frameArgb = (options.frameArgb ?? 0xff000000) >>> 0;
  const canvasWidth = width + padding * 2;
  const canvasHeight = height + padding * 2;
  const pixels = new Uint32Array(canvasWidth * canvasHeight);
  pixels.fill(backgroundArgb);

  for (let y = 0; y < height; y++) {
    pixels.set(
      argb.subarray(y * width, (y + 1) * width),
      (y + padding) * canvasWidth + padding
    );
  }

  // Draw a closed frame just outside the source rectangle, never over it.
  for (let t = 0; t < frameThickness; t++) {
    const left = padding - 1 - t;
    const right = padding + width + t;
    const top = padding - 1 - t;
    const bottom = padding + height + t;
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
    offsetX: padding,
    offsetY: padding,
    originalWidth: width,
    originalHeight: height,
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

/** Sutherland-Hodgman clipping against the original page rectangle. */
export function clipPolygonToPage(
  polygon: Point[],
  width: number,
  height: number
): Point[] {
  let points = polygon.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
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
