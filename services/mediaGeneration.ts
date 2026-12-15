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

export const generateMediaImage = (prompt: string, signal: AbortSignal, clipSeconds?: number, size?: { width: number; height: number }) =>
  apiBlob('/media-generation/image', { prompt, clipSeconds, ...size }, { signal, retry: false });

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

/** Where one timeline generation is: shown on its box. */
export interface ClipProgress {
  text: string;
  /** 0–100 when the gateway says, else null. */
  percent: number | null;
}

const VIDEO_WAIT_MS = 15 * 60_000;

/**
 * One clip for the timeline, start to finish: an image comes back as a still
 * clip `seconds` long in the timeline's picture `size`; a video is started,
 * followed until it is ready, and downloaded.
 */
export const generateTimelineClip = async (
  { kind, prompt, seconds, size, reference }: { kind: GenerationProfile; prompt: string; seconds: number; size?: { width: number; height: number }; reference?: File | null },
  signal: AbortSignal,
  onProgress: (progress: ClipProgress) => void,
): Promise<File> => {
  let blob: Blob;
  if (kind === 'image') {
    onProgress({ text: 'Making the image', percent: null });
    blob = await generateMediaImage(prompt, signal, Math.min(30, Math.max(0.5, Math.round(seconds * 1000) / 1000)), size);
  } else {
    onProgress({ text: 'Sending', percent: null });
    let job = await startMediaVideo('video', prompt, reference ?? null, signal);
    const deadline = Date.now() + VIDEO_WAIT_MS;
    while (job.status === 'queued' || job.status === 'in_progress') {
      if (Date.now() >= deadline) throw new Error('The gateway is still working after 15 minutes. Try again later.');
      onProgress({ text: job.status === 'queued' ? 'Queued' : 'Rendering', percent: job.progress });
      await new Promise((resolve) => window.setTimeout(resolve, 4000));
      signal.throwIfAborted();
      job = await getMediaVideo(job.id, signal);
    }
    if (job.status === 'failed') throw new Error(job.error || 'The gateway could not generate the video.');
    onProgress({ text: 'Downloading', percent: 100 });
    blob = await downloadMediaVideo(job.id, signal);
  }
  signal.throwIfAborted();
  const extension = blob.type === 'video/webm' ? 'webm' : 'mp4';
  const name = prompt.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 32) || `generated-${kind}`;
  return new File([blob], `${name}.${extension}`, { type: blob.type || 'video/mp4', lastModified: Date.now() });
};
