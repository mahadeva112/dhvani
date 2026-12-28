/*
 * 3D models made on the spot, for tests and the bench: a cube with a picture
 * on it, a ball of metal, a pane of glass, and a column with two bones that
 * bends. No file is needed, and nothing of anybody else's.
 */
type Obj = Record<string, any>;
const put = () => {
  const parts: Uint8Array[] = [];
  const views: Obj[] = [];
  const accessors: Obj[] = [];
  let at = 0;
  const view = (bytes: Uint8Array) => {
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.length });
    const rest = (4 - (bytes.length % 4)) % 4;
    parts.push(bytes, new Uint8Array(rest));
    at += bytes.length + rest;
    return views.length - 1;
  };
  const list = (data: Float32Array | Uint16Array, type: string, size: number, more: Obj = {}) => {
    accessors.push({ bufferView: view(new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))), componentType: data instanceof Uint16Array ? 5123 : 5126, count: data.length / size, type, ...more });
    return accessors.length - 1;
  };
  return { view, list, views, accessors, all: () => ({ bytes: parts, length: at }) };
};
export const packGlb = (json: Obj, parts: Uint8Array[], length: number): Uint8Array => {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const long = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(28 + long + length);
  const v = new DataView(out.buffer);
  [0x46546c67, 2, out.length, long, 0x4e4f534a].forEach((n, k) => v.setUint32(k * 4, n, true));
  out.fill(0x20, 20, 20 + long);
  out.set(text, 20);
  v.setUint32(20 + long, length, true);
  v.setUint32(24 + long, 0x004e4942, true);
  let to = 28 + long;
  for (const p of parts) {
    out.set(p, to);
    to += p.length;
  }
  return out;
};
const cube = () => {
  const [position, normal, uv, index]: number[][] = [[], [], [], []];
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const from = position.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = [0, 0, 0];
      p[axis] = sign;
      p[(axis + 1) % 3] = a * sign;
      p[(axis + 2) % 3] = b;
      position.push(...p);
      normal.push(...[0, 1, 2].map((k) => (k === axis ? sign : 0)));
      uv.push((a + 1) / 2, (1 - b) / 2);
    }
    index.push(from, from + 1, from + 2, from, from + 2, from + 3);
  }
  return { position, normal, uv, index };
};
const ball = (n = 32) => {
  const [position, index]: number[][] = [[], []];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n * 2; x++) {
    const [a, b] = [(y / n) * Math.PI, (x / n) * Math.PI];
    position.push(Math.sin(a) * Math.cos(b), Math.cos(a), -Math.sin(a) * Math.sin(b));
  }
  const row = n * 2 + 1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n * 2; x++) {
    const k = y * row + x;
    index.push(k, k + row, k + 1, k + 1, k + row, k + row + 1);
  }
  return { position, index };
};

