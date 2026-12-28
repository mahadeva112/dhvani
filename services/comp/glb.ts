/**
 * 3D models (glTF 2.0: .glb, or a .gltf with everything in it) read into plain
 * arrays: meshes, materials, the tree of parts, bones and animations. Nothing
 * here draws (glbDraw.ts does), so it runs anywhere and in tests.
 *
 * glTF is right-handed with y up and looks along -z; the engine's y goes down
 * and its z away from the viewer, so `fitOf` turns a model half round x.
 */
import { identity, mul, scale as scaled, translate, type M4 } from './mat.ts';

export interface GlbTexture {
  image: number;
  /** Which set of picture places on the mesh. */
  uv: number;
  /** Across, down, turn (radians) and size of the picture on the mesh. */
  place?: { offset: [number, number]; rotation: number; scale: [number, number] };
  clampS: boolean;
  clampT: boolean;
}
export interface GlbMaterial {
  base: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive: [number, number, number];
  normalScale: number;
  occlusion: number;
  baseTex?: GlbTexture;
  roughTex?: GlbTexture;
  normalTex?: GlbTexture;
  occTex?: GlbTexture;
  emissiveTex?: GlbTexture;
  alpha: 'opaque' | 'mask' | 'blend';
  cutoff: number;
  doubleSided: boolean;
  unlit: boolean;
}
export interface GlbPrimitive {
  position: Float32Array;
  normal: Float32Array;
  uv0?: Float32Array;
  uv1?: Float32Array;
  color?: Float32Array;
  joints?: Uint16Array;
  weights?: Float32Array;
  indices: Uint32Array;
  material: number;
}
export interface GlbNode {
  children: number[];
  matrix?: M4;
  t: number[];
  r: number[];
  s: number[];
  mesh?: number;
  skin?: number;
}
interface Channel {
  node: number;
  path: 't' | 'r' | 's';
  times: Float32Array;
  values: Float32Array;
  way: 'LINEAR' | 'STEP' | 'CUBICSPLINE';
}
export interface GlbScene {
  meshes: GlbPrimitive[][];
  materials: GlbMaterial[];
  nodes: GlbNode[];
  roots: number[];
  skins: { joints: number[]; inverse: Float32Array }[];
  animations: { name: string; seconds: number; channels: Channel[] }[];
  images: { mime: string; bytes: Uint8Array }[];
  triangles: number;
}

type Obj = Record<string, any>;
/** Extensions that change how the file is packed: without them it cannot be read. */
const PACKED: Record<string, string> = {
  KHR_draco_mesh_compression: 'Draco',
  EXT_meshopt_compression: 'Meshopt',
  KHR_texture_basisu: 'Basis (KTX2) textures',
};
/** Said to the user as it is. */
export class ModelTrouble extends Error {}

const MOST_TRIANGLES = 3_000_000;
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const READERS: Record<number, { bytes: number; most: number; get: (v: DataView, at: number) => number }> = {
  5120: { bytes: 1, most: 127, get: (v, at) => v.getInt8(at) },
  5121: { bytes: 1, most: 255, get: (v, at) => v.getUint8(at) },
  5122: { bytes: 2, most: 32767, get: (v, at) => v.getInt16(at, true) },
  5123: { bytes: 2, most: 65535, get: (v, at) => v.getUint16(at, true) },
  5125: { bytes: 4, most: 1, get: (v, at) => v.getUint32(at, true) },
  5126: { bytes: 4, most: 1, get: (v, at) => v.getFloat32(at, true) },
};

const fromBase64 = (text: string) => {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};
const fromDataUrl = (uri: string): { mime: string; bytes: Uint8Array } | null => {
  const m = /^data:([^;,]*)(?:;[^,]*)?;base64,/.exec(uri);
  return m ? { mime: m[1], bytes: fromBase64(uri.slice(m[0].length)) } : null;
};

