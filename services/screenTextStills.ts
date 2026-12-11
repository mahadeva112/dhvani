import { drawTextCover, drawTextItem, loadCovers, type TextItem } from './textOverlay.ts';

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

/** Video edit's texts that replace words on screen (those the Screen page made), in time order, each a still named after the project. */
export const screenStills = (texts: TextItem[] | null | undefined, fileStem: string): ScreenStill[] =>
  (texts ?? [])
    .filter((t) => t.screen && t.end > t.start && (t.text.trim() || t.cover))
    .sort((a, b) => a.start - b.start)
    .map((item, i) => {
      const length = item.end - item.start;
      const half = length / 2;
      return {
        item,
        fileName: `${fileStem} - screen text ${i + 1}.png`,
        name: `Screen text ${i + 1}${item.text.trim() ? ` · ${item.text.trim().replace(/\s+/g, ' ').slice(0, 40)}` : ''}`,
        start: item.start,
        length,
        fadeIn: item.animIn !== 'none' ? Math.min(half, Math.max(0, item.animSeconds ?? 0)) : 0,
        fadeOut: item.animOut !== 'none' ? Math.min(half, Math.max(0, item.outSeconds ?? 0)) : 0,
      };
    });

/** The still's picture: its cover, then its words fully in, on a clear frame `width` × `height`. */
export const renderScreenStill = async (still: ScreenStill, width: number, height: number): Promise<Blob> => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The screen text could not be drawn here.');
  await loadCovers([still.item]);
  await document.fonts?.load(`700 32px "${still.item.font}"`, still.item.text || 'Aa').catch(() => undefined);
  if (still.item.cover) drawTextCover(ctx, still.item, width, height);
  drawTextItem(ctx, still.item, width, height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The screen text could not be saved as a picture.'))), 'image/png'));
};
