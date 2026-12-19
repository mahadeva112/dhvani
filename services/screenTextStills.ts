import { drawTextCover, drawTextItem, loadCovers, type TextItem } from './textOverlay.ts';
import { lottieReady } from './lottieLayer.ts';

/** One Screen page replacement as DaVinci gets it: a picture the size of the frame, clear round the words, shown from `start` for `length` seconds. */
export interface ScreenStill {
  item: TextItem;
  fileName: string;
  name: string;
  start: number;
  length: number;
  /** Seconds it fades in and out (any way it came in or went in Dhvani becomes a fade in Resolve). */
  fadeIn: number;
  fadeOut: number;
}

/**
 * Video edit's texts for Resolve, in time order, each a still (or clip) named
 * after the project: the Screen page's replacements ("screen text N") and
 * Video edit's own titles, names and animations ("text N"). `screenOnly`
 * keeps only the replacements.
 */
export const screenStills = (texts: TextItem[] | null | undefined, fileStem: string, screenOnly = false): ScreenStill[] => {
  const counts = { screen: 0, text: 0 };
  return (texts ?? [])
    .filter((t) => (!screenOnly || t.screen) && t.end > t.start && (t.text.trim() || t.cover || t.lottie || t.title !== 'none'))
    .map((item, order) => ({ item, order }))
    .sort((a, b) => a.item.start - b.item.start || a.order - b.order)
    .map(({ item }) => {
      const length = item.end - item.start;
      const half = length / 2;
      const kind = item.screen ? 'screen' : 'text';
      const i = ++counts[kind];
      const label = kind === 'screen' ? 'Screen text' : 'Text';
      return {
        item,
        fileName: `${fileStem} - ${kind === 'screen' ? 'screen text' : 'text'} ${i}.png`,
        name: `${label} ${i}${item.text.trim() ? ` · ${item.text.trim().replace(/\s+/g, ' ').slice(0, 40)}` : ''}`,
        start: item.start,
        length,
        fadeIn: item.animIn !== 'none' ? Math.min(half, Math.max(0, item.animSeconds ?? 0)) : 0,
        fadeOut: item.animOut !== 'none' ? Math.min(half, Math.max(0, item.outSeconds ?? 0)) : 0,
      };
    });
};

/**
 * A track for each still over the clips (0 = the first above them): the
 * lowest one free all its time, so no two overlap on one track in Resolve.
 * Texts earlier in Video edit's list stay under later ones when they overlap.
 */
export const stillTracks = (stills: Pick<ScreenStill, 'start' | 'length'>[]): number[] => {
  const ends: number[] = [];
  return stills.map((st) => {
    let track = ends.findIndex((end) => end <= st.start + 1e-6);
    if (track < 0) track = ends.length;
    ends[track] = st.start + st.length;
    return track;
  });
};

/** The still's picture: its cover, then its words fully in, on a clear frame `width` × `height`. */
export const renderScreenStill = async (still: ScreenStill, width: number, height: number): Promise<Blob> => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The screen text could not be drawn here.');
  await loadCovers([still.item]);
  await lottieReady([still.item]);
  await document.fonts?.load(`700 32px "${still.item.font}"`, still.item.text || 'Aa').catch(() => undefined);
  if (still.item.cover) drawTextCover(ctx, still.item, width, height);
  drawTextItem(ctx, still.item, width, height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The screen text could not be saved as a picture.'))), 'image/png'));
};
