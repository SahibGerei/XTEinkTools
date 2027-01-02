import type { PanelBoundaryCandidate } from './boundaryGeometry';

export interface BoundaryIntersection {
  candidateIds: [number, number];
  x: number;
  y: number;
  angleDeg: number;
  nearEndpoint: boolean;
}

export interface CandidateTopologyMetric {
  candidateId: number;
  intersections: number;
  orthogonalIntersections: number;
  endpointIntersections: number;
  frameEndpoints: number;
  topologyScore: number;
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
  const intersections: BoundaryIntersection[] = [];
  const counts = new Map<number, { all: number; orthogonal: number; endpoint: number }>();
  for (const candidate of candidates) counts.set(candidate.id, { all: 0, orthogonal: 0, endpoint: 0 });

  for (let i = 0; i < candidates.length; i++) {
    const a = candidates[i];
    const ax = a.end.x - a.start.x;
    const ay = a.end.y - a.start.y;
    for (let j = i + 1; j < candidates.length; j++) {
      const b = candidates[j];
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
      const nearEndpoint = ta <= 0.08 || ta >= 0.92 || tb <= 0.08 || tb >= 0.92;
      intersections.push({ candidateIds: [a.id, b.id], x, y, angleDeg, nearEndpoint });
      for (const id of [a.id, b.id]) {
        const metric = counts.get(id)!;
        metric.all++;
        if (angleDeg >= 30 && angleDeg <= 150) metric.orthogonal++;
        if (nearEndpoint) metric.endpoint++;
      }
    }
  }

  const margin = Math.max(8, Math.min(width, height) * 0.025);
  const metrics = candidates.map((candidate) => {
    const count = counts.get(candidate.id)!;
    const frameEndpoints = [candidate.start, candidate.end].filter((point) =>
      point.x <= margin || point.x >= width - 1 - margin ||
      point.y <= margin || point.y >= height - 1 - margin
    ).length;
    const topologyScore = Math.min(1,
      count.orthogonal * 0.22 + count.endpoint * 0.08 + frameEndpoints * 0.12
    );
    return {
      candidateId: candidate.id,
      intersections: count.all,
      orthogonalIntersections: count.orthogonal,
      endpointIntersections: count.endpoint,
      frameEndpoints,
      topologyScore,
    };
  }).sort((a, b) => b.topologyScore - a.topologyScore || b.orthogonalIntersections - a.orthogonalIntersections);

  return { intersections, metrics };
}
