import type { PanelRegion } from '../types';

export function mergeHorizontalBands(
  width: number,
  height: number,
  regions: PanelRegion[]
): PanelRegion[] {
  if (width <= 0 || height <= 0 || regions.length < 2 || regions.length > 5) {
    return regions;
  }

  const sorted = [...regions].sort((a, b) => a.top - b.top || a.left - b.left);
  const groups: PanelRegion[][] = [];

  for (const region of sorted) {
    const matching = groups.find((members) =>
      members.some((existing) => {
        const overlap = Math.max(
          0,
          Math.min(existing.bottom, region.bottom) - Math.max(existing.top, region.top)
        );
        const shorter = Math.max(
          1,
          Math.min(existing.bottom - existing.top, region.bottom - region.top)
        );
        return overlap / shorter >= 0.7;
      })
    );
    if (!matching) groups.push([region]);
    else matching.push(region);
  }

  const output: PanelRegion[] = [];
  let mergedAny = false;

  for (const members of groups) {
    const left = Math.min(...members.map((m) => m.left));
    const right = Math.max(...members.map((m) => m.right));
    const top = Math.min(...members.map((m) => m.top));
    const bottom = Math.max(...members.map((m) => m.bottom));
    const horizontalCoverage = (right - left) / width;

    const hasSideBySide =
      members.length >= 2 &&
      members.some((a) =>
        members.some(
          (b) =>
            a !== b &&
            Math.min(a.right, b.right) - Math.max(a.left, b.left) <
              Math.min(a.right - a.left, b.right - b.left) * 0.55
        )
      );

    if (hasSideBySide && horizontalCoverage >= 0.8 && bottom - top >= height * 0.12) {
      output.push({
        left: 0,
        top: Math.max(0, top),
        right: width,
        bottom: Math.min(height, bottom),
      });
      mergedAny = true;
    } else {
      output.push(...members);
    }
  }

  if (!mergedAny) return regions;
  return output.sort((a, b) => a.top - b.top || a.left - b.left);
}
