import type { DitherWorkerRequest, DitherWorkerResponse } from './dither.worker';
import type { DitherAlgo, OutputMode } from './types';

let workerInstance: Worker | null = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map<
  number,
  { resolve: (res: DitherWorkerResponse) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./dither.worker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (event: MessageEvent<DitherWorkerResponse>) => {
        const msg = event.data;
        const entry = pending.get(msg.id);
        if (!entry) return;
        pending.delete(msg.id);
        entry.resolve(msg);
      };
      workerInstance.onerror = (err) => {
        const error = new Error(err.message || 'Dither worker error');
        for (const [, entry] of pending) entry.reject(error);
        pending.clear();
        workerInstance = null;
        workerFailed = true;
      };
    } catch {
      workerFailed = true;
      return null;
    }
  }
  return workerInstance;
}

/**
 * Runs grayscale + dithering + quantization inside a Web Worker using transferable buffers.
 * Returns null if Web Workers are unavailable so callers can gracefully fall back synchronously.
 */
export async function runDitherWorker(
  imageData: ImageData,
  mode: OutputMode,
  dither: DitherAlgo
): Promise<ImageData | null> {
  const worker = getWorker();
  if (!worker) return null;

  const copy = new Uint8ClampedArray(imageData.data);
  const id = nextId++;
  try {
    const res = await new Promise<DitherWorkerResponse>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      const req: DitherWorkerRequest = {
        id,
        rgbaBuffer: copy.buffer,
        width: imageData.width,
        height: imageData.height,
        mode,
        dither,
      };
      worker.postMessage(req, [req.rgbaBuffer]);
    });
    if (!res.ok) return null;
    return new ImageData(new Uint8ClampedArray(res.rgbaBuffer), imageData.width, imageData.height);
  } catch {
    return null;
  }
}
