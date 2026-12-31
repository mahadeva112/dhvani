import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { CONFIG_DIR } from '../env.js';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';

/*
 * The AI models that run on this computer. They are too big to come with the
 * app, so each is fetched once, only when the user presses its button, from
 * its maker's page on Hugging Face at one fixed version, and is kept only when
 * it is byte for byte the file it should be. Kept in the settings folder, so
 * an update of the app keeps them. Nothing of the user's goes anywhere.
 */

const HUB = 'https://huggingface.co';

/** Each set: what one tool needs, all or nothing. */
export const AI_MODELS = {
  find: {
    name: 'CLIP',
    license: 'MIT',
    files: [
      { name: 'clip-vision.onnx', from: 'Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/vision_model_q4f16.onnx', bytes: 53267374, sha256: 'd238c4e0afe798c47c5991a046b923c5bcbeed19c2d75d7c0db845ba73bb7b87' },
      { name: 'clip-text.onnx', from: 'Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/text_model_int8.onnx', bytes: 64070791, sha256: '18845f2ccc35223bb7fec403383a131154b11ac0918df25cf51986df5efd3a21' },
      { name: 'clip-words.json', from: 'Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/tokenizer.json', bytes: 2224119, sha256: 'f7f3b7af117d467b58374797691a6438d3e6b9e9cef800dfd5dced7f697a90cd' },
    ],
  },
  erase: {
    name: 'LaMa',
    license: 'Apache-2.0',
    files: [{ name: 'lama.onnx', from: 'Carve/LaMa-ONNX/resolve/c3c0c9e468934d62e79c329e35d82dd09ff8c444/lama_fp32.onnx', bytes: 208044816, sha256: '1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6' }],
  },
  enlarge: {
    name: 'Swin2SR',
    license: 'Apache-2.0',
    files: [{ name: 'swin2sr-x2.onnx', from: 'Xenova/swin2SR-lightweight-x2-64/resolve/92a21aca5713f20faf9a87590cdfbdce2e34112c/onnx/model.onnx', bytes: 8078888, sha256: 'c2abbfe0cc8e685b5e11964970f8ebe3d24072e904fd5545a30ac31ec1e110db' }],
  },
};

export const modelDir = () => path.join(CONFIG_DIR, 'models');

export const modelSet = (id) => {
  const set = Object.hasOwn(AI_MODELS, id) ? AI_MODELS[id] : null;
  if (!set) throw new ApiError('There is no such AI part.', { status: 404, code: 'no_model' });
  return set;
};

/** A file is there when it has its full size: its bytes were checked as it came. */
const whole = async (file, dir) => (await fs.promises.stat(path.join(dir, file.name)).catch(() => null))?.size === file.bytes;

/** The fetches going on, by set: { done, error, stop }. */
const going = new Map();

/** What a set needs and how far it is: { name, license, bytes, have, ready, going, error }. */
export const modelState = async (id, dir = modelDir()) => {
  const set = modelSet(id);
  const now = going.get(id);
  const there = await Promise.all(set.files.map((f) => whole(f, dir)));
  const have = set.files.reduce((sum, f, i) => sum + (there[i] ? f.bytes : 0), 0);
  return {
    name: set.name,
    license: set.license,
    bytes: set.files.reduce((sum, f) => sum + f.bytes, 0),
    have: have + (now?.part ?? 0),
    ready: there.every(Boolean),
    going: Boolean(now && !now.error),
    ...(now?.error && { error: now.error }),
  };
};

const running = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // It is there, but another user's.
    return err?.code === 'EPERM';
  }
};
/** Halves left by an app that was closed in the middle of a download: nobody goes on with them. */
const sweepHalves = async (dir) => {
  for (const name of await fs.promises.readdir(dir).catch(() => [])) {
    const pid = Number(/\.(\d+)\.part$/.exec(name)?.[1]);
    if (pid && pid !== process.pid && !running(pid)) await fs.promises.rm(path.join(dir, name), { force: true }).catch(() => undefined);
  }
};

const fetchFile = async (file, dir, now, get) => {
  const target = path.join(dir, file.name);
  const part = `${target}.${process.pid}.part`;
  const res = await get(`${HUB}/${file.from}`, { signal: now.stop.signal });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${file.name}`);
  const hash = createHash('sha256');
  const out = await fs.promises.open(part, 'w');
  let bytes = 0;
  try {
    for await (const chunk of res.body) {
      bytes += chunk.length;
      if (bytes > file.bytes) break;
      hash.update(chunk);
      await out.write(chunk);
      now.part = bytes;
    }
  } catch (err) {
    await out.close();
    await fs.promises.rm(part, { force: true });
    throw err;
  }
  await out.close();
  if (bytes !== file.bytes || hash.digest('hex') !== file.sha256) {
    await fs.promises.rm(part, { force: true });
    throw new Error(`${file.name} did not come whole`);
  }
  await fs.promises.rename(part, target);
  now.part = 0;
};

/** Starts fetching a set (or goes on with it); told of by modelState. `get` stands in for fetch in tests. */
export const fetchModels = (id, { dir = modelDir(), get = fetch } = {}) => {
  const set = modelSet(id);
  const was = going.get(id);
  if (was && !was.error) return was.done;
  const now = { part: 0, stop: new AbortController(), error: null };
  going.set(id, now);
  now.done = (async () => {
    await fs.promises.mkdir(dir, { recursive: true });
    await sweepHalves(dir);
    for (const file of set.files) if (!(await whole(file, dir))) await fetchFile(file, dir, now, get);
    logger.info(`${set.name} is ready in ${dir}`);
    going.delete(id);
  })().catch((err) => {
    now.part = 0;
    if (now.stop.signal.aborted) return void going.delete(id);
    logger.warn(`${set.name} could not be fetched: ${err?.message || err}`);
    now.error = 'It could not be downloaded. Check the internet connection, then try again.';
  });
  return now.done;
};

export const stopModels = async (id) => {
  const now = going.get(id);
  now?.stop.abort();
  await now?.done;
};

/** Takes a set off the disk again. */
export const removeModels = async (id, dir = modelDir()) => {
  await stopModels(id);
  for (const file of modelSet(id).files) await fs.promises.rm(path.join(dir, file.name), { force: true });
};

/** One file of a set, whole, on disk. */
export const modelFile = async (id, name, dir = modelDir()) => {
  const file = modelSet(id).files.find((f) => f.name === name);
  if (!file || !(await whole(file, dir))) throw new ApiError('That AI part is not on this computer yet.', { status: 404, code: 'model_missing' });
  return path.join(dir, file.name);
};
