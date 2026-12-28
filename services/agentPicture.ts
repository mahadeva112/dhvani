/*
 * A picture for a layer of a motion comp, given by an AI app as a file: it is
 * read here as the Motion editor reads one, made as big as it will be shown
 * and kept in the comp itself, so the project carries it.
 */

import { apiGetAudio } from './apiClient';
import { importFootage } from './comp/media.ts';
import { isModelFile, modelFrom } from './comp/modelFile.ts';
import type { Comp } from './comp/model.ts';

const size = (v: unknown, fallback: number) => (Number(v) > 0 ? Math.min(3840, Math.max(1, Number(v))) : fallback);

/** `args`: w and h it fits in, and the comp's fps and duration (a GIF or video is read frame by frame at them). */
export const pictureForAi = async (offered: { token: string; name: string }, args: Record<string, unknown>) => {
  const blob = await apiGetAudio(`/agent/app/media/${encodeURIComponent(offered.token)}`);
  const file = new File([blob], offered.name, { type: blob.type || '' });
  if (isModelFile(file)) {
    const model = await modelFrom(file).catch((err) => {
      throw new Error(`${offered.name} could not be put in the comp: ${err instanceof Error ? err.message : String(err)}`);
    });
    return { model };
  }
  if (!/^(image|video)\//.test(file.type)) throw new Error(`${offered.name} is not a picture, a GIF or a video.`);
  const box = { w: size(args.w, 1920), h: size(args.h, 1080), fps: size(args.fps, 30), duration: size(args.duration, 5), layers: [] } as Comp;
  try {
    const layer = await importFootage([file], box, () => {});
    return { image: layer.image, ...(layer.out !== undefined && { seconds: layer.out }) };
  } catch (err) {
    throw new Error(`${offered.name} could not be put in the comp: ${err instanceof Error ? err.message : String(err)}`);
  }
};