/** The JSON of a .glb or .gltf and its buffers. */
export const openGlb = (bytes: Uint8Array): { json: Obj; bin: Uint8Array | null } => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 20 && view.getUint32(0, true) === 0x46546c67) {
    if (view.getUint32(4, true) !== 2) throw new ModelTrouble('This model is of the old glTF 1: save it again as glTF 2 (.glb).');
    let json: Obj | null = null;
    let bin: Uint8Array | null = null;
    for (let at = 12; at + 8 <= bytes.length; ) {
      const length = view.getUint32(at, true);
      const kind = view.getUint32(at + 4, true);
      const chunk = bytes.subarray(at + 8, at + 8 + length);
      if (chunk.length < length) throw new ModelTrouble('This model file is cut short: copy or download it again.');
      if (kind === 0x4e4f534a && !json) json = JSON.parse(new TextDecoder().decode(chunk));
      else if (kind === 0x004e4942 && !bin) bin = chunk;
      at += 8 + length;
    }
    if (json) return { json, bin };
  }
  try {
    const json = JSON.parse(new TextDecoder().decode(bytes));
    if (json?.asset) return { json, bin: null };
  } catch {
    // Said below.
  }
  throw new ModelTrouble('This is not a glTF model: give a .glb (or a .gltf with its pictures inside).');
};

/** Smooth normals from the triangles, for a mesh that brings none. */
const normalsOf = (position: Float32Array, indices: Uint32Array) => {
  const out = new Float32Array(position.length);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    const [ux, uy, uz] = [position[b] - position[a], position[b + 1] - position[a + 1], position[b + 2] - position[a + 2]];
    const [vx, vy, vz] = [position[c] - position[a], position[c + 1] - position[a + 1], position[c + 2] - position[a + 2]];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const k of [a, b, c]) {
      out[k] += x;
      out[k + 1] += y;
      out[k + 2] += z;
    }
  }
  for (let k = 0; k < out.length; k += 3) {
    const l = Math.hypot(out[k], out[k + 1], out[k + 2]) || 1;
    out[k] /= l;
    out[k + 1] /= l;
    out[k + 2] /= l;
  }
  return out;
};

