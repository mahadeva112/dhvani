import { apiBlob, apiGet, apiGetBlob, apiJson } from './apiClient';

export interface MediaGenerationSettings {
  url: string;
  hasKey: boolean;
  imageModel?: string;
  videoModel?: string;
  animationModel?: string;
}

export type GenerationProfile = 'image' | 'video';
export type GenerationKind = 'image' | 'video' | 'animation';

interface VideoJob {
  id: string;
  status: 'queued' | 'in_progress' | 'completed' | 'failed';
  progress: number | null;
  error?: string;
}

const settingsPath = (profile: GenerationProfile) => profile === 'video' ? '/settings/video-generation' : '/settings/media-generation';
const videoPath = '/media-generation/video';

export const getMediaGenerationSettings = (profile: GenerationProfile, signal: AbortSignal) =>
  apiGet<MediaGenerationSettings>(settingsPath(profile), { signal });

export const saveMediaGenerationSettings = (profile: GenerationProfile, settings: Omit<MediaGenerationSettings, 'hasKey'>, apiKey: string | null) => {
  const { url, imageModel, videoModel, animationModel } = settings;
  const models = profile === 'video' ? { videoModel, animationModel } : { imageModel };
  return apiJson<MediaGenerationSettings>(settingsPath(profile), { body: { url, apiKey, ...models }, retry: false });
};

export const testVideoGenerationSettings = (settings: { url: string; videoModel: string; animationModel: string }, apiKey: string | null, signal: AbortSignal) =>
  apiJson<{ modelsFound: number; videoModelListed: boolean | null; animationModelListed: boolean | null }>(
    '/settings/video-generation/test', { body: { ...settings, apiKey }, signal, retry: false },
  );

export const generateMediaImage = (prompt: string, signal: AbortSignal, clipSeconds?: number) =>
  apiBlob('/media-generation/image', { prompt, clipSeconds }, { signal, retry: false });

const readReference = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

export const startMediaVideo = async (kind: 'video' | 'animation', prompt: string, reference: File | null, signal: AbortSignal) => {
  const base64 = reference ? await readReference(reference) : undefined;
  return apiJson<VideoJob>(videoPath, { body: { kind, prompt, reference: base64 }, signal, retry: false });
};

export const getMediaVideo = (id: string, signal: AbortSignal) =>
  apiGet<VideoJob>(`${videoPath}/${id}`, { signal, retry: false });

export const downloadMediaVideo = (id: string, signal: AbortSignal) =>
  apiGetBlob(`${videoPath}/${id}/content`, { signal, retry: false });
