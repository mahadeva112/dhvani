/**
 * A 3D model brought into a comp: read, its pictures made smaller when the
 * file is too big to carry, and kept in the comp itself, so the project and
 * My animations have it on any computer.
 */
import { boundsOf, fitOf, ModelTrouble, openGlb, parseGlb, poseOf, withImages } from './glb.ts';
import { MOST_MODEL, type Comp, type Layer } from './model.ts';
import { modelSize } from './render.ts';

export const isModelFile = (file: { name: string; type?: string }) => /\.(glb|gltf)$/i.test(file.name) || /^model\/gltf/.test(file.type ?? '');

/** Bytes that fit in a comp once written as letters. */
const MOST_BYTES = Math.floor((MOST_MODEL - 40) * 0.75);
/** The largest file that is opened at all, before its pictures are made smaller. */
const MOST_FILE = 300_000_000;

const base64 = (bytes: Uint8Array) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1));
    reader.onerror = () => reject(new ModelTrouble('This model could not be read.'));
    reader.readAsDataURL(new Blob([bytes as BlobPart]));
  });

/** Its pictures no larger than `most` px a side, as WebP. */
const smaller = async (bytes: Uint8Array, most: number): Promise<Uint8Array> => {
  const scene = parseGlb(bytes);
  const made = new Map<number, { mime: string; bytes: Uint8Array }>();
  for (const [n, image] of scene.images.entries()) {
    const picture = await createImageBitmap(new Blob([image.bytes as BlobPart], { type: image.mime }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => null);
    if (!picture) continue;
    const k = Math.min(1, most / Math.max(picture.width, picture.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(picture.width * k)), Math.max(1, Math.round(picture.height * k)));
    canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 });
    const next = new Uint8Array(await blob.arrayBuffer());
    if (next.length < image.bytes.length) made.set(n, { mime: 'image/webp', bytes: next });
  }
  return withImages(bytes, made);
};

/** A layer's model from a file; throws in words the user can act on. */
export const modelFrom = async (file: File, say: (text: string) => void = () => {}): Promise<NonNullable<Layer['model']>> => {
  if (file.size > MOST_FILE) throw new ModelTrouble(`${file.name} is over 300 MB: save a lighter one.`);
  let bytes = new Uint8Array(await file.arrayBuffer());
  const scene = parseGlb(bytes);
  // A .gltf with everything in it is kept as a .glb: the same, packed tighter.
  if (openGlb(bytes).bin === null) bytes = withImages(bytes, new Map()) as typeof bytes;
  for (const most of [2048, 1024, 512]) {
    if (bytes.length <= MOST_BYTES) break;
    say(`Making the pictures of ${file.name} smaller`);
    bytes = (await smaller(bytes, most)) as typeof bytes;
  }
  if (bytes.length > MOST_BYTES) throw new ModelTrouble(`${file.name} is ${Math.round(bytes.length / 1e6)} MB even with small pictures; 12 MB is the most. Save a lighter one, with fewer triangles.`);
  return {
    src: `data:model/gltf-binary;base64,${await base64(bytes)}`,
    name: file.name.replace(/\.(glb|gltf)$/i, '').slice(0, 80),
    animations: scene.animations.slice(0, 60).map((a) => ({ name: a.name, seconds: Math.round(a.seconds * 1000) / 1000 })),
    dims: fitOf(boundsOf(scene, poseOf(scene, 0, 0))).dims,
  };
};
/** A new layer of it in the middle of the picture, lit, a shadow under it. */
export const modelLayer = (model: NonNullable<Layer['model']>, comp: Pick<Comp, 'w' | 'h'>): Partial<Layer> & { type: 'model' } => ({
  type: 'model',
  name: model.name,
  threeD: true,
  model: { ...model, size: modelSize(comp) },
  floorShadow: 45,
  transform: { position: [comp.w / 2, comp.h / 2, 0], rotationX: 8, rotationY: -25 },
});
