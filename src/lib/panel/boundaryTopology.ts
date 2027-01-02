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

export interface CandidateTopologyMetric {
  candidateId: number;
  intersections: number;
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
    if (nx < -1e-8 || (Math.abs(nx) <= 1e-8 && ny < 0)) { nx = -nx; ny = -ny; }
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

export interface PanelBoundaryTopology {
  intersections: BoundaryIntersection[];
  metrics: CandidateTopologyMetric[];
}

/** Diagnostic-only segment topology; it does not select or cut panels. */
export function analyzePanelBoundaryTopology(
  candidates: PanelBoundaryCandidate[],
  width: number,
  height: number
): PanelBoundaryTopology {
  const uniqueCandidates = deduplicateBoundaryCandidates(candidates);
  const intersections: BoundaryIntersection[] = [];
  const counts = new Map<number, {
    all: number; orthogonal: number; endpoint: number;
    tee: number; corner: number; crossing: number;
  }>();
  for (const candidate of uniqueCandidates) {
    counts.set(candidate.id, { all: 0, orthogonal: 0, endpoint: 0, tee: 0, corner: 0, crossing: 0 });
  }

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

      const aMetric = counts.get(a.id)!;
      const bMetric = counts.get(b.id)!;
      for (const [metric, isEndpoint] of [[aMetric, aEndpoint], [bMetric, bEndpoint]] as const) {
        metric.all++;
        if (angleDeg >= 30 && angleDeg <= 150) metric.orthogonal++;
        if (isEndpoint) metric.endpoint++;
        if (kind === 'tee') metric.tee++;
        else if (kind === 'corner') metric.corner++;
        else metric.crossing++;
      }
    }
  }

  const margin = Math.max(8, Math.min(width, height) * 0.025);
  const metrics = uniqueCandidates.map((candidate) => {
    const count = counts.get(candidate.id)!;
    const frameEndpoints = [candidate.start, candidate.end].filter((point) =>
      point.x <= margin || point.x >= width - 1 - margin ||
      point.y <= margin || point.y >= height - 1 - margin
    ).length;
    // Interior X-crossings are common in artwork and should not count as panel
    // junction evidence. Prefer T-junctions and shared corners instead.
    const junctionCount = count.tee + count.corner;
    const junctionPurity = junctionCount / Math.max(1, junctionCount + count.crossing);
    // Use a ratio instead of an unbounded junction sum: dense artwork can
    // create many accidental T contacts and must not saturate every score.
    const junctionSupport = junctionCount / (junctionCount + 6);
    const frameSupport = frameEndpoints > 0 ? 1 : 0.75;
    const topologyScore = junctionPurity * junctionSupport * frameSupport;
    return {
      candidateId: candidate.id,
      intersections: count.all,
      orthogonalIntersections: count.orthogonal,
      endpointIntersections: count.endpoint,
      teeIntersections: count.tee,
      cornerIntersections: count.corner,
      crossingIntersections: count.crossing,
      frameEndpoints,
      junctionPurity,
      topologyScore,
    };
  }).sort((a, b) =>
    b.topologyScore - a.topologyScore ||
    b.teeIntersections - a.teeIntersections ||
    b.cornerIntersections - a.cornerIntersections
  );

  return { intersections, metrics };
}
