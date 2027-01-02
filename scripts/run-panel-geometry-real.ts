import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectPanelBoundaryGeometry } from '../src/lib/panel/boundaryGeometry';
import { groupBoundaryCorridors } from '../src/lib/panel/boundaryCorridors';
import { analyzePanelBoundaryTopology } from '../src/lib/panel/boundaryTopology';
import { scoreBoundaryCorridorStructure } from '../src/lib/panel/boundaryCorridorStructure';
import { scorePageCorridorCompatibility } from '../src/lib/panel/pageCorridorCompatibility';

type Fixture = { name: string; width: number; height: number; raw: string };
const root = 'panel-geometry-work';
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')) as Fixture[];
const results = [];

for (const fixture of manifest) {
  const bytes = readFileSync(join(root, fixture.raw));
  const expectedBytes = fixture.width * fixture.height * 4;
  if (bytes.length !== expectedBytes) {
    throw new Error(`${fixture.name}: expected ${expectedBytes} RGBA bytes, got ${bytes.length}`);
  }

  const pixels = new Uint32Array(fixture.width * fixture.height);
  for (let i = 0, p = 0; i < pixels.length; i++, p += 4) {
    pixels[i] = (
      (bytes[p + 3] << 24) |
      (bytes[p] << 16) |
      (bytes[p + 1] << 8) |
      bytes[p + 2]
    ) >>> 0;
  }

  const candidates = detectPanelBoundaryGeometry(fixture.width, fixture.height, pixels, { maxCandidates: 120, maxPeaks: 180 });
  const topology = analyzePanelBoundaryTopology(candidates, fixture.width, fixture.height);
  const grouping = groupBoundaryCorridors(candidates, fixture.width, fixture.height, pixels);
  const corridorStructure = scoreBoundaryCorridorStructure(grouping.corridors, topology);
  const pageCompatibility = scorePageCorridorCompatibility(grouping.corridors, corridorStructure);
  results.push({
    name: fixture.name,
    width: fixture.width,
    height: fixture.height,
    candidateCount: candidates.length,
    corridorCount: grouping.corridors.length,
    frameCandidateIds: grouping.frameCandidateIds,
    unpairedCandidateIds: grouping.unpairedCandidateIds,
    candidates,
    corridors: grouping.corridors,
    corridorStructure,
    topology,
  });
  const uniqueNodes = topology.uniqueJunctions.length;
  const rawPairs = topology.intersections.length;
  const strongest = pageCompatibility.metrics.slice(0, 3).map((item) => `G${item.corridorId}: ${item.pageScore.toFixed(3)} (join=+${item.junctionSupport.toFixed(2)}, dup=-${item.duplicatePenalty.toFixed(2)}, cross=-${item.crossingPenalty.toFixed(2)})`).join('; ');
  console.log(`${fixture.name}: ${candidates.length} candidates, ${grouping.corridors.length} paired corridors, ${rawPairs} raw pairs, ${uniqueNodes} candidate-node clusters, ${grouping.frameCandidateIds.length} frame-like lines; page coherence ${pageCompatibility.coherenceScore.toFixed(3)}; page leaders: ${strongest}`);
}

writeFileSync(join(root, 'results.json'), JSON.stringify(results, null, 2));