/** A model read whole; throws a ModelTrouble in words when it cannot be. */
export const parseGlb = (file: Uint8Array): GlbScene => {
  const { json, bin } = openGlb(file);
  const packed = Object.keys(PACKED).filter((e) => (json.extensionsRequired ?? []).includes(e));
  if (packed.length) throw new ModelTrouble(`This model is packed with ${packed.map((e) => PACKED[e]).join(' and ')}, which Dhvani does not open. Save it again without that compression.`);

  const buffers: Uint8Array[] = (json.buffers ?? []).map((b: Obj, n: number) => {
    if (b.uri === undefined && n === 0 && bin) return bin;
    const read = typeof b.uri === 'string' ? fromDataUrl(b.uri) : null;
    if (!read) throw new ModelTrouble('This model keeps its parts in other files: save it as one .glb file.');
    return read.bytes;
  });
  const viewOf = (n: number) => {
    const v = json.bufferViews?.[n];
    const buffer = v && buffers[v.buffer];
    if (!buffer) throw new ModelTrouble('This model file is damaged: a part of it is missing.');
    return { bytes: buffer.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), stride: v.byteStride as number | undefined };
  };
  const accessor = (n: number): { data: Float32Array; size: number; count: number } => {
    const a = json.accessors?.[n];
    const reader = a && READERS[a.componentType];
    if (!reader || !SIZES[a.type]) throw new ModelTrouble('This model file is damaged: its numbers cannot be read.');
    const size = SIZES[a.type];
    const data = new Float32Array(a.count * size);
    const k = a.normalized ? 1 / reader.most : 1;
    const fill = (view: number, offset: number, count: number, into: (i: number) => number) => {
      const { bytes, stride } = viewOf(view);
      const step = stride || size * reader.bytes;
      if (count && offset + (count - 1) * step + size * reader.bytes > bytes.length) throw new ModelTrouble('This model file is damaged: it is shorter than it says.');
      const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < count; i++) {
        const at = into(i) * size;
        for (let c = 0; c < size; c++) data[at + c] = Math.max(a.normalized ? -1 : -Infinity, reader.get(v, offset + i * step + c * reader.bytes) * k);
      }
    };
    if (a.bufferView !== undefined) fill(a.bufferView, a.byteOffset ?? 0, a.count, (i) => i);
    if (a.sparse) {
      const r = READERS[a.sparse.indices.componentType];
      const { bytes } = viewOf(a.sparse.indices.bufferView);
      const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const places = Array.from({ length: a.sparse.count }, (_, i) => r.get(v, (a.sparse.indices.byteOffset ?? 0) + i * r.bytes));
      fill(a.sparse.values.bufferView, a.sparse.values.byteOffset ?? 0, a.sparse.count, (i) => places[i]);
    }
    return { data, size, count: a.count };
  };

  const texture = (t: Obj | undefined): GlbTexture | undefined => {
    if (!t) return undefined;
    const tex = json.textures?.[t.index];
    const image = tex?.extensions?.EXT_texture_webp?.source ?? tex?.source;
    if (image === undefined) return undefined;
    const sampler = json.samplers?.[tex.sampler] ?? {};
    const move = t.extensions?.KHR_texture_transform;
    return {
      image,
      uv: move?.texCoord ?? t.texCoord ?? 0,
      clampS: sampler.wrapS === 33071,
      clampT: sampler.wrapT === 33071,
      ...(move && { place: { offset: move.offset ?? [0, 0], rotation: move.rotation ?? 0, scale: move.scale ?? [1, 1] } }),
    };
  };
  const materials: GlbMaterial[] = [...(json.materials ?? []), {}].map((m: Obj) => {
    const p = m.pbrMetallicRoughness ?? {};
    // The older way of saying it: a colour and how glossy.
    const old = m.extensions?.KHR_materials_pbrSpecularGlossiness;
    const strong = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const clear = m.extensions?.KHR_materials_transmission?.transmissionFactor ?? 0;
    const base = (old ? old.diffuseFactor : p.baseColorFactor) ?? [1, 1, 1, 1];
    const alpha = m.alphaMode === 'BLEND' || clear > 0.05 ? 'blend' : m.alphaMode === 'MASK' ? 'mask' : 'opaque';
    return {
      base: [base[0], base[1], base[2], (base[3] ?? 1) * (1 - 0.75 * clear)],
      metallic: old ? 0 : (p.metallicFactor ?? 1),
      roughness: old ? 1 - (old.glossinessFactor ?? 1) : (p.roughnessFactor ?? 1),
      emissive: (m.emissiveFactor ?? [0, 0, 0]).map((v: number) => v * strong) as [number, number, number],
      normalScale: m.normalTexture?.scale ?? 1,
      occlusion: m.occlusionTexture?.strength ?? 1,
      baseTex: texture(old ? old.diffuseTexture : p.baseColorTexture),
      roughTex: old ? undefined : texture(p.metallicRoughnessTexture),
      normalTex: texture(m.normalTexture),
      occTex: texture(m.occlusionTexture),
      emissiveTex: texture(m.emissiveTexture),
      alpha,
      cutoff: m.alphaCutoff ?? 0.5,
      doubleSided: Boolean(m.doubleSided),
      unlit: Boolean(m.extensions?.KHR_materials_unlit),
    };
  });

  let triangles = 0;
  const meshes: GlbPrimitive[][] = (json.meshes ?? []).map((mesh: Obj) =>
    (mesh.primitives ?? []).flatMap((p: Obj): GlbPrimitive[] => {
      const mode = p.mode ?? 4;
      if (p.attributes?.POSITION === undefined || mode < 4) return [];
      const position = accessor(p.attributes.POSITION).data;
      // The shape it rests in (a face half open): added once, as nothing here moves it.
      const weights: number[] = mesh.weights ?? [];
      (p.targets ?? []).forEach((target: Obj, n: number) => {
        if (!weights[n] || target.POSITION === undefined) return;
        const by = accessor(target.POSITION).data;
        for (let i = 0; i < position.length; i++) position[i] += by[i] * weights[n];
      });
      const count = position.length / 3;
      let list: Uint32Array = p.indices !== undefined ? Uint32Array.from(accessor(p.indices).data) : Uint32Array.from({ length: count }, (_, i) => i);
      if (mode > 4) {
        // A strip or a fan, as plain triangles.
        const out: number[] = [];
        for (let i = 2; i < list.length; i++) out.push(...(mode === 6 ? [list[0], list[i - 1], list[i]] : i % 2 ? [list[i - 1], list[i - 2], list[i]] : [list[i - 2], list[i - 1], list[i]]));
        list = Uint32Array.from(out);
      }
      if (list.some((i) => i >= count)) throw new ModelTrouble('This model file is damaged: its triangles point outside it.');
      triangles += list.length / 3;
      if (triangles > MOST_TRIANGLES) throw new ModelTrouble('This model has more than 3 million triangles: save a lighter one.');
      const optional = (name: string) => (p.attributes[name] === undefined ? undefined : accessor(p.attributes[name]));
      const color = optional('COLOR_0');
      const joints = optional('JOINTS_0');
      return [
        {
          position,
          normal: optional('NORMAL')?.data ?? normalsOf(position, list),
          uv0: optional('TEXCOORD_0')?.data,
          uv1: optional('TEXCOORD_1')?.data,
          color: color && (color.size === 4 ? color.data : Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 3 ? 1 : color.data[Math.floor(i / 4) * 3 + (i % 4)]))),
          joints: joints && Uint16Array.from(joints.data),
          weights: optional('WEIGHTS_0')?.data,
          indices: list,
          material: p.material ?? materials.length - 1,
        },
      ];
    })
  );
  const nodes: GlbNode[] = (json.nodes ?? []).map((n: Obj) => ({ children: n.children ?? [], matrix: n.matrix, t: n.translation ?? [0, 0, 0], r: n.rotation ?? [0, 0, 0, 1], s: n.scale ?? [1, 1, 1], mesh: n.mesh, skin: n.skin }));
  const inside = new Set(nodes.flatMap((n) => n.children));
  const roots: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !inside.has(i));
  const skins = (json.skins ?? []).map((s: Obj) => ({ joints: s.joints as number[], inverse: s.inverseBindMatrices === undefined ? Float32Array.from(s.joints.flatMap(() => identity())) : accessor(s.inverseBindMatrices).data }));
  const animations = (json.animations ?? []).map((a: Obj, n: number) => {
    const channels: Channel[] = (a.channels ?? []).flatMap((c: Obj) => {
      const path = ({ translation: 't', rotation: 'r', scale: 's' } as Obj)[c.target?.path];
      const s = a.samplers?.[c.sampler];
      return path && s && c.target.node !== undefined ? [{ node: c.target.node, path, times: accessor(s.input).data, values: accessor(s.output).data, way: s.interpolation ?? 'LINEAR' }] : [];
    });
    return { name: String(a.name ?? `Animation ${n + 1}`).slice(0, 80), seconds: Math.max(0, ...channels.map((c) => c.times[c.times.length - 1] ?? 0)), channels };
  }).filter((a: { channels: Channel[] }) => a.channels.length);
  const images = (json.images ?? []).map((i: Obj) => {
    if (i.bufferView !== undefined) return { mime: i.mimeType ?? 'image/png', bytes: viewOf(i.bufferView).bytes };
    const read = typeof i.uri === 'string' ? fromDataUrl(i.uri) : null;
    if (!read) throw new ModelTrouble('This model keeps its pictures in other files: save it as one .glb file.');
    return read;
  });
  if (!triangles) throw new ModelTrouble('This model has nothing to show: no surfaces are in it.');
  return { meshes, materials, nodes, roots, skins, animations, images, triangles };
};

