import { apiGet, apiJson } from './apiClient';
import type { FromWorker, Given, ToWorker } from './aiModel.worker';

/*
 * The AI parts that run on this computer: whether one is here, fetching it
 * when the user presses its button (server/lib/aiModels.js keeps it), and
 * running it (services/aiModel.worker.ts).
 */

export type ModelSet = 'find' | 'erase' | 'enlarge';
export interface ModelState {
  name: string;
  license: string;
  bytes: number;
  have: number;
  ready: boolean;
  going: boolean;
  error?: string;
}

export const modelState = (set: ModelSet) => apiGet<ModelState>(`/ai-models/${set}`);
export const stopModel = (set: ModelSet) => apiJson<ModelState>(`/ai-models/${set}/stop`, { body: {} });
export const removeModel = (set: ModelSet) => apiJson<ModelState>(`/ai-models/${set}`, { method: 'DELETE' });

/** Fetches a set, telling how far it is; ends when it is here, or throws with why not. */
export const fetchModel = async (set: ModelSet, onState: (state: ModelState) => void, signal?: AbortSignal): Promise<ModelState> => {
  let state = await apiJson<ModelState>(`/ai-models/${set}`, { body: {} });
  while (!state.ready) {
    onState(state);
    if (signal?.aborted) {
      await stopModel(set).catch(() => undefined);
      throw new DOMException('Stopped', 'AbortError');
    }
    if (state.error) throw new Error(state.error);
    await new Promise((r) => setTimeout(r, 500));
    state = await modelState(set);
    if (!state.ready && !state.going && !state.error) throw new DOMException('Stopped', 'AbortError');
  }
  onState(state);
  return state;
};

/** Whether the graphics card can be used for this here; the picture models need it. */
export const hasGraphics = async () => {
  const gpu = (navigator as { gpu?: { requestAdapter: (o?: object) => Promise<{ features: { has: (f: string) => boolean } } | null> } }).gpu;
  const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  return Boolean(adapter?.features.has('shader-f16'));
};
export const NO_GRAPHICS = 'This needs a graphics card that can run AI (WebGPU), and none was found on this computer.';

let worker: Worker | null = null;
let count = 0;
const waiting = new Map<number, { resolve: (v: FromWorker) => void; reject: (e: Error) => void }>();

const ask = (job: ToWorker extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : never) : never, hand: Transferable[] = []) =>
  new Promise<FromWorker>((resolve, reject) => {
    if (!worker) {
      worker = new Worker(new URL('./aiModel.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        const one = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.error) one?.reject(new Error(data.error));
        else one?.resolve(data);
      };
      worker.onerror = (e) => {
        // It could not start or fell over: everything waiting is told, and the next one starts a new one.
        e.preventDefault();
        for (const one of waiting.values()) one.reject(new Error(e.message || 'The AI part stopped working.'));
        waiting.clear();
        worker?.terminate();
        worker = null;
        opened.clear();
      };
    }
    const id = ++count;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ ...job, id }, hand);
  });

const opened = new Map<string, Promise<readonly string[]>>();
/** Opens one file of a set, once; its inputs' names. */
export const openModel = (set: ModelSet, file: string, on: 'webgpu' | 'wasm' = 'webgpu'): Promise<readonly string[]> => {
  const key = `${set}/${file}`;
  let was = opened.get(key);
  if (!was) {
    was = ask({ do: 'open', key, url: `/api/ai-models/${key}`, on }).then((a) => a.inputs ?? []);
    opened.set(key, was);
    was.catch(() => opened.delete(key));
  }
  return was;
};
/** Runs it; its first output. The data given is handed over: it is empty after. */
export const runModel = async (set: ModelSet, file: string, feeds: Record<string, Given>) => {
  const { out } = await ask({ do: 'run', key: `${set}/${file}`, feeds }, Object.values(feeds).map((f) => f.data.buffer as ArrayBuffer));
  return Object.values(out!)[0];
};
/** Lets go of its memory (the big ones, once their work is done). */
export const closeModel = async (set: ModelSet, file: string) => {
  const key = `${set}/${file}`;
  if (!opened.delete(key)) return;
  await ask({ do: 'close', key }).catch(() => undefined);
};
