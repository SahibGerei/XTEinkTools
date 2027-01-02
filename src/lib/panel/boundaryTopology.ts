import type { PanelBoundaryCandidate } from './boundaryGeometry';

export interface BoundaryIntersection {
  candidateIds: [number, number];
  x: number;
  y: number;
  angleDeg: number;
  kind: 'crossing' | 'tee' | 'corner';
  aEndpoint: boolean;
  bEndpoint: boolean;
}

export interface BoundaryJunctionCluster {
  candidateId: number;
  x: number;
  y: number;
  kind: 'crossing' | 'tee' | 'corner';
  partnerIds: number[];
  pairCount: number;
}

export interface CandidateTopologyMetric {
  candidateId: number;
  /** Number of spatially distinct intersection clusters on this candidate. */
  intersections: number;
  /** Raw pair count, retained to expose duplicate/noisy evidence. */
  pairIntersections: number;
  orthogonalIntersections: number;
  endpointIntersections: number;
  teeIntersections: number;
  cornerIntersections: number;
  crossingIntersections: number;
  frameEndpoints: number;
  junctionPurity: number;
  topologyScore: number;
}

function angleDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 180;
  return Math.min(d, 180 - d);
}

/**
 * Collapse near-identical Hough segments before counting topology.
 * Parallel gutter edges remain separate because their normal distance
 * exceeds the small duplicate tolerance.
 */
export function deduplicateBoundaryCandidates(
  candidates: PanelBoundaryCandidate[],
  options: { angleToleranceDeg?: number; lineTolerancePx?: number; overlapRatio?: number } = {}
): PanelBoundaryCandidate[] {
  const angleTolerance = options.angleToleranceDeg ?? 2.5;
  const lineTolerance = options.lineTolerancePx ?? 6;
  const overlapRatio = options.overlapRatio ?? 0.7;
  const ordered = [...candidates].sort((a, b) => b.confidence - a.confidence);
  const kept: PanelBoundaryCandidate[] = [];

  const geometry = (candidate: PanelBoundaryCandidate) => {
    const angle = ((candidate.orientationDeg - 90) * Math.PI) / 180;
    let nx = Math.cos(angle), ny = Math.sin(angle);
    if (Math.abs(ny) > Math.abs(nx) ? ny < 0 : nx < 0) { nx = -nx; ny = -ny; }
    const tx = -ny, ty = nx;
    const mx = (candidate.start.x + candidate.end.x) / 2;
    const my = (candidate.start.y + candidate.end.y) / 2;
    const offset = mx * nx + my * ny;
    const a = candidate.start.x * tx + candidate.start.y * ty;
    const b = candidate.end.x * tx + candidate.end.y * ty;
    return { offset, lo: Math.min(a, b), hi: Math.max(a, b) };
  };

  for (const candidate of ordered) {
    const g = geometry(candidate);
    const duplicate = kept.some((other) => {
      if (angleDistance(candidate.orientationDeg, other.orientationDeg) > angleTolerance) return false;
      const o = geometry(other);
      if (Math.abs(g.offset - o.offset) > lineTolerance) return false;
      const overlap = Math.max(0, Math.min(g.hi, o.hi) - Math.max(g.lo, o.lo));
      const shorter = Math.min(g.hi - g.lo, o.hi - o.lo);
      return shorter > 0 && overlap / shorter >= overlapRatio;
    });
    if (!duplicate) kept.push(candidate);
  }
  return kept.sort((a, b) => a.id - b.id);
}

interface CandidateEvent {
  x: number;
  y: number;
  partnerId: number;
  angleDeg: number;
  kind: 'crossing' | 'tee' | 'corner';
  endpoint: boolean;
}

function clusterCandidateEvents(
  candidateId: number,
  events: CandidateEvent[],
  tolerancePx: number
): BoundaryJunctionCluster[] {
  const ordered = [...events].sort((a, b) => a.x - b.x || a.y - b.y);
  const clusters: Array<{ events: CandidateEvent[]; x: number; y: number }> = [];
  for (const event of ordered) {
    let best: typeof clusters[number] | undefined;
    let bestDistance = Infinity;
    for (const cluster of clusters) {
      const distance = Math.hypot(event.x - cluster.x, event.y - cluster.y);
      if (distance <= tolerancePx && distance < bestDistance) {
        best = cluster;
        bestDistance = distance;
      }
    }
    if (best) {
      best.events.push(event);
      best.x = best.events.reduce((sum, item) => sum + item.x, 0) / best.events.length;
      best.y = best.events.reduce((sum, item) => sum + item.y, 0) / best.events.length;
    } else {
      clusters.push({ events: [event], x: event.x, y: event.y });
    }
  }

  return clusters.map((cluster) => {
    const kinds = cluster.events.map((event) => event.kind);
    const kind = kinds.includes('corner') ? 'corner'
      : kinds.includes('tee') ? 'tee'
      : 'crossing';
    return {
      candidateId,
      x: cluster.x,
      y: cluster.y,
      kind,
      partnerIds: [...new Set(cluster.events.map((event) => event.partnerId))].sort((a, b) => a - b),
      pairCount: cluster.events.length,
    };
  });
}