/* ---------- how it stands at a moment ---------- */

const turned = ([x, y, z, w]: number[]): M4 => [
  1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
  2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
  2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
  0, 0, 0, 1,
];
/** A channel's value at `t`: between two keys on a line (a turn on the shortest way), held, or along its curve. */
const valueAt = ({ times, values, way, path }: Channel, t: number): number[] => {
  const size = path === 'r' ? 4 : 3;
  const cubic = way === 'CUBICSPLINE';
  const at = (n: number, part = 1) => Array.from({ length: size }, (_, c) => values[(cubic ? n * 3 + part : n) * size + c]);
  const last = times.length - 1;
  if (t <= times[0]) return at(0);
  if (t >= times[last]) return at(last);
  let [lo, hi] = [0, last];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  if (way === 'STEP') return at(lo);
  const span = times[hi] - times[lo];
  const u = (t - times[lo]) / span;
  let out: number[];
  if (cubic) {
    const [p0, m0, p1, m1] = [at(lo), at(lo, 2), at(hi), at(hi, 0)];
    out = p0.map((_, c) => (2 * u ** 3 - 3 * u * u + 1) * p0[c] + (u ** 3 - 2 * u * u + u) * span * m0[c] + (-2 * u ** 3 + 3 * u * u) * p1[c] + (u ** 3 - u * u) * span * m1[c]);
  } else {
    const [a, b] = [at(lo), at(hi)];
    const near = path === 'r' && a.reduce((s, v, c) => s + v * b[c], 0) < 0 ? -1 : 1;
    out = a.map((v, c) => v + (b[c] * near - v) * u);
  }
  if (path !== 'r') return out;
  const l = Math.hypot(...out) || 1;
  return out.map((v) => v / l);
};

