import * as ort from 'onnxruntime-web/wasm';

const MODEL_INPUT_SIZE = 640;

let session: ort.InferenceSession | null = null;
let sessionPromise: Promise<ort.InferenceSession> | null = null;

export interface BubbleWorkerInitRequest {
  id: number;
  type: 'init';
  modelBuffer: ArrayBuffer;
  wasmBuffer: ArrayBuffer;
}

export interface BubbleWorkerDetectRequest {
  id: number;
  type: 'detect';
  chwBuffer: ArrayBuffer;
  origW: number;
  origH: number;
  modelBuffer?: ArrayBuffer;
  wasmBuffer?: ArrayBuffer;
}

export type BubbleWorkerRequest = BubbleWorkerInitRequest | BubbleWorkerDetectRequest;

export interface BubbleWorkerSuccessResponse {
  id: number;
  ok: true;
  initialized?: boolean;
  labels?: number[];
  boxes?: Float32Array;
  scores?: Float32Array;
  inferenceMs?: number;
}

export interface BubbleWorkerErrorResponse {
  id: number;
  ok: false;
  error: string;
  missingModel?: boolean;
}

export type BubbleWorkerResponse = BubbleWorkerSuccessResponse | BubbleWorkerErrorResponse;

async function ensureSession(
  modelBuffer?: ArrayBuffer,
  wasmBuffer?: ArrayBuffer,
  forceReload = false
): Promise<ort.InferenceSession> {
  if (forceReload) {
    session = null;
    sessionPromise = null;
  }
  if (session) return session;
  if (sessionPromise) return sessionPromise;

  if (!modelBuffer || !wasmBuffer) {
    throw new Error('ONNX model or WASM runtime buffer not initialized');
  }

  sessionPromise = (async () => {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmBinary = wasmBuffer;
    const modelBytes = new Uint8Array(modelBuffer);
    const created = await ort.InferenceSession.create(modelBytes, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
    session = created;
    return created;
  })().catch((err) => {
    sessionPromise = null;
    session = null;
    throw err;
  });

  return sessionPromise;
}

self.onmessage = async (event: MessageEvent<BubbleWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'init') {
      await ensureSession(req.modelBuffer, req.wasmBuffer, true);
      const msg: BubbleWorkerSuccessResponse = { id: req.id, ok: true, initialized: true };
      (self as unknown as Worker).postMessage(msg);
      return;
    }

    const activeSession = await ensureSession(req.modelBuffer, req.wasmBuffer, false);
    const chw = new Float32Array(req.chwBuffer);
    const t0 = performance.now();
    const outputs = await activeSession.run({
      images: new ort.Tensor('float32', chw, [1, 3, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE]),
      orig_target_sizes: new ort.Tensor(
        'int64',
        BigInt64Array.from([BigInt(req.origW), BigInt(req.origH)]),
        [1, 2]
      ),
    });
    const inferenceMs = performance.now() - t0;

    if (!outputs.labels || !outputs.boxes || !outputs.scores) {
      throw new Error('Unexpected ONNX model outputs: expected labels, boxes, scores');
    }

    const rawLabels = outputs.labels.data as BigInt64Array | Int32Array | Float32Array;
    const labels = new Array<number>(rawLabels.length);
    for (let i = 0; i < rawLabels.length; i++) labels[i] = Number(rawLabels[i]);

    const boxes = new Float32Array(outputs.boxes.data as Float32Array);
    const scores = new Float32Array(outputs.scores.data as Float32Array);

    const msg: BubbleWorkerSuccessResponse = {
      id: req.id,
      ok: true,
      labels,
      boxes,
      scores,
      inferenceMs,
    };
    (self as unknown as Worker).postMessage(msg, [boxes.buffer, scores.buffer]);
  } catch (err) {
    const msg: BubbleWorkerErrorResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    (self as unknown as Worker).postMessage(msg);
  }
};
