import { apiJson, apiPutBlobLines, DhvaniApiError } from './apiClient';
import { transcribeOnly } from './subtitleService';
import { drawTextItem, type TextItem } from './textOverlay';
import { lookName, saidIn, type MeasureText, type SeenFile, type SpokenWord, type StoryLook, type StoryOptions, type StoryPlan } from './story';

/*
 * Story's calls to the Dhvani server (server/routes/story.js), and what they
 * need from the page: the stills laid on sheets for the AI, and a text
 * measured as it will be drawn.
 */

interface SeenAnswer {
  duration: number;
  width: number;
  height: number;
  sound: boolean;
  looks: { from: number; to: number; light: number; shake: number; still: string }[];
}

/** Goes through one file on this computer (ffmpeg, no AI): its shots, a still of each, how light and how steady they are. */
export const seeFootage = async (file: File, key: string, max: number, { signal, onProgress }: { signal: AbortSignal; onProgress: (share: number) => void }): Promise<SeenFile> => {
  let done: SeenAnswer | null = null;
  let failure: DhvaniApiError | null = null;
  await apiPutBlobLines(
    `/story/see?max=${max}`,
    file,
    (line) => {
      if (typeof line.progress === 'number') onProgress(line.progress);
      if (line.done) done = line as unknown as SeenAnswer;
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!done) throw new DhvaniApiError('Looking at the footage stopped before it was finished.', { code: 'footage_stopped' });
  const { looks, ...rest } = done as SeenAnswer;
  return { key, name: file.name, ...rest, told: false, words: null, looks: looks.map((l) => ({ ...l, what: '', x: 0.5, y: 0.5, speaker: false, use: true, why: '' })) };
};

/** What is said in a file, word by word (ElevenLabs). A file nobody speaks in has none. */
export const hearFootage = async (file: File, signal: AbortSignal): Promise<{ words: SpokenWord[]; language: string }> => {
  try {
    const heard = await transcribeOnly(file, { signal });
    return { words: heard.words.filter((w) => w.text.trim()).map((w) => ({ text: w.text.trim(), start: w.start, end: w.end })), language: heard.detectedLanguage };
  } catch (err) {
    if (err instanceof DhvaniApiError && /^(empty_transcription|no_timestamps|no_audio)$/.test(String(err.code))) return { words: [], language: '' };
    throw err;
  }
};

/** Nine stills a sheet, six sheets a question. A tall still gets a tall cell, or the AI would see it a third of the size. */
const SHEET = { cells: 9, perAsk: 6, wide: { cols: 3, width: 320, height: 180 }, tall: { cols: 5, width: 180, height: 320 } };
const picture = (jpeg: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A still of the footage could not be read.'));
    img.src = `data:image/jpeg;base64,${jpeg}`;
  });

/** Nine stills on one sheet, each with its name on it, so the AI cannot mix them up. */
const sheetOf = async (cells: { id: string; still: string }[]): Promise<{ ids: string[]; image: string }> => {
  const images = await Promise.all(cells.map((c) => picture(c.still)));
  const { cols, width, height } = images.filter((i) => i.height > i.width).length > images.length / 2 ? SHEET.tall : SHEET.wide;
  const canvas = document.createElement('canvas');
  canvas.width = cols * width;
  canvas.height = Math.ceil(cells.length / cols) * height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#101114';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const [n, cell] of cells.entries()) {
    const img = images[n];
    const x = (n % cols) * width;
    const y = Math.floor(n / cols) * height;
    const k = Math.min(width / img.width, height / img.height);
    ctx.drawImage(img, x + (width - img.width * k) / 2, y + (height - img.height * k) / 2, img.width * k, img.height * k);
    ctx.font = 'bold 20px Arial, sans-serif';
    const w = ctx.measureText(cell.id).width + 14;
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, w, 26);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(cell.id, x + 7, y + 20);
  }
  return { ids: cells.map((c) => c.id), image: canvas.toDataURL('image/jpeg', 0.8).split(',')[1] };
};

/** The AI looks at the stills not told of yet: what is in each, and whether it can be used. */
export const tellFootage = async (files: SeenFile[], { signal, onFile }: { signal: AbortSignal; onFile: (files: SeenFile[]) => void }): Promise<SeenFile[]> => {
  const cells = files.flatMap((f, i) => (f.told ? [] : f.looks.map((l, n) => ({ id: lookName(i, n), file: f, look: l, still: l.still }))));
  const told = new Map<string, Pick<StoryLook, 'what' | 'x' | 'y' | 'speaker' | 'use' | 'why'>>();
  const each = SHEET.cells * SHEET.perAsk;
  for (let at = 0; at < cells.length; at += each) {
    const part = cells.slice(at, at + each);
    const sheets = [];
    for (let k = 0; k < part.length; k += SHEET.cells) sheets.push(await sheetOf(part.slice(k, k + SHEET.cells)));
    const { looks } = await apiJson<{ looks: ({ id: string } & Pick<StoryLook, 'what' | 'x' | 'y' | 'speaker' | 'use' | 'why'>)[] }>('/story/describe', {
      body: { sheets, looks: part.map(({ id, look, file }) => ({ id, seconds: look.to - look.from, light: look.light, shake: look.shake, said: saidIn(file.words, look.from, look.to) })) },
      signal,
      retry: false,
    });
    for (const { id, ...rest } of looks) told.set(id, rest);
    const seen = files.map((f, i) => (f.told ? f : { ...f, looks: f.looks.map((l, n) => ({ ...l, ...told.get(lookName(i, n)) })) }));
    onFile(seen);
  }
  return files.map((f, i) => (f.told ? f : { ...f, told: true, looks: f.looks.map((l, n) => ({ ...l, ...told.get(lookName(i, n)) })) }));
};

/** The film planned from what was seen and heard. */
export const planStory = (files: SeenFile[], options: StoryOptions & { tall: boolean }, { pace, before, letters, signal }: { pace?: number; before: string[]; letters: string[]; signal: AbortSignal }) =>
  apiJson<StoryPlan>('/story/plan', {
    body: {
      files: files.map((f, i) => ({ id: letters[i], duration: f.duration, words: f.words ?? [], looks: f.looks.map(({ still: _still, ...l }, n) => ({ id: lookName(i, n), ...l })) })),
      seconds: options.seconds,
      shape: options.tall ? '9:16' : '16:9',
      words: options.words,
      about: options.about,
      language: files.find((f) => f.words?.length)?.language ?? '',
      textLanguage: options.language ?? '',
      pace: pace ?? 0,
      before,
    },
    signal,
    retry: false,
  });

let paper: CanvasRenderingContext2D | null = null;
/** A text's size on a picture, by drawing it: as the preview and the MP4 will. */
export const measureText: MeasureText = (item: TextItem, aspect: number) => {
  const height = 540;
  const width = Math.round(height * aspect);
  paper ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!paper) return { w: 0.5, h: item.size / 80 };
  if (paper.canvas.width !== width || paper.canvas.height !== height) Object.assign(paper.canvas, { width, height });
  const box = drawTextItem(paper, { ...item, x: 0.5, y: 0.5, keys: undefined }, width, height);
  return box ? { w: box.w / width, h: box.h / height } : { w: 0.5, h: item.size / 80 };
};
