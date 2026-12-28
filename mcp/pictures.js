/*
 * Pictures and 3D models in motion comps for AI apps: given as a file, read and made to size
 * by the window, and never sent back as text (a photo is a million letters
 * nobody reads). An answer says one is there; a comp handed back with that in
 * it keeps the picture it had.
 */

const EMBEDDED = /^data:[\w.+-]+\/[\w.+-]+;base64,/;
/** What stands in an answer for a picture left out of it. */
const LEFT_OUT = 'picture kept in the comp';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** For JSON.stringify: embedded pictures long enough to matter are named, not written out. */
export const withoutPictures = (_key, v) => {
  if (typeof v === 'string' && v.length > 200 && EMBEDDED.test(v) && (v.length > 2000 || v.startsWith('data:model/'))) return `${LEFT_OUT} (${Math.round(v.length * 0.00075)} KB)`;
  if (Array.isArray(v) && v.length && typeof v[0] === 'string' && EMBEDDED.test(v[0])) return `${v.length} more frames`;
  return v;
};

const pictureOf = (comp, layerId, what = 'image') => {
  for (const c of [comp, ...Object.values(comp?.assets ?? {})]) {
    const hit = c?.layers?.find((l) => (l.id === layerId || l.name === layerId) && l[what]?.src);
    if (hit) return hit[what];
  }
  return null;
};

/**
 * `value` (a comp, or steps on one) with every picture in it whole: a file is
 * read by the window ({file, w?, h?}: the box it fits in), and one that an
 * answer left out is taken from `was`, the comp as it is. `frame` is the
 * comp's own size and time.
 */
export const withPictures = async (value, inApp, { frame = {}, was = null } = {}) => {
  const read = new Map();
  const picture = async (image, layerId) => {
    if (typeof image.src === 'string' && image.src.startsWith(LEFT_OUT)) {
      const kept = pictureOf(was, layerId);
      if (!kept) throw new Error(`Layer "${layerId ?? '?'}" had no picture to keep: give image: {file: absolute path}.`);
      return { ...kept, ...(image.w && image.h ? { w: image.w, h: image.h } : {}) };
    }
    if (image.file === undefined) return image;
    if (typeof image.file !== 'string' || !image.file.trim()) throw new Error('image.file is the absolute path of a picture, a GIF or a short video.');
    const ask = { filePath: image.file, w: image.w ?? frame.w ?? 1920, h: image.h ?? frame.h ?? 1080, fps: frame.fps ?? 30, duration: frame.duration ?? 5 };
    const key = JSON.stringify(ask);
    if (!read.has(key)) read.set(key, inApp('comp_picture', ask));
    return (await read.get(key)).image;
  };
  /** A 3D model: read by the window from its .glb; what is set on it stays beside what the file says. */
  const model = async ({ file, ...set }, layerId) => {
    if (typeof set.src === 'string' && set.src.startsWith(LEFT_OUT)) {
      const kept = pictureOf(was, layerId, 'model');
      if (!kept) throw new Error(`Layer "${layerId ?? '?'}" had no 3D model to keep: give model: {file: absolute path of a .glb}.`);
      return { ...kept, ...set, src: kept.src };
    }
    if (file === undefined) return set;
    if (typeof file !== 'string' || !/\.(glb|gltf)$/i.test(file.trim())) throw new Error('model.file is the absolute path of a 3D model, .glb (or a .gltf with its pictures inside).');
    const key = `model ${file}`;
    if (!read.has(key)) read.set(key, inApp('comp_picture', { filePath: file }));
    return { ...(await read.get(key)).model, ...set };
  };
  const visit = async (v, layerId) => {
    if (Array.isArray(v)) return Promise.all(v.map((x) => visit(x, layerId)));
    if (!isObj(v)) return v;
    const id = v.type === 'image' || v.type === 'model' ? (v.id ?? v.name) : (v.layer ?? layerId);
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      const isImage = isObj(x) && (k === 'image' || (k === 'value' && v.path === 'image'));
      const isModel = isObj(x) && (k === 'model' || (k === 'value' && v.path === 'model'));
      out[k] = isImage ? await picture(x, id) : isModel ? await model(x, id) : await visit(x, id);
    }
    return out;
  };
  return visit(value);
};