/** `picture`: a PNG or JPEG for the cube's sides. */
export const sampleGlb = (picture?: { mime: string; bytes: Uint8Array }): Uint8Array => {
  const b = put();
  const c = cube();
  const s = ball();
  const prim = (attributes: Obj, index: number[], material: number) => ({ attributes, indices: b.list(Uint16Array.from(index), 'SCALAR', 1), material });
  const boxed = prim({ POSITION: b.list(Float32Array.from(c.position), 'VEC3', 3), NORMAL: b.list(Float32Array.from(c.normal), 'VEC3', 3), TEXCOORD_0: b.list(Float32Array.from(c.uv), 'VEC2', 2) }, c.index, 0);
  const round = b.list(Float32Array.from(s.position), 'VEC3', 3);
  // A ball brings no normals: they are worked out. The pane is the cube made thin.
  const balls = prim({ POSITION: round }, s.index, 1);
  const pane = prim({ POSITION: b.list(Float32Array.from(c.position), 'VEC3', 3), NORMAL: b.list(Float32Array.from(c.normal), 'VEC3', 3) }, c.index, 2);
  // A column of five rings on two bones, the upper one of which bends.
  const [cp, cj, cw, ci]: number[][] = [[], [], [], []];
  for (let y = 0; y <= 8; y++) for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    cp.push(Math.cos(a) * 0.35, y * 0.5, -Math.sin(a) * 0.35);
    const w = Math.min(1, Math.max(0, (y - 2) / 4));
    cj.push(0, 1, 0, 0);
    cw.push(1 - w, w, 0, 0);
    if (y < 8) {
      const [p, q] = [y * 12 + k, y * 12 + ((k + 1) % 12)];
      ci.push(p, q, p + 12, q, q + 12, p + 12);
    }
  }
  const column = prim({ POSITION: b.list(Float32Array.from(cp), 'VEC3', 3), JOINTS_0: b.list(Uint16Array.from(cj), 'VEC4', 4), WEIGHTS_0: b.list(Float32Array.from(cw), 'VEC4', 4) }, ci, 3);
  const still = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const inverse = b.list(Float32Array.from([...still, ...still.map((v, k) => (k === 13 ? -2 : v))]), 'MAT4', 16);
  const h = Math.SQRT1_2;
  const times = b.list(Float32Array.from([0, 1, 2]), 'SCALAR', 1);
  const bends = b.list(Float32Array.from([0, 0, 0, 1, 0, 0, -Math.sin(0.5), Math.cos(0.5), 0, 0, 0, 1]), 'VEC4', 4);
  const turns = b.list(Float32Array.from([0, 0, 0, 1, 0, h, 0, h, 0, 1, 0, 0]), 'VEC4', 4);
  const image = picture && b.view(picture.bytes);
  const { bytes, length } = b.all();
  return packGlb(
    {
      asset: { version: '2.0', generator: 'Dhvani sample' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [
        { name: 'all', children: [1, 2, 3, 4, 5] },
        { name: 'cube', mesh: 0, translation: [-2.6, 1, 0] },
        { name: 'ball', mesh: 1, translation: [0.2, 1, 0.6] },
        { name: 'pane', mesh: 2, translation: [0.2, 1.1, 2.4], scale: [1.2, 1.1, 0.06] },
        { name: 'column', mesh: 3, skin: 0 },
        { name: 'lower', translation: [3, 0, 0], children: [6] },
        { name: 'upper', translation: [0, 2, 0] },
      ],
      meshes: [boxed, balls, pane, column].map((p) => ({ primitives: [p] })),
      skins: [{ joints: [5, 6], inverseBindMatrices: inverse }],
      materials: [
        { name: 'cube', pbrMetallicRoughness: { baseColorFactor: picture ? [1, 1, 1, 1] : [0.9, 0.35, 0.2, 1], metallicFactor: 0, roughnessFactor: 0.55, ...(picture && { baseColorTexture: { index: 0 } }) } },
        { name: 'metal', pbrMetallicRoughness: { baseColorFactor: [1, 0.77, 0.34, 1], metallicFactor: 1, roughnessFactor: 0.18 } },
        { name: 'glass', alphaMode: 'BLEND', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.6, 0.85, 1, 0.28], metallicFactor: 0, roughnessFactor: 0.05 } },
        { name: 'column', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [0.25, 0.45, 0.95, 1], metallicFactor: 0.1, roughnessFactor: 0.4 } },
      ],
      ...(image !== undefined && { images: [{ bufferView: image, mimeType: picture!.mime }], textures: [{ source: 0 }] }),
      animations: [
        { name: 'Bend', channels: [{ sampler: 0, target: { node: 6, path: 'rotation' } }], samplers: [{ input: times, output: bends }] },
        { name: 'Turn', channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }], samplers: [{ input: times, output: turns }] },
      ],
      buffers: [{ byteLength: length }],
      bufferViews: b.views,
      accessors: b.accessors,
    },
    bytes,
    length
  );
};
