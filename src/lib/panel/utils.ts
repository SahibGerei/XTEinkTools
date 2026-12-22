import type { PanelRegion } from '../types';

export function grayAtArgb(argb: Uint32Array, width: number, height: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
  const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
  const c = argb[cy * width + cx];
  return (((((c >>> 16) & 255) * 299) + (((c >>> 8) & 255) * 587) + ((c & 255) * 114)) / 1000) | 0;
}

export function imageDataToArgb(data: Uint8ClampedArray, width: number, height: number): Uint32Array {
  const count = width * height;
  const argb = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    argb[i] = ((data[p + 3] << 24) | (data[p] << 16) | (data[p + 1] << 8) | data[p + 2]) >>> 0;
  }
  return argb;
}

export function regionWidth(r: PanelRegion): number {
  return r.right - r.left;
}

export function regionHeight(r: PanelRegion): number {
  return r.bottom - r.top;
}

export function regionArea(r: PanelRegion): number {
  return Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
}