export interface PanelBoundaryTopology {
  /** Original pairwise intersections, intentionally retained for audit. */
  intersections: BoundaryIntersection[];
  /** Spatially clustered nodes, one list entry per candidate/node association. */
  uniqueJunctions: BoundaryJunctionCluster[];
  metrics: CandidateTopologyMetric[];
}

/** Diagnostic-only segment topology; it does not select or cut panels. */
export function analyzePanelBoundaryTopology(
  candidates: PanelBoundaryCandidate[],
  width: number,
  height: number,
  options: { junctionTolerancePx?: number } = {}
): PanelBoundaryTopology {
  const tolerancePx = options.junctionTolerancePx ?? 10;
  const uniqueCandidates = deduplicateBoundaryCandidates(candidates);
  const intersections: BoundaryIntersection[] = [];
  const events = new Map<number, CandidateEvent[]>();
  for (const candidate of uniqueCandidates) events.set(candidate.id, []);

  for (let i = 0; i < uniqueCandidates.length; i++) {
    const a = uniqueCandidates[i];
    const ax = a.end.x - a.start.x;
    const ay = a.end.y - a.start.y;
    for (let j = i + 1; j < uniqueCandidates.length; j++) {
      const b = uniqueCandidates[j];
      const bx = b.end.x - b.start.x;
      const by = b.end.y - b.start.y;
      const denominator = ax * by - ay * bx;
      if (Math.abs(denominator) < 1e-6) continue;
      const dx = b.start.x - a.start.x;
      const dy = b.start.y - a.start.y;
      const ta = (dx * by - dy * bx) / denominator;
      const tb = (dx * ay - dy * ax) / denominator;
      if (ta < -0.015 || ta > 1.015 || tb < -0.015 || tb > 1.015) continue;

      const x = a.start.x + ta * ax;
      const y = a.start.y + ta * ay;
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const rawAngle = Math.abs(a.orientationDeg - b.orientationDeg) % 180;
      const angleDeg = Math.min(rawAngle, 180 - rawAngle);
      const aEndpoint = ta <= 0.08 || ta >= 0.92;
      const bEndpoint = tb <= 0.08 || tb >= 0.92;
      const kind = aEndpoint && bEndpoint ? 'corner'
        : aEndpoint || bEndpoint ? 'tee'
        : 'crossing';
      intersections.push({ candidateIds: [a.id, b.id], x, y, angleDeg, kind, aEndpoint, bEndpoint });

      events.get(a.id)!.push({ x, y, partnerId: b.id, angleDeg, kind, endpoint: aEndpoint });
      events.get(b.id)!.push({ x, y, partnerId: a.id, angleDeg, kind, endpoint: bEndpoint });
    }
  }

  const uniqueJunctions = uniqueCandidates.flatMap((candidate) =>
    clusterCandidateEvents(candidate.id, events.get(candidate.id)!, tolerancePx)
  );
  const margin = Math.max(8, Math.min(width, height) * 0.025);
  const metrics = uniqueCandidates.map((candidate) => {
    const candidateEvents = events.get(candidate.id)!;
    const clusters = uniqueJunctions.filter((junction) => junction.candidateId === candidate.id);
    const orthogonalIntersections = clusters.filter((cluster) =>
      candidateEvents.some((event) =>
        cluster.partnerIds.includes(event.partnerId) &&
        Math.hypot(event.x - cluster.x, event.y - cluster.y) <= tolerancePx &&
        event.angleDeg >= 30 && event.angleDeg <= 150
      )
    ).length;
    const endpointIntersections = clusters.filter((cluster) =>
      candidateEvents.some((event) => event.endpoint &&
        Math.hypot(event.x - cluster.x, event.y - cluster.y) <= tolerancePx)
    ).length;
    const teeIntersections = clusters.filter((cluster) => cluster.kind === 'tee').length;
    const cornerIntersections = clusters.filter((cluster) => cluster.kind === 'corner').length;
    const crossingIntersections = clusters.filter((cluster) => cluster.kind === 'crossing').length;
    const frameEndpoints = [candidate.start, candidate.end].filter((point) =>
      point.x <= margin || point.x >= width - 1 - margin ||
      point.y <= margin || point.y >= height - 1 - margin
    ).length;
    const junctionCount = teeIntersections + cornerIntersections;
    const junctionPurity = junctionCount / Math.max(1, junctionCount + crossingIntersections);
    const junctionSupport = junctionCount / (junctionCount + 6);
    const frameSupport = frameEndpoints > 0 ? 1 : 0.75;
    const topologyScore = junctionPurity * junctionSupport * frameSupport;
    return {
      candidateId: candidate.id,
      intersections: clusters.length,
      pairIntersections: candidateEvents.length,
      orthogonalIntersections,
      endpointIntersections,
      teeIntersections,
      cornerIntersections,
      crossingIntersections,
      frameEndpoints,
      junctionPurity,
      topologyScore,
    };
  }).sort((a, b) =>
    b.topologyScore - a.topologyScore ||
    b.teeIntersections - a.teeIntersections ||
    b.cornerIntersections - a.cornerIntersections
  );

  return { intersections, uniqueJunctions, metrics };
}
