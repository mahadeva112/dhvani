/*
 * Say it (Video edit › AI tools › Say it, docs/say-it-animation-mock.html):
 * the user says in words how a text should come, move and go; the model
 * answers with a text's settings (server/lib/sayIt.js), and here they are laid
 * over the text through changeText, so what comes out is an ordinary text the
 * Inspector and Motion can change by hand.
 *
 * The words are the user's: the model may only copy them out of the sentence.
 * Nothing here touches the project; the draft goes in when it is kept.
 */

import { apiJson } from './apiClient.ts';
import { changeText } from './agentText.ts';
import { FONT_KINDS, faceFor, type FontKind } from './fontKinds.ts';
import { BUILD_PROPS, EASE_KINDS, buildMs, type BuildAnim, type BuildBy, type BuildPart } from './motion/build.ts';
import { drawTextItem, freeTextRow, newTextItem, textBuilt, TEXT_EFFECTS, TEXT_INS, TEXT_LOOPS, TEXT_OUTS, type TextItem, type TextKeys } from './textOverlay.ts';

export interface SayAnswer {
  change: Record<string, unknown>;
  /** What the text will do, in the user's language. */
  note: string;
  /** Asked when the sentence could not be followed. */
  ask: string;
}

/** What the app can draw, sent with every request so the server keeps no list of its own. */
export const sayOptions = () => ({
  effects: TEXT_EFFECTS.map(({ id, label }) => ({ id, label })),
  animIn: TEXT_INS.map(({ id, label }) => ({ id, label })),
  animOut: TEXT_OUTS.map(({ id, label }) => ({ id, label })),
  loops: TEXT_LOOPS.map(({ id, label }) => ({ id, label })),
  fontKinds: FONT_KINDS.map(({ id, label }) => ({ id, label })),
  // Its resting value and what 1 is: the hints speak of the sliders' per cent.
  layers: BUILD_PROPS.map(({ id, hint, rest, unit, min, max }) => ({
    id,
    hint: `${hint.replace(/; 100 % is one letter height/, '')}. Rest ${rest}, usually ${min} to ${max}, in ${unit === '°' ? 'degrees' : ['x', 'y', 'z', 'blur'].includes(id) ? 'letter heights' : 'shares (1 = 100 %)'}`,
  })),
  eases: EASE_KINDS.map(({ id, label }) => ({ id, label })),
});

/** The settings of a text the model is told: only what it may change, and nothing at its usual value. */
export const sayNow = (item: TextItem): Record<string, unknown> => {
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    text: item.text,
    start: round(item.start),
    end: round(item.end),
    x: round(item.x),
    y: round(item.y),
    size: round(item.size),
    color: item.color,
    accent: item.accent,
    effect: item.effect,
    animIn: item.animIn,
    animSeconds: item.animSeconds,
    loop: item.loop,
    loopSpeed: item.loopSpeed,
    animOut: item.animOut,
    outSeconds: item.outSeconds,
    ...(item.rotation ? { rotation: item.rotation } : {}),
    ...(item.behind ? { behind: true } : {}),
    ...(item.build ? { build: item.build } : {}),
    ...(item.words ? { words: item.words } : {}),
    ...(item.keys ? { keys: item.keys } : {}),
  };
};

export const askSayIt = (
  body: { say: string; now: TextItem | null; others: TextItem[]; before: string[]; another?: boolean; aspect: number; playhead: number; length: number },
  signal: AbortSignal
) => apiJson<SayAnswer>('/say-it', { body: { ...body, now: body.now ? sayNow(body.now) : null, others: body.others.slice(0, 40).map(({ text, start, end, x, y, size }) => ({ text, start, end, x, y, size })), options: sayOptions() }, signal, retry: false });

/* ---------- the words ---------- */

const flat = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim();
/**
 * The words the model may show: they must stand in what the user said (or be
 * the text's own words). Another case of the same letters goes back to the
 * user's own. Null: the model wrote something itself, and it is not used.
 */
