/*
 * Chat's animations (Video edit): what the user said becomes a motion comp.
 * The model writes it (server/lib/chatAnimation.js), the app's own engine
 * draws it, and its frames go back to the model, which puts right what is
 * wrong, twice at most. What comes out is an ordinary motion title: a draft
 * until it is kept, its words and colours rows in the Inspector, and it plays
 * and exports with no AI.
 */

import { apiJson } from './apiClient.ts';
import { BUNDLED_FONTS } from './bundledFonts.ts';
import { makeCanvas } from './comp/canvas.ts';
import { controlValue, wordControls } from './comp/controls.ts';
import { EFFECT_PARAMS } from './comp/effects.ts';
import { normalizeComp, type Comp, type CompControl, type Layer } from './comp/model.ts';
import { compReady, renderComp } from './comp/render.ts';
import { autoControls, autoEnds } from './comp/settings.ts';
import { SHAPE_NAMES } from './comp/shapeLibrary.ts';
import { unreadIn } from './comp/unread.ts';
import { EASES } from './comp/value.ts';
import { saidWords } from './sayIt.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';

/** How often its frames are looked at, each look one request. */
export const MOST_LOOKS = 2;
/** With no line and no length said. */
export const ANIMATION_SECONDS = 6;
/** Under this there is no time to come in, be read and go. */
export const SHORTEST_ANIMATION = 1;
/** As the server takes it (server/lib/chatAnimation.js MAX_COMP). */
const MAX_COMP = 60_000;

export interface AnimationAsk {
  say: string;
  brief: string;
  w: number;
  h: number;
  seconds: number;
  /** What is spoken while it shows. */
  spoken: string[];
  marked: string;
  overVideo: boolean;
  /** The user's own picture, to go by; base64. */
  reference?: string;
}
export interface AnimationAnswer {
  ok: boolean;
  name: string;
  wrong: string;
  comp: unknown;
}
type AnimationBody = AnimationAsk & { comp?: unknown; change?: boolean; look?: string; moments?: number[]; faults?: string[] };

/** What the engine draws, sent along so the server keeps no list of its own. */
export const animationOptions = () => ({
  effects: Object.fromEntries(Object.entries(EFFECT_PARAMS).filter(([type]) => type !== 'custom')),
  eases: Object.keys(EASES),
  shapes: [...SHAPE_NAMES],
  fonts: [...new Set(BUNDLED_FONTS.map((f) => f.family))],
});
const askAnimation = (body: AnimationBody, signal: AbortSignal) => apiJson<AnimationAnswer>('/edit-chat/animation', { body: { ...body, options: animationOptions() }, signal, retry: false });

/** A comp of the picture's shape, 1080 on its short side. */
export const compSize = (aspect: number) => {
  const even = (n: number) => Math.round(n / 2) * 2;
  return aspect >= 1 ? { w: even(1080 * aspect), h: 1080 } : { w: 1080, h: even(1080 / aspect) };
};

/* ---------- one that is there already ---------- */

/** Only what draws it: its settings and what Dhvani worked out are made again. */
const bare = ({ w, h, fps, duration, loop, bg, layers, assets }: Comp) => ({ w, h, fps, duration, ...(loop && { loop }), ...(bg && { bg }), layers, ...(assets && { assets }) });
const layersOf = (comp: Comp): Layer[] => [comp, ...Object.values(comp.assets ?? {})].flatMap((c) => c.layers);
/** Whether the model can be given it to change: no pictures, models or made effects in it, nothing that grows with its words, and short enough to write again. */
export const canChange = (comp: Comp): boolean =>
  !comp.grows && !comp.flow && !layersOf(comp).some((l) => l.image || l.model || l.cue || l.moves || l.effects?.some((e) => e.type === 'custom')) && JSON.stringify(bare(comp)).length <= MAX_COMP;

/* ---------- what is wrong with it ---------- */

