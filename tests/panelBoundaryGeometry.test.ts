import { describe, expect, test } from 'bun:test';
import { detectPanelBoundaryGeometry, type PanelBoundaryCandidate } from '../src/lib/panel/boundaryGeometry';
import { groupBoundaryCorridors } from '../src/lib/panel/boundaryCorridors';
import { analyzePanelBoundaryTopology, deduplicateBoundaryCandidates } from '../src/lib/panel/boundaryTopology';
import { scorePageCorridorCompatibility } from '../src/lib/panel/pageCorridorCompatibility';

function image(width: number, height: number, color = 0xffeeeeee): Uint32Array {
  return new Uint32Array(width * height).fill(color);
}

function drawStroke(
  pixels: Uint32Array,
  width: number,
  height: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: number,
  thickness = 3,
  skipFrom = -1,
  skipTo = -1
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length2 = dx * dx + dy * dy;
  const steps = Math.ceil(Math.sqrt(length2) * 1.5);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const along = t * Math.sqrt(length2);
    if (along >= skipFrom && along <= skipTo) continue;
    const x = x1 + dx * t;
    const y = y1 + dy * t;
    for (let oy = -thickness; oy <= thickness; oy++) {
      for (let ox = -thickness; ox <= thickness; ox++) {
        if (ox * ox + oy * oy > thickness * thickness) continue;
        const px = Math.round(x + ox);
        const py = Math.round(y + oy);
        if (px >= 0 && px < width && py >= 0 && py < height) {
          pixels[py * width + px] = color;
        }
      }
    }
  }
}

function closestOrientation(
  candidates: ReturnType<typeof detectPanelBoundaryGeometry>,
  expected: number
): number {
  return candidates.reduce(
    (best, item) => Math.min(best, Math.abs(item.orientationDeg - expected), 180 - Math.abs(item.orientationDeg - expected)),
    180
  );
}

function candidate(id: number, y: number, x1 = 40, x2 = 600, confidence = 0.8): PanelBoundaryCandidate {
  return {
    id, start: { x: x1, y }, end: { x: x2, y }, orientationDeg: 0,
    length: x2 - x1, support: 100, coverage: 0.8, continuity: 0.7,
    gapRatio: 0.2, sideContrast: 0.8, confidence,
  };
}