export const saidWords = (text: unknown, say: string, own = ''): string | null => {
  if (typeof text !== 'string' || !flat(text)) return null;
  const want = flat(text);
  const from = flat(say);
  if (from.includes(want)) return text.normalize('NFC').trim();
  // Its own words in capitals, or on other lines, as asked.
  if (own && flat(own).toLowerCase() === want.toLowerCase()) return text.normalize('NFC').trim();
  const at = from.toLowerCase().indexOf(want.toLowerCase());
  return at < 0 ? null : from.slice(at, at + want.length);
};

/* ---------- the draft ---------- */

/** What a new one starts from: calm, with no look or movement the user did not ask for. */
export const sayBase = (playhead: number, length: number, texts: TextItem[]): TextItem => {
  const fresh = newTextItem(playhead, length);
  const end = Math.min(Math.max(length, fresh.start + 0.5), fresh.start + 4);
  return { ...fresh, text: '', end, y: freeTextRow(texts, fresh.start, end), size: 10, effect: 'plain', accent: '#000000', animIn: 'fade', animOut: 'fade' };
};

export class SayError extends Error {
  override name = 'SayError';
}

export interface SayResult {
  item: TextItem;
  /** What the panel says under the box when something could not be done as asked. */
  warn: string;
}

/** The model's settings laid over `base`. Throws SayError when there is nothing to show for it. */
export const applySay = (base: TextItem, answer: SayAnswer, say: string, room: { length: number; aspect: number }): SayResult => {
  if (answer.ask && !Object.keys(answer.change).length) throw new SayError(answer.ask);
  const { text, fontKind, ...change } = answer.change;
  const words = saidWords(text, say, base.text);
  if (!base.text.trim() && !words) throw new SayError(answer.ask || 'Which words should show? Put them in quotes in the sentence.');
  const shown = words ?? base.text;
  const font = typeof fontKind === 'string' && FONT_KINDS.some((k) => k.id === fontKind) ? { font: faceFor(fontKind as FontKind, shown).font } : {};
  // Kept on the timeline, and never shorter than can be seen.
  const start = typeof change.start === 'number' && Number.isFinite(change.start) ? Math.min(Math.max(0, change.start), Math.max(0, room.length - 0.5)) : undefined;
  const from = start ?? base.start;
  const long = base.end - base.start;
  const end = typeof change.end === 'number' && Number.isFinite(change.end) ? change.end : start !== undefined ? start + long : undefined;
  delete change.start;
  delete change.end;
  const times = { ...(start !== undefined ? { start } : {}), ...(end !== undefined ? { end: Math.max(from + 0.5, Math.min(end, Math.max(room.length, from + 0.5))) } : {}) };
  // A MotionCaption animation would play in place of the ready way in or out asked for.
  const moved = ['animIn', 'animOut'].some((k) => typeof change[k] === 'string');
  // Null takes off only what can be taken off; any other setting stays as it was.
  const known = Object.fromEntries(Object.entries(change).filter(([k, v]) => v !== null || k === 'keys' || k === 'words' || k === 'build'));
  if (known.build === null) known.build = { in: null, loop: null, out: null };
  const { item, ignored } = changeText(base, { ...(moved && base.preset ? { preset: '' } : {}), ...known, ...font, ...times, ...(words ? { text: words } : {}) });
  // Not a ready way it named beside an own animation of the same part: that one is rightly 'none'.
  const own = (k: string) => (k === 'animIn' && item.build?.in) || (k === 'loop' && item.build?.loop) || (k === 'animOut' && item.build?.out);
  const kept = ignored.filter((k) => !own(k)).reduce<TextItem>((t, k) => ({ ...t, [k]: (base as unknown as Record<string, unknown>)[k] }), item);
  // Its words were changed: looks by word number no longer fit the ones there were.
  const next = words && base.words && !change.words && flat(words) !== flat(base.text) ? { ...kept, words: undefined } : kept;
  const placed = ['x', 'y', 'size', 'effect', 'words'].some((k) => change[k] !== undefined) || Boolean(words) || Boolean(font.font);
  const fitted = placed ? fitToPicture(next, room.aspect) : next;
  if (sayChanged(base, fitted).length === 0) throw new SayError(answer.ask || 'Nothing changed. Say it another way, for example “slower” or “red”.');
  return { item: fitted, warn: text !== undefined && !words && base.text ? 'Your words were kept as they were.' : '' };
};

