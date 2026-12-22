import type { PanelRegion } from '../types';

export function screenRatioHorizontalFallback(
  pageWidth: number,
  pageHeight: number,
  screenWidth = 800,
  screenHeight = 480
): PanelRegion[] {
  const screenAspect = screenWidth / screenHeight;
  const estimated = Math.round((pageHeight * screenAspect) / pageWidth);
  const count = Math.max(3, Math.min(4, estimated));

  const regions: PanelRegion[] = [];
  for (let i = 0; i < count; i++) {
    const top = Math.floor((pageHeight * i) / count);
    const bottom = Math.floor((pageHeight * (i + 1)) / count);
    regions.push({ left: 0, top, right: pageWidth, bottom });
  }
  return regions;
}