/** Every wording a comp shows: still, in its keys, or written in an expression. */
const wordings = (comp: Comp): string[] => {
  const of = (v: unknown): string[] => {
    if (typeof v === 'string') return [v];
    if (!v || typeof v !== 'object') return [];
    const p = v as { k?: { v?: unknown }[]; x?: unknown; v?: unknown };
    return [
      ...(Array.isArray(p.k) ? p.k.flatMap((k) => of(k?.v)) : []),
      // A string handed to a function (layer("Title"), loopOut("cycle")) is not shown.
      ...(typeof p.x === 'string' ? [...p.x.matchAll(/(\(\s*)?(["'`])((?:(?!\2).)*)\2/g)].flatMap((m) => (m[1] ? [] : [m[3]])) : of(p.v)),
    ];
  };
  return layersOf(comp).flatMap((l) => (l.hidden ? [] : [...of(l.text?.text), ...of((l.particles as { text?: unknown } | undefined)?.text)]));
};
/** The words in it nobody said: not in `said`, nor in what it showed before. Signs and emoji alone are no words. */
export const ownWords = (comp: Comp, said: string, was?: Comp | null): string[] => {
  const before = was ? wordings(was).join('\n') : '';
  const given = (words: string) => !/[\p{L}\p{N}]/u.test(words) || saidWords(words, said) !== null || (before !== '' && saidWords(words, before) !== null);
  // Line by line: two things said apart may stand on two lines of one text.
  return [...new Set(wordings(comp).filter((w) => !given(w) && !w.split('\n').every(given)).map((w) => w.replace(/\s+/g, ' ').trim()))];
};

/* ---------- its frames ---------- */

export interface Sheet {
  /** A JPEG in base64: the moments side by side. */
  picture: string;
  moments: number[];
  /** What the engine could not work out while drawing it. */
  errors: string[];
}
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Coming in, standing and going out. */
export const momentsOf = (seconds: number): number[] => [Math.min(0.3, seconds * 0.08), Math.min(0.9, seconds * 0.2), seconds * 0.35, seconds * 0.55, seconds * 0.78, seconds - Math.min(0.15, seconds * 0.05)].map(r2);

/** What lies under it: the video's picture there; null when nothing does. */
export const openUnder = async (picture: Blob | null): Promise<ImageBitmap | null> => {
  if (!picture || typeof createImageBitmap === 'undefined') return null;
  const img = await createImageBitmap(picture).catch(() => null);
  const small = img && makeCanvas(24, 24);
  if (!img || !small) return null;
  small.ctx.drawImage(img, 0, 0, 24, 24);
  const { data } = small.ctx.getImageData(0, 0, 24, 24);
  // An empty project stands on a black video: there is nothing to see there.
  if (data.some((v, i) => i % 4 !== 3 && v > 24)) return img;
  img.close();
  return null;
};

/** Six moments of it in one picture, over what is under it. Null where there is nothing to draw on. */
export const drawSheet = async (comp: Comp, under: ImageBitmap | null): Promise<Sheet | null> => {
  if (typeof document === 'undefined') return null;
  await compReady(comp);
  const moments = momentsOf(comp.duration);
  const tall = comp.w < comp.h;
  const scale = (tall ? 640 : 400) / comp.h;
  const [w, h] = [Math.round(comp.w * scale), Math.round(comp.h * scale)];
  const across = tall ? 6 : 3;
  const [gap, head] = [8, 24];
  const canvas = Object.assign(document.createElement('canvas'), { width: across * (w + gap) - gap, height: Math.ceil(moments.length / across) * (h + head) });
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = '600 16px sans-serif';
  const errors = new Set<string>();
  let shown = 0;
  for (const [n, t] of moments.entries()) {
    const [x, y] = [(n % across) * (w + gap), Math.floor(n / across) * (h + head)];
    ctx.fillStyle = '#111111';
    ctx.fillText(`${t} s`, x + 2, y + 18);
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y + head, w, h);
    if (under) ctx.drawImage(under, x, y + head, w, h);
    const cell = makeCanvas(w, h);
    if (!cell) return null;
    renderComp(cell.ctx, comp, Math.min(t, comp.duration - 0.001), w, h, { errors });
    ctx.drawImage(cell.canvas as CanvasImageSource, x, y + head);
    const { data } = cell.ctx.getImageData(0, 0, w, h);
    for (let i = 3; i < data.length; i += 4 * 7) if (data[i] > 8) shown++;
  }
  if (!shown) errors.add('Nothing shows at any moment: look at the places, sizes, opacity, in and out of the layers.');
  return { picture: canvas.toDataURL('image/jpeg', 0.85).split(',')[1], moments, errors: [...errors] };
};

/* ---------- made ---------- */

/** The comp as it is kept: as long as its place, with rows in the Inspector for its words, fonts and colours. */
const finished = (comp: Comp, name: string, was?: Comp | null): Comp => {
  const made: Comp = { ...comp, ...(name || was?.name ? { name: name || was?.name } : {}) };
  // Settings the user had named stay on what is still there; the rest are picked anew.
  const old = (was?.controls ?? []).filter((c) => controlValue(made, c) !== undefined);
  const has = new Set(old.flatMap((c) => c.to.map((t) => `${t.asset ?? ''}/${t.layer}/${t.path}`)));
  const ids = new Set(old.map((c) => c.id));
  const more = autoControls(made).flatMap((c): CompControl[] => {
    const to = c.to.filter((t) => !has.has(`${t.asset ?? ''}/${t.layer}/${t.path}`));
    let id = c.id;
    for (let n = 2; ids.has(id); n++) id = `${c.id}-${n}`;
    ids.add(id);
    return to.length ? [{ ...c, id, to }] : [];
  });
  const controls = [...old, ...more].slice(0, 40);
  const fixedEnds = autoEnds(made);
  return { ...made, ...(controls.length ? { controls } : {}), ...(fixedEnds ? { fixedEnds } : {}) };
};

export interface MadeAnimation {
  comp: Comp;
  name: string;
  /** What the user should know before keeping it. */
  warn: string[];
}
export interface AnimationTools {
  ask: (body: AnimationBody, signal: AbortSignal) => Promise<AnimationAnswer>;
  draw: (comp: Comp, under: ImageBitmap | null) => Promise<Sheet | null>;
}
/**
 * An animation made, looked at and put right. `was`: the one to change.
 * `said`: all the user said in the chat, whose words alone it may show.
 * Throws when no answer was an animation.
 */
export const makeAnimation = async (
  asked: AnimationAsk,
  how: { was?: Comp | null; said: string; under?: ImageBitmap | null; signal: AbortSignal; onBusy?: (what: string) => void },
  { ask, draw }: AnimationTools = { ask: askAnimation, draw: drawSheet }
): Promise<MadeAnimation> => {
  const { was = null, under = null, signal, onBusy } = how;
  const may = [how.said, ...asked.spoken].join('\n');
  const warn: string[] = [];
  let name = '';
  let comp: Comp | null = null;
  /** What of the answer the engine does not know. */
  let unread: string[] = [];
  const take = (answer: AnimationAnswer): boolean => {
    const read = normalizeComp(answer.comp);
    if (!read?.layers.length) return false;
    comp = { ...read, duration: asked.seconds };
    unread = unreadIn(answer.comp);
    name = answer.name || name;
    return true;
  };

  onBusy?.(was ? 'Changing the animation' : 'Drawing the animation');
  const first: AnimationBody = { ...asked, ...(was && { comp: bare(was), change: true }) };
  if (!take(await ask(first, signal))) {
    signal.throwIfAborted();
    if (!take(await ask({ ...first, faults: ['It held no comp with layers.'] }, signal))) throw new Error('The AI did not give an animation. Say it another way, or in two smaller steps.');
  }
  signal.throwIfAborted();

  let sheet = await draw(comp!, under);
  for (let look = 1; look <= MOST_LOOKS && sheet; look++) {
    signal.throwIfAborted();
    onBusy?.(look === 1 ? 'Looking at it' : 'Looking at it again');
    const words = ownWords(comp!, may, was);
    const faults = [...sheet.errors, ...unread, ...(words.length ? [`These words are not the user's: ${words.map((w) => `“${w}”`).join(', ')}. Take them out, unless the user asked you to think of the words.`] : [])];
    let answer: AnimationAnswer;
    try {
      answer = await ask({ ...asked, comp: bare(comp!), look: sheet.picture, moments: sheet.moments, faults }, signal);
    } catch (err) {
      if (signal.aborted) throw err;
      // It is there and can be used; only nobody looked it over.
      warn.push('The AI could not look at how it came out: play it before you keep it.');
      break;
    }
    signal.throwIfAborted();
    const before = { comp, unread, name };
    if (answer.ok || !take(answer)) break;
    const next = await draw(comp!, under);
    if (!next || next.errors.length + unread.length > sheet.errors.length + before.unread.length) {
      // Put right into something worse: the one before stays.
      ({ comp, unread, name } = before);
      break;
    }
    sheet = next;
  }

  const words = ownWords(comp!, may, was);
  if (words.length) warn.push(`Not your words: ${words.map((w) => `“${w}”`).join(', ')}. Read them, and change them in the Inspector.`);
  if (sheet?.errors.length || unread.length) warn.push('A part of it could not be drawn: play it before you keep it, or say what is missing.');
  return { comp: finished(comp!, name, was), name: name || was?.name || '', warn };
};

/** A wording as the comp's bar on the timeline shows it. */
const barWords = (comp: Comp): string => {
  const first = wordControls(comp)[0];
  return String((first && controlValue(comp, first)) || comp.name || 'Animation').replace(/\s+/g, ' ').trim();
};
/** The comp as the text that carries it, over the whole picture. */
export const animationItem = (comp: Comp, start: number, end: number, length: number): TextItem => {
  const said = barWords(comp);
  return { ...newTextItem(start, length), start, end, text: said, sub: said, x: 0.5, y: 0.5, title: 'none', effect: 'plain', animIn: 'none', animOut: 'none', loop: 'none', comp };
};
/** One that is there with its comp changed; where it lies and how big stay. */
export const withComp = (item: TextItem, comp: Comp): TextItem => ({ ...item, comp, text: barWords(comp), sub: barWords(comp) });
/** When to look at one: as soon as all of it has come in, as at its start there is often nothing yet. */
export const standsAt = (item: TextItem): number => {
  const long = item.end - item.start;
  return item.start + Math.min(long * 0.6, Math.max(long * 0.35, item.comp?.fixedEnds?.in ?? 0));
};
/** What the chat calls it. */
export const animationName = (item: TextItem): string => item.comp?.name || item.text.replace(/\s+/g, ' ').trim() || 'Animation';

/** Whether a request failed because the AI could not be reached: no internet, or its gateway is off. */
export const isOffline = (err: unknown): boolean => {
  const { code = '', message = '' } = (err ?? {}) as { code?: string; message?: string };
  if (code === 'backend_unreachable') return false;
  return code === 'network_error' || /fetch failed|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED/.test(message) || (typeof navigator !== 'undefined' && navigator.onLine === false && /provider_unavailable|timeout/.test(code));
};
export const OFFLINE = 'The AI could not be reached. It needs the internet, unless it runs on this computer. Titles and your own animations work without it.';