/* ---------- what changed ---------- */

/** The rows of the panel, and the settings each stands for. */
export const SAY_ROWS = {
  words: ['text'],
  in: ['animIn', 'preset', 'build.in'],
  by: ['build.in'],
  takes: ['animSeconds', 'build.in'],
  loop: ['loop', 'loopSpeed', 'build.loop'],
  out: ['animOut', 'outSeconds', 'build.out'],
  look: ['effect', 'accent'],
  color: ['color'],
  size: ['size'],
} as const;
export type SayRow = keyof typeof SAY_ROWS;

const at = (item: TextItem, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], item);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The settings two texts differ in (its id aside). */
export const sayChanged = (was: TextItem, now: TextItem): (keyof TextItem)[] =>
  [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((k) => k !== 'id' && !same((was as unknown as Record<string, unknown>)[k], (now as unknown as Record<string, unknown>)[k])) as (keyof TextItem)[];
export const sayRowsChanged = (was: TextItem | null, now: TextItem): Set<SayRow> =>
  new Set(was ? (Object.keys(SAY_ROWS) as SayRow[]).filter((r) => SAY_ROWS[r].some((p) => !same(at(was, p), at(now, p)))) : []);

/** The draft put on the text as it is now: only what the draft changed, so a change made by hand meanwhile stays. */
export const keepDraft = (texts: TextItem[], draft: TextItem, base: TextItem | null): TextItem[] => {
  const now = base ? texts.find((t) => t.id === base.id) : undefined;
  if (!base || !now) return [...texts, draft].sort((a, b) => a.start - b.start);
  const patch = Object.fromEntries(sayChanged(base, draft).map((k) => [k, draft[k]]));
  return texts.map((t) => (t.id === base.id ? { ...t, ...patch } : t)).sort((a, b) => a.start - b.start);
};

/* ---------- its movement, by hand ---------- */

/** How long coming in takes, in seconds: the whole of an own animation, else the ready one's. */
export const comesInSeconds = (item: TextItem): number => {
  const built = item.build?.in ? textBuilt(item) : null;
  return built?.build.in ? buildMs(built.build.in, built.counts) / 1000 : item.animSeconds;
};
/** Coming in made to take `seconds`. */
export const withInSeconds = (item: TextItem, seconds: number): TextItem => {
  const own = item.build?.in;
  if (!own) return { ...item, animSeconds: Math.min(1.5, Math.max(0.1, seconds)) };
  const now = comesInSeconds(item);
  return now > 0 ? { ...item, build: { ...item.build, in: paced(own, now / Math.max(0.1, seconds)) } } : item;
};
export const withInBy = (item: TextItem, by: BuildBy): TextItem => (item.build?.in ? { ...item, build: { ...item.build, in: { ...item.build.in, by } } } : item);

/** An animation `f` times as fast. */
const paced = (a: BuildAnim, f: number): BuildAnim => ({ ...a, speed: Math.min(10, Math.max(0.1, Math.round((a.speed ?? 1) * f * 1000) / 1000)) });
/** Every movement of a text `f` times as fast; a move across the picture still ends within its time. */
const atPace = (item: TextItem, f: number): TextItem => {
  const long = item.end - item.start;
  const secs = (s: number) => Math.min(1.5, Math.max(0.1, Math.round((s / f) * 100) / 100));
  const next: TextItem = { ...item, animSeconds: secs(item.animSeconds), outSeconds: secs(item.outSeconds), loopSpeed: Math.min(3, Math.max(0.25, Math.round(item.loopSpeed * f * 100) / 100)) };
  if (item.build) next.build = Object.fromEntries(Object.entries(item.build).map(([p, a]) => [p, paced(a, f)])) as Partial<Record<BuildPart, BuildAnim>>;
  if (item.preset) next.tune = { ...item.tune, speed: Math.min(4, Math.max(0.25, (item.tune?.speed ?? 1) * f)) };
  if (item.keys) {
    const last = Math.max(0.01, ...Object.values(item.keys).flatMap((l) => (l ?? []).map((k) => k.t)));
    // A move that already fills its time stays as long: past the end it would never arrive.
    const g = Math.max(f, last / Math.max(last, long));
    next.keys = Object.fromEntries(Object.entries(item.keys).map(([p, l]) => [p, (l ?? []).map((k) => ({ ...k, t: k.t / g }))])) as TextKeys;
  }
  if (item.words) next.words = Object.fromEntries(Object.entries(item.words).map(([n, w]) => [n, { ...w, ...(w.at ? { at: Math.min(long * 0.8, w.at / f) } : {}), ...(w.inSeconds ? { inSeconds: w.inSeconds / f } : {}) }]));
  return next;
};

/** The changes the buttons under the rows make at once, without the AI. */
export type QuickSay = 'slower' | 'faster' | 'bigger' | 'smaller';
export const quickSay = (item: TextItem, what: QuickSay, aspect: number): TextItem =>
  what === 'slower' ? atPace(item, 1 / 1.5) : what === 'faster' ? atPace(item, 1.5) : fitToPicture({ ...item, size: Math.min(30, Math.max(2, Math.round(item.size * (what === 'bigger' ? 1.25 : 0.8) * 10) / 10)) }, aspect);

/* ---------- inside the picture ---------- */

/** The most of the picture's width a text may take, and the room kept at the edges. */
const WIDEST = 0.94;
const EDGE = 0.03;
/** Measures a text as it sits, on a picture of `aspect`; null where there is nothing to draw on (tests). */
const settledBox = (item: TextItem, aspect: number) => {
  if (typeof document === 'undefined') return null;
  const height = 720;
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(height * aspect), height });
  const ctx = canvas.getContext('2d');
  const box = ctx && drawTextItem(ctx, item, canvas.width, canvas.height, { inShare: 1, outShare: 0, loopPhase: 0 });
  return box ? { x: box.x / canvas.width, y: box.y / canvas.height, w: box.w / canvas.width, h: box.h / canvas.height } : null;
};
/**
 * A text that would run off the picture made to sit inside it: a little too
 * wide, it gets smaller; much too wide, its lines wrap; then it is moved in.
 */
export const fitToPicture = (item: TextItem, aspect: number, measure: typeof settledBox = settledBox): TextItem => {
  let next = item;
  let box = measure(next, aspect);
  if (!box) return next;
  if (box.w > WIDEST && !next.frame && box.w > WIDEST * 1.35 && /\S\s+\S/.test(next.text)) {
    next = { ...next, frame: { w: 0.9 } };
    box = measure(next, aspect) ?? box;
  }
  const over = Math.max(box.w / WIDEST, box.h / 0.9);
  if (over > 1.001) {
    next = { ...next, size: Math.max(2, Math.floor((next.size / over) * 10) / 10) };
    box = measure(next, aspect) ?? box;
  }
  const inside = (from: number, long: number) => (from < EDGE ? EDGE - from : from + long > 1 - EDGE ? 1 - EDGE - from - long : 0);
  const [dx, dy] = [box.w >= 1 - 2 * EDGE ? 0 : inside(box.x, box.w), inside(box.y, box.h)];
  // One that moves across the picture starts where it was told to, off the edge too.
  return { ...next, ...(dx && !next.keys?.x ? { x: next.x + dx } : {}), ...(dy && !next.keys?.y ? { y: next.y + dy } : {}) };
};
