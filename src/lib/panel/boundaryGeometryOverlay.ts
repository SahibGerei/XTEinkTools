import type { PanelBoundaryCandidate } from './boundaryGeometry';

/**
 * Draws diagnostic boundary candidates over an image-sized canvas.
 * Coordinates are in source-image pixels; scale the context beforehand if needed.
 * Green = stronger candidate, amber = tentative candidate.
 */
export function drawPanelBoundaryOverlay(
  context: CanvasRenderingContext2D,
  candidates: PanelBoundaryCandidate[]
): void {
  context.save();
  context.lineCap = 'round';
  context.font = 'bold 13px sans-serif';
  context.textBaseline = 'bottom';

  for (const candidate of candidates) {
    const strong = candidate.confidence >= 0.55;
    const color = strong ? '#22c55e' : '#f59e0b';
    context.strokeStyle = color;
    context.fillStyle = color;
    context.lineWidth = strong ? 4 : 3;
    context.setLineDash(candidate.gapRatio > 0.08 ? [12, 7] : []);

    context.beginPath();
    context.moveTo(candidate.start.x, candidate.start.y);
    context.lineTo(candidate.end.x, candidate.end.y);
    context.stroke();

    context.setLineDash([]);
    for (const point of [candidate.start, candidate.end]) {
      context.beginPath();
      context.arc(point.x, point.y, 5, 0, Math.PI * 2);
      context.fill();
    }

    const label = `#${candidate.id} ${Math.round(candidate.confidence * 100)}% · gap ${Math.round(candidate.gapRatio * 100)}%`;
    const midpointX = (candidate.start.x + candidate.end.x) / 2;
    const midpointY = (candidate.start.y + candidate.end.y) / 2;
    const metrics = context.measureText(label);
    context.fillStyle = 'rgba(0, 0, 0, 0.78)';
    context.fillRect(midpointX - 4, midpointY - 22, metrics.width + 8, 20);
    context.fillStyle = color;
    context.fillText(label, midpointX, midpointY - 5);
  }

  context.restore();
}
