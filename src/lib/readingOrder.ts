export interface ReadingRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface VisualRow<T> {
  top: number;
  bottom: number;
  items: T[];
}

function height(rect: Pick<ReadingRect, 'top' | 'bottom'>): number {
  return Math.max(1, rect.bottom - rect.top);
}

function verticalOverlapRatio(
  a: Pick<ReadingRect, 'top' | 'bottom'>,
  b: Pick<ReadingRect, 'top' | 'bottom'>
): number {
  const overlap = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return overlap / Math.min(height(a), height(b));
}

/**
 * Orders regions top-to-bottom, then left-to-right for comics or right-to-left
 * for manga. Slightly staggered boxes are clustered into the same visual row
 * using vertical overlap and center distance rather than their top coordinate.
 */
export function sortVisualReadingOrder<T>(
  items: readonly T[],
  getRect: (item: T) => ReadingRect,
  rtl = false
): T[] {
  const sorted = [...items].sort((a, b) => {
    const ar = getRect(a);
    const br = getRect(b);
    return (
      (ar.top + ar.bottom) / 2 - (br.top + br.bottom) / 2 ||
      ar.top - br.top ||
      (rtl ? br.right - ar.right : ar.left - br.left)
    );
  });

  const rows: VisualRow<T>[] = [];
  for (const item of sorted) {
    const rect = getRect(item);
    const center = (rect.top + rect.bottom) / 2;
    let bestRow: VisualRow<T> | undefined;
    let bestScore = -Infinity;

    for (const row of rows) {
      const rowHeight = Math.max(1, row.bottom - row.top);
      const rowCenter = (row.top + row.bottom) / 2;
      const overlap = verticalOverlapRatio(rect, row);
      const centerDistance = Math.abs(center - rowCenter);
      const centerLimit = Math.max(height(rect), rowHeight) * 0.38;
      if (overlap < 0.28 && centerDistance > centerLimit) continue;

      const score = overlap - centerDistance / Math.max(height(rect), rowHeight);
      if (score > bestScore) {
        bestScore = score;
        bestRow = row;
      }
    }

    if (bestRow) {
      bestRow.items.push(item);
      bestRow.top = Math.min(bestRow.top, rect.top);
      bestRow.bottom = Math.max(bestRow.bottom, rect.bottom);
    } else {
      rows.push({ top: rect.top, bottom: rect.bottom, items: [item] });
    }
  }

  rows.sort((a, b) => a.top - b.top || a.bottom - b.bottom);
  const result: T[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => {
      const ar = getRect(a);
      const br = getRect(b);
      return rtl
        ? br.right - ar.right || ar.top - br.top
        : ar.left - br.left || ar.top - br.top;
    });
    result.push(...row.items);
  }
  return result;
}
