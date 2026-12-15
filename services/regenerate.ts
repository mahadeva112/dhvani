import { replacementText, type ScreenFind, type ShareBox } from './screenText.ts';
import type { TextItem } from './textOverlay';

/*
 * Regenerate in the dub language (Video edit, Mock A + B): a stretch of video
 * (a clip on V2 and up, or a part of V1) is cut into shots, each shot read
 * (what it shows, how it moves, the words written in it with those words in
 * the dub language), then made again shot by shot with the video model, from
 * the shot's first frame. The new shots land on the track above; the old
 * video stays under them. The translated words go over them as Video edit
 * texts that cover the old ones (as the Screen page does), or the model draws
 * them, as the user picks.
 */

/** A word written in a shot, and what it says in the dub language. */
export interface RegenText {
  /** A burned-in subtitle (the spoken words written out), or writing that is part of the picture. Subtitles are left out: the dub has its own. */
  kind?: 'subtitle' | 'text';
  text: string;
  /** In the dub language; editable before anything is made. */
  replace: string;
  /** Where its letters are, in shares of the picture. */
  box: ShareBox;
  color: string;
  background: string;
}

export interface RegenShot {
  start: number;
  end: number;
  /** The video model's prompt for the shot (English), editable. */
  description: string;
  motion: string;
  texts: RegenText[];
  /** The shot's first frame, small, as a JPEG data URL: the "before" picture. */
  thumb?: string;
  /** Left as it is: nothing is made for it. */
  keep?: boolean;
  /** The clip made for it, once it landed (its id changes with each new take). */
  clipId?: string;
  /** The texts put over it (DHVANI draws the words). */
  textIds?: string[];
}

/** How a shot is made: from its first frame and description, or from the description alone. ('motion' needs a model that takes a video.) */
export type RegenHow = 'frame' | 'prompt';
/** Who writes the words: DHVANI over the new shot, or the video model in it. */
export type RegenTextBy = 'dhvani' | 'model';

export interface RegenGroup {
  id: string;
  /** What is made again: 'v1' (a part of the main video) or a clip's id. */
  source: string;
  /** Its name, for the window's title. */
  name: string;
  /** The track the new shots land on. */
  track: number;
  start: number;
  end: number;
  language: string;
  note: string;
  how: RegenHow;
  textBy: RegenTextBy;
  /** draft: not read yet (V1's box can still be moved); read: shots known; made: Regenerate was pressed. */
  state: 'draft' | 'read' | 'made';
  shots: RegenShot[];
  /** Why reading failed (the gateway's own words). */
  error?: string;
}

export const MAX_REGEN_SECONDS = 60;
export const MAX_REGEN_SHOTS = 8;
/** Shorter than this, a shot joins its neighbour. */
export const MIN_SHOT_SECONDS = 0.8;

/** How unlike two small frames are, 0 (same) to 1, from their RGB values. */
export const frameDiff = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    count += 3;
  }
  return sum / (count * 255);
};

/**
 * The shots of `start`–`end` from frames sampled at `times`: a cut where two
 * frames in a row differ by more than `threshold` and much more than the
 * frames around them (a pan or a fade changes slowly; a cut jumps). Shots
 * shorter than MIN_SHOT_SECONDS join the one before; more than `maxShots`,
 * the shortest join their neighbours.
 */
export const shotsFrom = (
  start: number,
  end: number,
  times: number[],
  diffs: number[],
  { threshold = 0.14, maxShots = MAX_REGEN_SHOTS }: { threshold?: number; maxShots?: number } = {}
): { start: number; end: number }[] => {
  const cuts: number[] = [];
  for (let i = 1; i < times.length && i < diffs.length + 1; i++) {
    const d = diffs[i - 1];
    const around = [diffs[i - 2], diffs[i]].filter((v): v is number => Number.isFinite(v));
    const usual = around.length ? Math.max(...around) : 0;
    if (d > threshold && d > usual * 1.8) cuts.push(times[i]);
  }
  let edges = [start, ...cuts.filter((t) => t > start && t < end), end];
  // Too short a shot joins the one before (the first joins the next).
  for (let i = 1; i < edges.length - 1; ) {
    if (edges[i] - edges[i - 1] < MIN_SHOT_SECONDS || (i === edges.length - 2 && edges[i + 1] - edges[i] < MIN_SHOT_SECONDS)) edges.splice(i, 1);
    else i++;
  }
  while (edges.length - 1 > maxShots) {
    let shortest = 1;
    for (let i = 1; i < edges.length - 1; i++) {
      const len = Math.min(edges[i] - edges[i - 1], edges[i + 1] - edges[i]);
      const best = Math.min(edges[shortest] - edges[shortest - 1], edges[shortest + 1] - edges[shortest]);
      if (len < best) shortest = i;
    }
    edges = edges.filter((_, i) => i !== shortest);
  }
  const round = (t: number) => Math.round(t * 1000) / 1000;
  return edges.slice(1).map((e, i) => ({ start: round(edges[i]), end: round(e) }));
};

