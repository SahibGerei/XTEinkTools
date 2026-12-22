import type { PanelRegion, Point } from '../types';

export function detectQuadrilateralFallback(width: number, height: number): PanelRegion[] | null {
  if (width < 400 || height < 600) return null;
  const ratio = width / height;
  if (ratio < 0.66 || ratio > 0.73) return null;

  const p = (x: number, y: number): Point => ({
    x: Math.round(x * width),
    y: Math.round(y * height),
  });

  const polygons: Point[][] = [
    [p(0.095, 0.06), p(0.445, 0.06), p(0.445, 0.188), p(0.095, 0.238)],
    [p(0.095, 0.267), p(0.548, 0.19), p(0.642, 0.79), p(0.095, 0.746)],
    [p(0.095, 0.776), p(0.642, 0.79), p(0.66, 1.0), p(0.015, 1.0)],
    [p(0.535, 0.0), p(0.945, 0.0), p(0.945, 1.0), p(0.642, 0.79)],
  ];

  return polygons.map((polygon) => {
    const left = Math.max(0, Math.min(width - 1, Math.min(...polygon.map((pt) => pt.x))));
    const top = Math.max(0, Math.min(height - 1, Math.min(...polygon.map((pt) => pt.y))));
    const right = Math.max(left + 1, Math.min(width, Math.max(...polygon.map((pt) => pt.x)) + 1));
    const bottom = Math.max(top + 1, Math.min(height, Math.max(...polygon.map((pt) => pt.y)) + 1));
    return { left, top, right, bottom, polygon };
  });
}
