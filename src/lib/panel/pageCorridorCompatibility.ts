import type { PanelBoundaryCorridor } from './boundaryCorridors';
import type { CorridorStructureMetric } from './boundaryCorridorStructure';

export interface CorridorPairCompatibility {
  corridorIds: [number, number];
  relation: 'disjoint' | 'junction' | 'crossing' | 'parallel-overlap';
  x?: number;
  y?: number;
  endpointDistance?: number;
  score: number;
}

export interface PageCorridorMetric {
  corridorId: number;
  baseScore: number;
  junctionSupport: number;
  duplicatePenalty: number;
  crossingPenalty: number;
  pageScore: number;
}

export interface PageCorridorCompatibility {
  pairs: CorridorPairCompatibility[];
  metrics: PageCorridorMetric[];
  coherenceScore: number;
}

function segmentIntersection(a: PanelBoundaryCorridor, b: PanelBoundaryCorridor) {
  const ax = a.end.x - a.start.x, ay = a.end.y - a.start.y;
  const bx = b.end.x - b.start.x, by = b.end.y - b.start.y;
  const denominator = ax * by - ay * bx;
  if (Math.abs(denominator) < 1e-6) return undefined;
  const dx = b.start.x - a.start.x, dy = b.start.y - a.start.y;
  const ta = (dx * by - dy * bx) / denominator;
  const tb = (dx * ay - dy * ax) / denominator;
  if (ta < 0 || ta > 1 || tb < 0 || tb > 1) return undefined;
  return {
    x: a.start.x + ta * ax, y: a.start.y + ta * ay,
    da: Math.min(ta, 1 - ta) * Math.hypot(ax, ay),
    db: Math.min(tb, 1 - tb) * Math.hypot(bx, by),
  };
}

function parallelOverlap(a: PanelBoundaryCorridor, b: PanelBoundaryCorridor) {
  const adx = a.end.x - a.start.x, ady = a.end.y - a.start.y;
  const alen = Math.hypot(adx, ady);
  const blen = Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y);
  if (alen < 1 || blen < 1) return false;
  const cross = Math.abs(adx * (b.end.y - b.start.y) - ady * (b.end.x - b.start.x)) / (alen * blen);
  if (cross > Math.sin(5 * Math.PI / 180)) return false;
  const nx = -ady / alen, ny = adx / alen;
  const distance = Math.abs((b.start.x - a.start.x) * nx + (b.start.y - a.start.y) * ny);
  if (distance > Math.max(12, Math.min(a.width, b.width) * 1.5)) return false;
  const tx = adx / alen, ty = ady / alen;
  const a0 = 0, a1 = alen;
  const b0 = (b.start.x - a.start.x) * tx + (b.start.y - a.start.y) * ty;
  const b1 = (b.end.x - a.start.x) * tx + (b.end.y - a.start.y) * ty;
  const overlap = Math.max(0, Math.min(a1, Math.max(b0, b1)) - Math.max(a0, Math.min(b0, b1)));
  return overlap / Math.max(1, Math.min(alen, blen)) >= 0.55;
}

/**
 * Page-level diagnostic: rewards coherent T/corner joins, penalizes duplicated
 * corridors and unsupported interior crossings. It never selects or cuts panels.
 */
export function scorePageCorridorCompatibility(
  corridors: PanelBoundaryCorridor[],
  structure: CorridorStructureMetric[]
): PageCorridorCompatibility {
  const structureById = new Map(structure.map((item) => [item.corridorId, item]));
  const pairs: CorridorPairCompatibility[] = [];
  const junctions = new Map<number, number>();
  const duplicates = new Map<number, number>();
  const crossings = new Map<number, number>();

  for (let i = 0; i < corridors.length; i++) {
    for (let j = i + 1; j < corridors.length; j++) {
      const a = corridors[i], b = corridors[j];
      if (parallelOverlap(a, b)) {
        pairs.push({ corridorIds: [a.id, b.id], relation: 'parallel-overlap', score: -0.8 });
        duplicates.set(a.id, (duplicates.get(a.id) ?? 0) + 1);
        duplicates.set(b.id, (duplicates.get(b.id) ?? 0) + 1);
        continue;
      }
      const hit = segmentIntersection(a, b);
      if (!hit) {
        pairs.push({ corridorIds: [a.id, b.id], relation: 'disjoint', score: 0 });
        continue;
      }
      const endpointDistance = Math.min(hit.da, hit.db);
      const nearEndpoint = hit.da <= Math.max(28, a.width * 2.5) || hit.db <= Math.max(28, b.width * 2.5);
      if (nearEndpoint) {
        pairs.push({ corridorIds: [a.id, b.id], relation: 'junction', x: hit.x, y: hit.y, endpointDistance, score: 0.35 });
        junctions.set(a.id, (junctions.get(a.id) ?? 0) + 1);
        junctions.set(b.id, (junctions.get(b.id) ?? 0) + 1);
      } else {
        pairs.push({ corridorIds: [a.id, b.id], relation: 'crossing', x: hit.x, y: hit.y, endpointDistance, score: -0.55 });
        crossings.set(a.id, (crossings.get(a.id) ?? 0) + 1);
        crossings.set(b.id, (crossings.get(b.id) ?? 0) + 1);
      }
    }
  }

  const metrics = corridors.map((corridor) => {
    const baseScore = structureById.get(corridor.id)?.structuralScore ?? corridor.confidence;
    const junctionSupport = Math.min(0.18, (junctions.get(corridor.id) ?? 0) * 0.06);
    const duplicatePenalty = Math.min(0.35, (duplicates.get(corridor.id) ?? 0) * 0.18);
    const crossingPenalty = Math.min(0.45, (crossings.get(corridor.id) ?? 0) * 0.22);
    const pageScore = Math.max(0, Math.min(1, baseScore + junctionSupport - duplicatePenalty - crossingPenalty));
    return { corridorId: corridor.id, baseScore, junctionSupport, duplicatePenalty, crossingPenalty, pageScore };
  }).sort((a, b) => b.pageScore - a.pageScore);

  const total = metrics.reduce((sum, item) => sum + item.pageScore, 0);
  const coherenceScore = metrics.length ? total / metrics.length : 0;
  return { pairs, metrics, coherenceScore };
}
