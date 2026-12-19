import { apiBlob, apiJson } from './apiClient';
import type { Density, DirectorWant, ReferenceScreen, RefRole, TitleSpot, VisualSpot } from './visualDirector';

/* Visual Director's calls to the Dhvani server. */

export const toBase64 = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export const planVisuals = (
  body: {
    lines: { start: number; end: number; text: string }[];
    language?: string;
    density: Density;
    aspect: string;
    bible: string;
    refs: { id: string; role: RefRole; note: string }[];
    limit: number;
    want?: DirectorWant;
  },
  signal: AbortSignal
) => apiJson<{ spots: VisualSpot[]; titles?: TitleSpot[] }>('/visual-director/plan', { body, signal, retry: false });

export const describeRefs = async (refs: ReferenceScreen[], signal: AbortSignal) => {
  const sent = await Promise.all(refs.map(async (r) => ({ id: r.id, role: r.role, image: await toBase64(r.file) })));
  return apiJson<{ refs: { id: string; note: string }[]; bible: string; palette: string[] }>('/visual-director/describe', { body: { refs: sent }, signal, retry: false });
};

/** The user's own picture as a still clip `seconds` long, the whole picture showing. */
export const stillFromPicture = async (file: File, seconds: number, size: { width: number; height: number } | undefined, signal: AbortSignal) => {
  const blob = await apiBlob('/media-generation/still', { image: await toBase64(file), clipSeconds: Math.min(30, Math.max(0.5, seconds)), ...size }, { signal, retry: false });
  const name = file.name.replace(/\.[^.]+$/, '') || 'picture';
  return new File([blob], `${name}.mp4`, { type: 'video/mp4', lastModified: Date.now() });
};

