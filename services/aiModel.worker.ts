import * as ort from 'onnxruntime-web/webgpu';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

/*
 * Runs the AI models of this computer (server/lib/aiModels.js) off the page's
 * own thread: on the graphics card where the model is made for it, else on the
 * processor. One job at a time, in the order they came.
 */

export interface Given {
  type: 'float32' | 'int64';
  data: Float32Array | BigInt64Array;
  dims: number[];
}
export type ToWorker =
  | { id: number; do: 'open'; key: string; url: string; on: 'webgpu' | 'wasm' }
  | { id: number; do: 'run'; key: string; feeds: Record<string, Given> }
  | { id: number; do: 'close'; key: string };
export type FromWorker = { id: number; out?: Record<string, { data: Float32Array; dims: readonly number[] }>; inputs?: readonly string[]; error?: string };

ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };
// The page is not isolated, so threads cannot share memory; the graphics card does the heavy work.
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

const open = new Map<string, ort.InferenceSession>();
let last: Promise<unknown> = Promise.resolve();

const work = async (job: ToWorker): Promise<Omit<FromWorker, 'id'>> => {
  if (job.do === 'open') {
    let session = open.get(job.key);
    if (!session) {
      const res = await fetch(job.url);
      if (!res.ok) throw new Error(`The AI part could not be read (HTTP ${res.status}).`);
      session = await ort.InferenceSession.create(await res.arrayBuffer(), { executionProviders: [job.on], graphOptimizationLevel: 'all' });
      open.set(job.key, session);
    }
    return { inputs: session.inputNames };
  }
  if (job.do === 'close') {
    const session = open.get(job.key);
    open.delete(job.key);
    await session?.release();
    return {};
  }
  const session = open.get(job.key);
  if (!session) throw new Error('The AI part is not open.');
  const feeds = Object.fromEntries(Object.entries(job.feeds).map(([name, { type, data, dims }]) => [name, new ort.Tensor(type, data as Float32Array, dims)]));
  const made = await session.run(feeds);
  const out: NonNullable<FromWorker['out']> = {};
  for (const [name, tensor] of Object.entries(made)) {
    // A copy, so it can be handed over whole.
    out[name] = { data: new Float32Array((await tensor.getData()) as Float32Array), dims: tensor.dims };
    tensor.dispose();
  }
  return { out };
};

self.onmessage = ({ data: job }: MessageEvent<ToWorker>) => {
  last = last.then(async () => {
    try {
      const answer = await work(job);
      (self as unknown as Worker).postMessage({ id: job.id, ...answer }, Object.values(answer.out ?? {}).map((o) => o.data.buffer));
    } catch (err) {
      (self as unknown as Worker).postMessage({ id: job.id, error: err instanceof Error ? err.message : String(err) });
    }
  });
};