/** Every part's place in the model at `t` seconds of an animation (none: as it rests). */
export const poseOf = (scene: GlbScene, animation: number, t: number): M4[] => {
  const moved = new Map<number, { t?: number[]; r?: number[]; s?: number[] }>();
  for (const c of scene.animations[animation]?.channels ?? []) moved.set(c.node, { ...moved.get(c.node), [c.path]: valueAt(c, t) });
  const out: M4[] = scene.nodes.map(() => identity());
  const seen = new Set<number>();
  const walk = (n: number, under: M4) => {
    const node = scene.nodes[n];
    if (!node || seen.has(n)) return;
    seen.add(n);
    const m = moved.get(n);
    const own = node.matrix && !m ? node.matrix : mul(translate(...((m?.t ?? node.t) as [number, number, number])), mul(turned(m?.r ?? node.r), scaled(...((m?.s ?? node.s) as [number, number, number]))));
    out[n] = mul(under, own);
    node.children.forEach((c) => walk(c, out[n]));
  };
  scene.roots.forEach((r) => walk(r, identity()));
  return out;
};
/** The parts that are in the scene and have a surface. */
export const drawnNodes = (scene: GlbScene): number[] => {
  const out: number[] = [];
  const seen = new Set<number>();
  const walk = (n: number) => {
    if (!scene.nodes[n] || seen.has(n)) return;
    seen.add(n);
    if (scene.nodes[n].mesh !== undefined && scene.meshes[scene.nodes[n].mesh!]?.length) out.push(n);
    scene.nodes[n].children.forEach(walk);
  };
  scene.roots.forEach(walk);
  return out;
};
/** A skin's bones at a pose, one matrix after another. */
export const bonesOf = (scene: GlbScene, skin: number, pose: M4[]): Float32Array => {
  const { joints, inverse } = scene.skins[skin];
  const out = new Float32Array(joints.length * 16);
  joints.forEach((j, n) => out.set(mul(pose[j] ?? identity(), Array.from(inverse.subarray(n * 16, n * 16 + 16)) as M4), n * 16));
  return out;
};