describe('panel boundary geometry experiment', () => {
  test('reports finite orthogonal boundary intersections without joining parallel lines', () => {
    const horizontal = candidate(1, 420, 40, 600);
    const vertical: PanelBoundaryCandidate = {
      ...candidate(2, 0, 0, 0),
      start: { x: 320, y: 180 }, end: { x: 320, y: 760 },
      orientationDeg: 90, length: 580,
    };
    const parallel = candidate(3, 500, 40, 600);
    const result = analyzePanelBoundaryTopology([horizontal, vertical, parallel], 640, 900);
    expect(result.intersections).toHaveLength(2);
    expect(result.intersections.map((item) => item.candidateIds)).toEqual([[1, 2], [2, 3]]);
    expect(result.intersections[0].x).toBeCloseTo(320);
    expect(result.intersections[0].y).toBeCloseTo(420);
    expect(result.metrics.find((m) => m.candidateId === 1)?.orthogonalIntersections).toBe(1);
    expect(result.metrics.find((m) => m.candidateId === 3)?.intersections).toBe(1);
  });

  test('deduplicates near-identical lines without collapsing real parallel gutter edges', () => {
    const base = candidate(1, 420, 40, 600, 0.95);
    const nearDuplicate: PanelBoundaryCandidate = {
      ...candidate(2, 423, 42, 598, 0.8),
      start: { x: 42, y: 417 }, end: { x: 598, y: 429 },
      orientationDeg: 1.2,
    };
    const secondGutterEdge = candidate(3, 438, 40, 600, 0.9);
    const unique = deduplicateBoundaryCandidates([base, nearDuplicate, secondGutterEdge]);
    expect(unique.map((item) => item.id)).toEqual([1, 3]);
  });

  test('near-duplicate candidates do not multiply topology junction evidence', () => {
    const horizontal = candidate(1, 420, 40, 600, 0.95);
    const duplicateA: PanelBoundaryCandidate = { ...candidate(2, 422, 42, 598, 0.8), start: { x: 42, y: 417 }, end: { x: 598, y: 427 }, orientationDeg: 1 };
    const duplicateB: PanelBoundaryCandidate = { ...candidate(3, 419, 45, 595, 0.7), start: { x: 45, y: 424 }, end: { x: 595, y: 414 }, orientationDeg: 179 };
    const vertical: PanelBoundaryCandidate = {
      ...candidate(4, 0, 0, 0),
      start: { x: 320, y: 180 }, end: { x: 320, y: 760 },
      orientationDeg: 90, length: 580,
    };
    const result = analyzePanelBoundaryTopology([horizontal, duplicateA, duplicateB, vertical], 640, 900);
    expect(result.intersections).toHaveLength(1);
    expect(result.metrics).toHaveLength(2);
    expect(result.metrics.find((metric) => metric.candidateId === 1)?.intersections).toBe(1);
  });

  test('rewards T-junction page layouts and penalizes duplicate corridors', () => {
    const makeCorridor = (id: number, x1: number, y1: number, x2: number, y2: number) => ({
      id, edgeIds: [id * 2, id * 2 + 1] as [number, number], start: { x: x1, y: y1 }, end: { x: x2, y: y2 },
      width: 18, overlapRatio: 0.9, confidence: 0.7, uniformity: 0.8, sideActivity: 0.6,
      flankBalance: 0.8, flankContrast: 0.1, separationScore: 0.5,
    });
    const corridors = [makeCorridor(1, 40, 300, 600, 300), makeCorridor(2, 320, 300, 320, 700), makeCorridor(3, 40, 308, 600, 308)];
    const structure = corridors.map((item) => ({ corridorId: item.id, endpointJunctions: 0, internalJunctions: 0, internalCrossings: 0, endpointSupport: 0, crossingRate: 0, structuralScore: 0.7 }));
    const result = scorePageCorridorCompatibility(corridors, structure);
    expect(result.pairs.some((pair) => pair.relation === 'junction')).toBe(true);
    expect(result.pairs.some((pair) => pair.relation === 'parallel-overlap')).toBe(true);
    expect(result.metrics.find((item) => item.corridorId === 3)!.pageScore).toBeLessThan(0.7);
    expect(result.metrics.find((item) => item.corridorId === 2)!.pageScore).toBeGreaterThan(0.7);
  });
  test('finds a dark horizontal separator', () => {
    const w = 640, h = 900;
    const pixels = image(w, h);
    drawStroke(pixels, w, h, 30, 430, 610, 430, 0xff202020, 3);
    const found = detectPanelBoundaryGeometry(w, h, pixels);
    expect(found.length).toBeGreaterThan(0);
    expect(closestOrientation(found, 0)).toBeLessThanOrEqual(4);
  });

  test('finds a chromatic separator with modest luminance contrast', () => {
    const w = 640, h = 900;
    const pixels = image(w, h, 0xff888888);
    drawStroke(pixels, w, h, 50, 180, 590, 790, 0xffa060a0, 4);
    const found = detectPanelBoundaryGeometry(w, h, pixels);
    expect(found.length).toBeGreaterThan(0);
    expect(closestOrientation(found, 48)).toBeLessThanOrEqual(5);
  });

  test('joins collinear fragments across a large interruption', () => {
    const w = 640, h = 900;
    const pixels = image(w, h);
    drawStroke(pixels, w, h, 30, 450, 610, 450, 0xff202020, 3, 250, 390);
    const found = detectPanelBoundaryGeometry(w, h, pixels);
    expect(found.length).toBeGreaterThan(0);
    const horizontal = found.find((item) => Math.abs(item.orientationDeg) <= 4 || Math.abs(item.orientationDeg - 180) <= 4);
    expect(horizontal).toBeDefined();
    expect(horizontal!.gapRatio).toBeGreaterThan(0.05);
  });

  test('groups two parallel gutter edges into one centered corridor', () => {
    const result = groupBoundaryCorridors([candidate(4, 420), candidate(9, 438)], 640, 900);
    expect(result.corridors).toHaveLength(1);
    expect(result.corridors[0].edgeIds).toEqual([4, 9]);
    expect(result.corridors[0].width).toBeCloseTo(18);
    expect(result.corridors[0].start.y).toBeCloseTo(429);
  });

  test('groups overlapping slanted gutter edges and leaves an unrelated stroke alone', () => {
    const a: PanelBoundaryCandidate = {
      ...candidate(1, 0), start: { x: 80, y: 180 }, end: { x: 500, y: 600 },
      orientationDeg: 45, length: Math.hypot(420, 420),
    };
    const b: PanelBoundaryCandidate = {
      ...candidate(2, 0), start: { x: 67, y: 193 }, end: { x: 487, y: 613 },
      orientationDeg: 45, length: Math.hypot(420, 420),
    };
    const short = candidate(3, 500, 300, 360);
    const result = groupBoundaryCorridors([a, b, short], 640, 900);
    expect(result.corridors).toHaveLength(1);
    expect(result.corridors[0].edgeIds).toEqual([1, 2]);
    expect(result.corridors[0].width).toBeCloseTo(18.4, 0);
    expect(result.unpairedCandidateIds).toContain(3);
  });

  test('does not pair nearby lines with insufficient projection overlap', () => {
    const result = groupBoundaryCorridors([
      candidate(1, 300, 30, 260),
      candidate(2, 318, 390, 610),
    ], 640, 900);
    expect(result.corridors).toHaveLength(0);
  });
  test('ranks a visually quiet corridor above a textured artwork strip', () => {
    const w = 640, h = 900;
    const quiet = image(w, h, 0xffeeeeee);
    const textured = image(w, h, 0xffeeeeee);
    for (let y = 420; y <= 438; y++) {
      for (let x = 0; x < w; x++) {
        textured[y * w + x] = y % 2 ? 0xff101010 : 0xfff0f0f0;
      }
    }
    const edges = [candidate(4, 420), candidate(9, 438)];
    const quietResult = groupBoundaryCorridors(edges, w, h, quiet);
    const texturedResult = groupBoundaryCorridors(edges, w, h, textured);
    expect(quietResult.corridors[0].uniformity).toBe(1);
    expect(texturedResult.corridors[0].uniformity).toBe(0);
    expect(quietResult.corridors[0].confidence).toBeGreaterThan(texturedResult.corridors[0].confidence);
  });


  test('normalizes flank texture activity against the full RGB distance range', () => {
    const w = 640, h = 900;
    const pixels = image(w, h, 0xffeeeeee);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const value = Math.min(255, Math.round(80 + x * 0.15));
        pixels[y * w + x] = 0xff000000 | (value << 16) | (value << 8) | value;
      }
    }
    for (let y = 420; y <= 438; y++) {
      for (let x = 0; x < w; x++) pixels[y * w + x] = 0xffeeeeee;
    }
    const result = groupBoundaryCorridors([candidate(4, 420), candidate(9, 438)], w, h, pixels);
    expect(result.corridors[0].sideActivity).toBeGreaterThan(0);
    expect(result.corridors[0].sideActivity).toBeLessThan(1);
  });

  test('scores a quiet gutter between two textured regions above a one-sided margin', () => {
    const w = 640, h = 900;
    const betweenPanels = image(w, h);
    const pageMargin = image(w, h);
    for (let y = 390; y < 419; y++) {
      for (let x = 0; x < w; x++) {
        const value = (x + y) % 2 ? 0xff202020 : 0xffeeeeee;
        betweenPanels[y * w + x] = value;
        pageMargin[y * w + x] = value;
      }
    }
    for (let y = 439; y < 468; y++) {
      for (let x = 0; x < w; x++) {
        betweenPanels[y * w + x] = (x + y) % 2 ? 0xff202020 : 0xffeeeeee;
      }
    }
    const edges = [candidate(4, 420), candidate(9, 438)];
    const trueGutter = groupBoundaryCorridors(edges, w, h, betweenPanels).corridors[0];
    const marginPair = groupBoundaryCorridors(edges, w, h, pageMargin).corridors[0];
    expect(trueGutter.separationScore).toBeGreaterThan(marginPair.separationScore);
    expect(trueGutter.flankBalance).toBeGreaterThan(marginPair.flankBalance);
  });

  test('tolerates a local ink interruption inside an otherwise quiet corridor', () => {
    const w = 640, h = 900;
    const pixels = image(w, h, 0xffeeeeee);
    for (let y = 420; y <= 438; y++) {
      for (let x = 260; x <= 340; x++) pixels[y * w + x] = 0xff202020;
    }
    const result = groupBoundaryCorridors([candidate(4, 420), candidate(9, 438)], w, h, pixels);
    expect(result.corridors).toHaveLength(1);
    expect(result.corridors[0].uniformity).toBeGreaterThan(0.7);
  });

  test('clusters nearby pair intersections into one spatial junction', () => {
    const horizontal = candidate(1, 420, 40, 600);
    const verticalA: PanelBoundaryCandidate = {
      ...candidate(2, 0, 0, 0),
      start: { x: 320, y: 180 }, end: { x: 320, y: 760 },
      orientationDeg: 90, length: 580,
    };
    const verticalB: PanelBoundaryCandidate = {
      ...candidate(3, 0, 0, 0, 0.7),
      start: { x: 327, y: 180 }, end: { x: 327, y: 760 },
      orientationDeg: 90, length: 580,
    };
    const result = analyzePanelBoundaryTopology([horizontal, verticalA, verticalB], 640, 900);
    const metric = result.metrics.find((item) => item.candidateId === 1)!;
    expect(result.intersections).toHaveLength(2);
    expect(metric.pairIntersections).toBe(2);
    expect(metric.intersections).toBe(1);
    expect(metric.crossingIntersections).toBe(1);
  });

  test('keeps spatially distinct junctions on the same candidate separate', () => {
    const horizontal = candidate(1, 420, 40, 600);
    const verticalA: PanelBoundaryCandidate = {
      ...candidate(2, 0, 0, 0),
      start: { x: 240, y: 180 }, end: { x: 240, y: 760 },
      orientationDeg: 90, length: 580,
    };
    const verticalB: PanelBoundaryCandidate = {
      ...candidate(3, 0, 0, 0, 0.7),
      start: { x: 400, y: 180 }, end: { x: 400, y: 760 },
      orientationDeg: 90, length: 580,
    };
    const result = analyzePanelBoundaryTopology([horizontal, verticalA, verticalB], 640, 900);
    const metric = result.metrics.find((item) => item.candidateId === 1)!;
    expect(metric.intersections).toBe(2);
    expect(metric.crossingIntersections).toBe(2);
  });

  test('keeps T and corner junction types after spatial clustering', () => {
    const horizontal = candidate(1, 420, 40, 600);
    const tee: PanelBoundaryCandidate = {
      ...candidate(2, 0, 0, 0),
      start: { x: 320, y: 420 }, end: { x: 320, y: 760 },
      orientationDeg: 90, length: 340,
    };
    const corner: PanelBoundaryCandidate = {
      ...candidate(3, 0, 0, 0, 0.7),
      start: { x: 40, y: 180 }, end: { x: 40, y: 420 },
      orientationDeg: 90, length: 240,
    };
    const result = analyzePanelBoundaryTopology([horizontal, tee, corner], 640, 900);
    const metric = result.metrics.find((item) => item.candidateId === 1)!;
    expect(metric.teeIntersections).toBe(1);
    expect(metric.cornerIntersections).toBe(1);
    expect(metric.intersections).toBe(2);
  });

});
