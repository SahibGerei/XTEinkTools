import type { PanelBoundaryCorridor } from './boundaryCorridors';
import type { PanelBoundaryTopology } from './boundaryTopology';

export interface CorridorStructureMetric {
  corridorId: number;
  endpointJunctions: number;
  internalJunctions: number;
  internalCrossings: number;
  endpointSupport: number;
  crossingRate: number;
  structuralScore: number;
}

/**
 * Diagnostic-only structural evidence for paired gutter corridors.
 * Junctions near corridor ends can indicate a panel-boundary T/corner;
 * repeated crossings through the middle are more likely to be artwork noise.
 */
export function scoreBoundaryCorridorStructure(
  corridors: PanelBoundaryCorridor[],
  topology: PanelBoundaryTopology
): CorridorStructureMetric[] {
  return corridors.map((corridor) => {
    const dx = corridor.end.x - corridor.start.x;
    const dy = corridor.end.y - corridor.start.y;
    const span = Math.hypot(dx, dy);
    if (span < 1) {
      return {
        corridorId: corridor.id, endpointJunctions: 0, internalJunctions: 0,
        internalCrossings: 0, endpointSupport: 0, crossingRate: 0,
        structuralScore: corridor.confidence * 0.5,
      };
    }
    const tx = dx / span;
    const ty = dy / span;
    const endpointWindow = Math.max(24, Math.min(64, corridor.width * 2.5));
    const relevant = topology.intersections.filter((item) =>
      item.candidateIds.some((id) => corridor.edgeIds.includes(id))
    );
    const nodes: Array<{ along: number; kind: string; x: number; y: number }> = [];
    for (const item of relevant) {
      if (nodes.some((node) => Math.hypot(node.x - item.x, node.y - item.y) <= 12)) continue;
      const along = (item.x - corridor.start.x) * tx + (item.y - corridor.start.y) * ty;
      if (along < -12 || along > span + 12) continue;
      nodes.push({ along, kind: item.kind, x: item.x, y: item.y });
    }
    const endpoint = nodes.filter((node) =>
      node.kind !== 'crossing' && Math.min(Math.abs(node.along), Math.abs(span - node.along)) <= endpointWindow
    );
    const internal = nodes.filter((node) => !endpoint.includes(node));
    const internalCrossings = internal.filter((node) => node.kind === 'crossing').length;
    const endpointSupport = Math.min(1, endpoint.length / 2);
    const crossingRate = internal.length ? internalCrossings / internal.length : 0;
    const structuralScore = corridor.confidence * (0.55 + 0.45 * endpointSupport) * (1 - 0.3 * crossingRate);
    return {
      corridorId: corridor.id,
      endpointJunctions: endpoint.length,
      internalJunctions: internal.length,
      internalCrossings,
      endpointSupport,
      crossingRate,
      structuralScore,
    };
  }).sort((a, b) => b.structuralScore - a.structuralScore);
}