/** The box the model fills at a pose, in its own units. */
export const boundsOf = (scene: GlbScene, pose: M4[]): { min: number[]; max: number[] } => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const n of drawnNodes(scene)) {
    const node = scene.nodes[n];
    const bones = node.skin !== undefined && scene.skins[node.skin] ? bonesOf(scene, node.skin, pose) : null;
    for (const p of scene.meshes[node.mesh!]) {
      const count = p.position.length / 3;
      // Every one of a small mesh; of a big one enough to find its edges.
      const step = Math.max(1, Math.floor(count / 60_000));
      for (let i = 0; i < count; i += step) {
        const [x, y, z] = [p.position[i * 3], p.position[i * 3 + 1], p.position[i * 3 + 2]];
        const at = [0, 0, 0];
        if (bones && p.joints && p.weights) {
          for (let k = 0; k < 4; k++) {
            const w = p.weights[i * 4 + k];
            if (!w) continue;
            const b = p.joints[i * 4 + k] * 16;
            for (let c = 0; c < 3; c++) at[c] += w * (bones[b + c] * x + bones[b + 4 + c] * y + bones[b + 8 + c] * z + bones[b + 12 + c]);
          }
        } else for (let c = 0; c < 3; c++) at[c] = pose[n][c] * x + pose[n][4 + c] * y + pose[n][8 + c] * z + pose[n][12 + c];
        for (let c = 0; c < 3; c++) {
          if (at[c] < min[c]) min[c] = at[c];
          if (at[c] > max[c]) max[c] = at[c];
        }
      }
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : { min: [0, 0, 0], max: [1, 1, 1] };
};
/** Its size, and the matrix that lays it in a layer: its middle at the layer's own place, its longest side 1, the right way up. */
export const fitOf = ({ min, max }: { min: number[]; max: number[] }): { dims: [number, number, number]; fit: M4 } => {
  const size = max.map((v, k) => v - min[k]);
  const k = 1 / (Math.max(...size) || 1);
  const middle = max.map((v, i) => (v + min[i]) / 2) as [number, number, number];
  return { dims: size.map((v) => Math.round(v * k * 1000) / 1000) as [number, number, number], fit: mul(scaled(k, -k, -k), translate(-middle[0], -middle[1], -middle[2])) };
};

/** The same file with other pictures in it (made smaller): `pictures[n]` in place of its nth image. */
export const withImages = (file: Uint8Array, pictures: Map<number, { mime: string; bytes: Uint8Array }>): Uint8Array => {
  const { json, bin } = openGlb(file);
  const own = json.buffers?.[0]?.uri ? fromDataUrl(json.buffers[0].uri)?.bytes : bin;
  if (!own || (json.buffers ?? []).length > 1) throw new ModelTrouble('This model cannot be made smaller here: save a lighter one as .glb.');
  const taken = new Set([...pictures.keys()].map((n) => json.images[n].bufferView).filter((v) => v !== undefined));
  const parts: Uint8Array[] = [];
  let at = 0;
  const put = (bytes: Uint8Array) => {
    const from = at;
    parts.push(bytes);
    at += bytes.length;
    const rest = (4 - (at % 4)) % 4;
    if (rest) parts.push(new Uint8Array(rest));
    at += rest;
    return from;
  };
  json.bufferViews = (json.bufferViews ?? []).map((v: Obj, n: number) => {
    const bytes = taken.has(n) ? new Uint8Array(0) : own.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    return { ...v, buffer: 0, byteOffset: put(bytes), byteLength: Math.max(1, bytes.length) };
  });
  for (const [n, { mime, bytes }] of pictures) {
    json.bufferViews.push({ buffer: 0, byteOffset: put(bytes), byteLength: bytes.length });
    json.images[n] = { mimeType: mime, bufferView: json.bufferViews.length - 1 };
  }
  json.buffers = [{ byteLength: at }];
  const text = new TextEncoder().encode(JSON.stringify(json));
  const long = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + long + 8 + at);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, long, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + long);
  out.set(text, 20);
  view.setUint32(20 + long, at, true);
  view.setUint32(24 + long, 0x004e4942, true);
  let to = 28 + long;
  for (const p of parts) {
    out.set(p, to);
    to += p.length;
  }
  return out;
};