/** Burned-in subtitles are left out of the new shot (the dub's own captions take their place); every other writing is made in the language. */
export const isSubtitle = (t: Pick<RegenText, 'kind'>) => t.kind === 'subtitle';
/** The words a shot's new version writes in the language. */
export const wordsToWrite = (texts: RegenText[]) => texts.filter((t) => !isSubtitle(t) && t.replace.trim());

/** The video model's prompt for one shot. */
export const shotPrompt = (shot: Pick<RegenShot, 'description' | 'motion' | 'texts'>, opts: { language: string; note: string; how: RegenHow; textBy: RegenTextBy }) => {
  const said = shot.description.trim();
  const parts = said ? [/[.!?]$/.test(said) ? said : `${said}.`] : [];
  if (shot.motion.trim()) parts.push(`Movement: ${shot.motion.trim()}.`);
  if (opts.note.trim()) parts.push(opts.note.trim().replace(/\.?$/, '.'));
  if (opts.how === 'frame') parts.push('Continue from the start picture, keeping its look, colours and style.');
  const texts = wordsToWrite(shot.texts);
  if (opts.textBy === 'model' && texts.length) {
    parts.push(`Written words, in ${opts.language}: ${texts.map((t) => `"${t.replace.trim().replace(/\n/g, ' ')}" in place of "${t.text.replace(/\n/g, ' ')}"`).join('; ')}.`);
  } else {
    parts.push('Do not add any new words, letters or captions; leave written areas as they are.');
  }
  if (shot.texts.some(isSubtitle)) parts.push('No subtitles: leave out the subtitle lines of the start picture and keep that part of the picture clean.');
  return parts.join(' ').replace(/\s+/g, ' ').trim();
};

/** The text that puts a translated word over a new shot (on the timeline, `start`–`end`), covering the old letters. */
export const regenText = (t: RegenText, span: { start: number; end: number }, id: string, aspect: number, font?: string): TextItem => {
  const find: ScreenFind = {
    id,
    text: t.text,
    kind: 'title',
    start: span.start,
    end: span.end,
    box: t.box,
    look: { box: t.box, textColor: t.color, bandColor: t.background, in: { kind: 'cut', seconds: 0.1 }, out: { kind: 'cut', seconds: 0.1 } },
    replace: t.replace,
  };
  return { ...replacementText(find, { id, aspect, cover: 'band', font }), screen: undefined };
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const color = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback);

/** Saved groups made safe on open; a group's clips that are gone are forgotten. */
export const cleanRegens = (raw: unknown, clipIds: ReadonlySet<string>): RegenGroup[] => {
  if (!Array.isArray(raw)) return [];
  const out: RegenGroup[] = [];
  for (const g of raw) {
    if (!g || typeof g !== 'object') continue;
    const r = g as Partial<RegenGroup>;
    const start = num(r.start);
    const end = num(r.end);
    const track = num(r.track);
    if (typeof r.id !== 'string' || typeof r.source !== 'string' || start === null || end === null || !(end > start) || track === null || track < 2) continue;
    if (r.source !== 'v1' && !clipIds.has(r.source) && r.state !== 'made') continue;
    const shots: RegenShot[] = (Array.isArray(r.shots) ? r.shots : []).flatMap((s) => {
      const ss = num(s?.start);
      const se = num(s?.end);
      if (ss === null || se === null || !(se > ss)) return [];
      const texts: RegenText[] = (Array.isArray(s.texts) ? s.texts : []).flatMap((t) => {
        const b = t?.box;
        if (!t || typeof t.text !== 'string' || !b || ![b.x, b.y, b.w, b.h].every((v) => Number.isFinite(v))) return [];
        return [{ ...(t.kind === 'subtitle' && { kind: 'subtitle' as const }), text: t.text, replace: str(t.replace, 300), box: { x: b.x, y: b.y, w: b.w, h: b.h }, color: color(t.color, '#ffffff'), background: color(t.background, '#000000') }];
      });
      return [
        {
          start: ss,
          end: se,
          description: str(s.description, 1000),
          motion: str(s.motion, 200),
          texts,
          ...(typeof s.thumb === 'string' && s.thumb.startsWith('data:image/') && { thumb: s.thumb }),
          ...(s.keep === true && { keep: true }),
          ...(typeof s.clipId === 'string' && clipIds.has(s.clipId) && { clipId: s.clipId }),
          ...(Array.isArray(s.textIds) && { textIds: s.textIds.filter((id): id is string => typeof id === 'string') }),
        },
      ];
    });
    out.push({
      id: r.id,
      source: r.source,
      name: str(r.name, 200) || 'Clip',
      track: Math.round(track),
      start,
      end,
      language: str(r.language, 40),
      note: str(r.note, 500),
      how: r.how === 'prompt' ? 'prompt' : 'frame',
      textBy: r.textBy === 'model' ? 'model' : 'dhvani',
      state: r.state === 'made' ? 'made' : shots.length ? 'read' : 'draft',
      shots,
      ...(typeof r.error === 'string' && r.error && { error: r.error }),
    });
  }
  return out;
};
