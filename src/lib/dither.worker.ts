import type { DitherAlgo, OutputMode } from './types';

export interface DitherWorkerRequest {
  id: number;
  rgbaBuffer: ArrayBuffer;
  width: number;
  height: number;
  mode: OutputMode;
  dither: DitherAlgo;
}

export interface DitherWorkerSuccess {
  id: number;
  ok: true;
  rgbaBuffer: ArrayBuffer;
}

export interface DitherWorkerError {
  id: number;
  ok: false;
  error: string;
}

export type DitherWorkerResponse = DitherWorkerSuccess | DitherWorkerError;

function diffuseGray(
  a: Int32Array,
  w: number,
  h: number,
  levels: number,
  algo: DitherAlgo
): void {
  if (algo === 'None') return;

  let dx: number[];
  let dy: number[];
  let weights: number[];
  let denom: number;

  if (algo === 'Atkinson') {
    dx = [1, 2, -1, 0, 1, 0];
    dy = [0, 0, 1, 1, 1, 2];
    weights = [1, 1, 1, 1, 1, 1];
    denom = 8;
  } else if (algo === 'Floyd-Steinberg') {
    dx = [1, -1, 0, 1];
    dy = [0, 1, 1, 1];
    weights = [7, 3, 5, 1];
    denom = 16;
  } else {
    // Stucki (12 taps, sum = 42)
    dx = [1, 2, -2, -1, 0, 1, 2, -2, -1, 0, 1, 2];
    dy = [0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2];
    weights = [8, 4, 2, 4, 8, 4, 2, 1, 2, 4, 2, 1];
    denom = 42;
  }

  const maxLevel = levels - 1;
  const kLen = dx.length;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let old = a[i];
      if (old < 0) old = 0;
      else if (old > 255) old = 255;
      const q = ((old * maxLevel + 127) / 255) | 0;
      const newV = ((q * 255) / maxLevel) | 0;
      const err = old - newV;
      a[i] = newV;
      for (let k = 0; k < kLen; k++) {
        const nx = x + dx[k];
        const ny = y + dy[k];
        if (nx >= 0 && nx < w && ny >= 0 && ny < h) {
          const ni = ny * w + nx;
          let nv = a[ni] + (((err * weights[k]) / denom) | 0);
          if (nv < 0) nv = 0;
          else if (nv > 255) nv = 255;
          a[ni] = nv;
        }
      }
    }
  }
}

self.onmessage = (event: MessageEvent<DitherWorkerRequest>) => {
  const { id, rgbaBuffer, width, height, mode, dither } = event.data;
  try {
    const data = new Uint8ClampedArray(rgbaBuffer);
    const count = width * height;
    const gray = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      const p = i * 4;
      gray[i] = ((data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000) | 0;
    }

    const is2 = mode.startsWith('2');
    if (dither !== 'None') {
      diffuseGray(gray, width, height, is2 ? 4 : 2, dither);
    }

    for (let i = 0; i < count; i++) {
      const g = gray[i];
      const value = is2
        ? g < 42
          ? 0
          : g < 127
            ? 85
            : g < 212
              ? 170
              : 255
        : g >= 128
          ? 255
          : 0;
      const p = i * 4;
      data[p] = value;
      data[p + 1] = value;
      data[p + 2] = value;
      data[p + 3] = 255;
    }

    const msg: DitherWorkerSuccess = { id, ok: true, rgbaBuffer: data.buffer };
    (self as unknown as Worker).postMessage(msg, [msg.rgbaBuffer]);
  } catch (err) {
    const msg: DitherWorkerError = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(msg);
  }
};
