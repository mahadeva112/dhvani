/*
 * Looks (colour grades over stretches of the video) and the Screen page's
 * replacements of words burned into the video, for AI apps (MCP tools
 * dhvani_app_looks and dhvani_app_screen_text). The same helpers as Video
 * edit's Filters page and Screen page, so the project comes out the same.
 */

import { LOOKS, NEUTRAL_GRADE, newLook, normalizeLooks, type LookGrade, type LookId, type VideoLook } from './videoLooks.ts';
import { pullColour, type ColourWarp } from './colourWarp.ts';
import { cleanGraph, lookOfNode, OUT, withGraph, withNodeLook } from './colourGraph.ts';
import { boxOf, coverFor, findState, normalizeScreenText, replacementText, textInFor, type ScreenFind, type ScreenTextState } from './screenText.ts';
import { graphemes, type TextItem } from './textOverlay.ts';
import { bestMatch, copiedText, exactMatch, matchMotion, type MotionMatch } from './motionCopy.ts';

/** The looks on offer: ids and names. */
export const lookOptions = () => LOOKS.map((l) => ({ id: l.id, label: l.label }));

export type LookChange =
  | { action: 'add'; look: string; start: number; end?: number; strength?: number; grade?: Record<string, unknown>; only?: unknown; fx?: unknown; noise?: unknown; graph?: unknown }
  /** `node`: which node of a graph `look` and `grade` are for; its first when not said. */
  | { action: 'edit'; id: string; look?: string; start?: number; end?: number; strength?: number; grade?: Record<string, unknown>; only?: unknown; fx?: unknown; noise?: unknown; graph?: unknown; node?: string }
  | { action: 'remove'; id: string };

/** A grade as it was said. Besides its own settings it takes `pull`: [{from, to}], a colour brought to another by the Color Warper. */
const gradeSaid = (was: Partial<LookGrade> | undefined, said: Record<string, unknown>): VideoLook['grade'] => {
  const { pull, ...rest } = said;
  const next = { ...(was ?? {}), ...rest } as LookGrade;
  if (pull === undefined) return next;
  const colour = (v: unknown): [number, number, number] => {
    if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error('pull is [{from: "#3a7bd5", to: "#2aa5a0"}]: each a colour as # and six digits.');
    return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as [number, number, number];
  };
  let warp: ColourWarp | undefined = next.warp;
  for (const p of (Array.isArray(pull) ? pull : [pull]) as { from?: unknown; to?: unknown }[]) warp = pullColour(warp, colour(p?.from), colour(p?.to));
  return { ...next, warp };
};

/** The looks after `change`, made safe by normalizeLooks (so an AI can never save one the MP4 could not draw). */
export const changeLooks = (looks: VideoLook[], change: LookChange, total: number): { looks: VideoLook[]; id: string } => {
  const ids = new Set(LOOKS.map((l) => l.id));
  const lookId = (v: string | undefined) => {
    if (v === undefined) return undefined;
    const hit = LOOKS.find((l) => l.id === v || l.label.toLowerCase() === v.toLowerCase());
    if (!hit) throw new Error(`No look ${v}. Looks: ${[...ids].join(', ')}.`);
    return hit.id as LookId;
  };
  /** Only the person or what is behind them, and the picture effects (sharpen, blur…); null takes either off. */
  const more = (was: VideoLook, { only, fx, noise, graph }: { only?: unknown; fx?: unknown; noise?: unknown; graph?: unknown }): VideoLook => {
    if (only !== undefined && only !== null && only !== 'person' && only !== 'background') throw new Error('only is person, background or null.');
    if (fx !== undefined && fx !== null && typeof fx !== 'object') throw new Error('fx is an object such as {blur: 0.5}, or null.');
    const next = { ...was };
    if (only === null) delete next.only;
    else if (only) next.only = only as VideoLook['only'];
    if (fx === null) delete next.fx;
    else if (fx) next.fx = { ...(was.fx ?? {}), ...(fx as object) } as VideoLook['fx'];
    if (noise !== undefined && noise !== null && typeof noise !== 'object') throw new Error('noise is {time, space, colour} each 0-1, or null.');
    if (noise === null) delete next.noise;
    else if (noise) next.noise = { ...(was.noise ?? {}), ...(noise as object) } as VideoLook['noise'];
    if (graph === null) delete next.graph;
    else if (graph !== undefined) {
      const safe = cleanGraph(graph);
      if (!safe || !safe.links.some((l) => l.to === OUT)) throw new Error('graph is {nodes: [{id, look, grade…}], links: [{from, to}]}, from "in" through the nodes to "out".');
      return withGraph(next, safe);
    }
    return next;
  };
  let id: string;
  let next: VideoLook[];
  if (change.action === 'add') {
    const made = newLook(lookId(change.look)!, change.start, total);
    id = made.id;
    next = [
      ...looks,
      more({
        ...made,
        ...(change.end !== undefined ? { end: change.end } : {}),
        ...(change.strength !== undefined ? { strength: change.strength } : {}),
        ...(change.grade ? { grade: gradeSaid(made.grade, change.grade) } : {}),
      }, change),
    ];
  } else {
    const was = looks.find((l) => l.id === change.id);
    if (!was) throw new Error(`No look ${change.id}; read them first.`);
    id = was.id;
    if (change.action === 'remove') next = looks.filter((l) => l.id !== was.id);
    else {
      const look = lookId(change.look) ?? was.look;
      const len = was.end - was.start;
      const start = change.start ?? was.start;
      const nodes = was.graph?.nodes.filter((n) => n.kind === 'node') ?? [];
      if (change.node !== undefined && !nodes.some((n) => n.id === change.node)) throw new Error(nodes.length ? `No node ${change.node}. Nodes: ${nodes.map((n) => n.id).join(', ')}.` : 'This look has no nodes: leave node out, or give a graph.');
      const node = nodes.find((n) => n.id === change.node) ?? nodes[0];
      next = looks.map((l) =>
        l.id !== was.id
          ? l
          : node && change.graph === undefined
          ? // A graph's colours are its nodes'.
            more({
              ...(change.grade || change.look ? withNodeLook(l, node.id, { ...lookOfNode(l, node), look: lookId(change.look) ?? node.look, ...((change.grade || node.grade) && { grade: gradeSaid({ ...NEUTRAL_GRADE, ...(node.grade ?? {}) }, change.grade ?? {}) }) }) : l),
              start,
              end: change.end ?? (change.start !== undefined ? start + len : was.end),
              ...(change.strength !== undefined ? { strength: change.strength } : {}),
            }, change)
          : more({
              ...l,
              look,
              start,
              end: change.end ?? (change.start !== undefined ? start + len : was.end),
              ...(change.strength !== undefined ? { strength: change.strength } : {}),
              ...(change.grade ? { grade: gradeSaid(l.grade, change.grade) } : {}),
            }, change)
      );
    }
  }
  const clean = normalizeLooks(next);
  if (change.action !== 'remove' && !clean.some((l) => l.id === id)) throw new Error('That look would be under 0.2 s long or start before 0: give a start and end.');
  return { looks: clean, id };
};

/** The Screen page's finds as an AI app reads them: what each says, when, and whether it is replaced. */
export const screenState = (raw: unknown) => {
  const state = normalizeScreenText(raw);
  if (!state) return { scanned: false, finds: [], note: 'Nothing has been looked for yet: the Screen page in Video edit finds the words in the video (it reads the picture there).' };
  return {
    scanned: true,
    scannedTo: state.scannedTo,
    done: state.done,
    finds: state.finds.map((f) => ({ id: f.id, text: f.text, start: f.start, end: f.end, replace: f.replace, state: findState(f), ...(f.textId ? { textId: f.textId } : {}) })),
  };
};

/** A find's replacement words set, or the find skipped (left as it is) or taken back into the list. */
export const changeFind = (raw: unknown, findId: string, change: { replace?: string; skip?: boolean }): ScreenTextState => {
  const state = normalizeScreenText(raw);
  if (!state) throw new Error('Nothing has been found on the screen yet.');
  if (!state.finds.some((f) => f.id === findId)) throw new Error(`No find ${findId}.`);
  return {
    ...state,
    finds: state.finds.map((f) =>
      f.id !== findId
        ? f
        : { ...f, ...(change.replace !== undefined ? { replace: change.replace, line: undefined } : {}), ...(change.skip !== undefined ? { skipped: change.skip } : {}) }
    ),
  };
};

/**
 * The finds with replacement words put in as texts over the video, as the
 * Screen page's Apply does. A find to be hidden by a clean plate (the picture
 * from before it showed) needs the video in the Screen page, so here it is
 * hidden by a band of the colour behind it; Apply there swaps in the plate.
 */
export const applyFinds = (
  raw: unknown,
  texts: TextItem[],
  findIds: string[] | undefined,
  aspect: number,
  newId: () => string
): { screenText: ScreenTextState; videoTexts: TextItem[]; applied: number; banded: number } => {
  const state = normalizeScreenText(raw);
  if (!state) throw new Error('Nothing has been found on the screen yet.');
  const wanted = findIds?.length ? new Set(findIds) : null;
  const ready = state.finds.filter((f) => (!wanted || wanted.has(f.id)) && !f.skipped && f.replace.trim());
  if (!ready.length) throw new Error('No find has replacement words yet: set them first.');
  const made: TextItem[] = [];
  const ids: Record<string, string> = {};
  let banded = 0;
  for (const f of ready) {
    const was = f.textId ? (texts.find((t) => t.id === f.textId) ?? null) : null;
    if (coverFor(f, state) === 'plate') banded++;
    let item = replacementText(f, { id: was?.id ?? newId(), aspect, cover: 'band', was });
    if (was) item = { ...was, text: item.text, cover: was.cover?.kind === 'plate' ? was.cover : item.cover, screen: item.screen };
    made.push(item);
    ids[f.id] = item.id;
  }
  const byId = new Map(made.map((t) => [t.id, t]));
  const kept = texts.map((t) => byId.get(t.id) ?? t);
  const added = made.filter((t) => !texts.some((x) => x.id === t.id));
  return {
    screenText: { ...state, finds: state.finds.map((f) => (ids[f.id] ? { ...f, textId: ids[f.id], skipped: false } : f)) },
    videoTexts: [...kept, ...added].sort((a, b) => a.start - b.start),
    applied: made.length,
    banded,
  };
};

/*
 * Copy animation for AI apps (MCP tool dhvani_app_copy_animation), the same
 * helpers Video edit's Copy animation card uses (components/CopyAnimationCard.tsx):
 * a text found on this video or on a reference video from the Media bin is
 * watched as it comes in, matched to the animations Video edit can draw (or
 * copied frame by frame as keyframes), and put on a lane of its own in the
 * user's words. The words are never translated here: they are given.
 */

const DEFAULT_LOOK = { textColor: '#ffffff', bandColor: '#000000', in: { kind: 'cut' as const, seconds: 0.1 }, out: { kind: 'fade' as const, seconds: 0.3 } };
const lookOfFind = (f: ScreenFind) => f.look ?? { box: boxOf(f), ...DEFAULT_LOOK };

/** The animations most like how `f` comes in, best first, and its own motion as keyframes when it was watched; as the card lists them. */
export const matchesOfFind = (f: ScreenFind): MotionMatch[] => {
  if (f.trace) {
    const exact = exactMatch(f.trace);
    return [...matchMotion(f.trace, 4), ...(exact ? [exact] : [])].sort((a, b) => b.score - a.score);
  }
  const kind = f.look?.in;
  if (!kind || kind.kind === 'cut') return [];
  const id = textInFor(kind);
  return [{ key: `in:${id}`, kind: 'in', id, name: `As found (${kind.kind})`, family: 'Measured', score: 0, seconds: kind.seconds }];
};

/** The Screen page's state for this video ('') or for a reference (its Media bin key), and the references looked at so far. */
const sourceState = (raw: unknown, ref: string) => {
  const all = normalizeScreenText(raw);
  const references = Object.keys(all?.refs ?? {}).map((key) => ({ ref: key, name: key.split('|')[0] }));
  const state = ref ? (all?.refs?.[ref] ?? null) : all;
  return { state, references };
};

/** A reference given by its key or its file name, as the tool takes it. */
export const refKeyOf = (raw: unknown, ref: unknown): string => {
  if (typeof ref !== 'string' || !ref.trim()) return '';
  const keys = Object.keys(normalizeScreenText(raw)?.refs ?? {});
  return keys.find((k) => k === ref) ?? keys.find((k) => k.split('|')[0].toLowerCase() === ref.trim().toLowerCase()) ?? ref;
};

/** What Copy animation can copy from this video or a reference: each text, when, whether it was watched, and its matches. */
export const copyState = (raw: unknown, ref = '') => {
  const { state, references } = sourceState(raw, ref);
  const finds = (state?.finds ?? []).filter((f) => !f.skipped && f.text.trim());
  if (!finds.length)
    return {
      ref,
      references,
      finds: [],
      note: ref
        ? 'Nothing found on that reference yet: action "look" with its name finds and watches its texts.'
        : 'Nothing found on this video yet: action "look" finds and watches its texts.',
    };
  return {
    ref,
    references,
    finds: finds.map((f) => ({
      id: f.id,
      text: f.text,
      start: f.start,
      end: f.end,
      box: boxOf(f),
      watched: Boolean(f.trace),
      matches: matchesOfFind(f).map((m) => ({ key: m.key, name: m.name, family: m.family, score: m.score, ...(m.seconds ? { seconds: m.seconds } : {}) })),
    })),
  };
};

export interface CopyAsk {
  /** A find's id (from copyState), the words to show in its place, and optionally which match to use (best when left out). */
  findId: string;
  text: string;
  match?: string;
}

/**
 * The project's texts with each asked find copied in `lang`'s words, as the
 * card's Copy (and Copy all) puts them: on the lane of that language, one
 * text per find and language (copying again updates it). `at`: "same" keeps
 * each where the reference has it; a number starts the first one there and
 * keeps the others' spacing. `hide` (this video only) covers its old words.
 */
export const copyAnimations = (
  raw: unknown,
  texts: TextItem[],
  opts: { ref?: string; lang: string; asks: CopyAsk[]; at?: 'same' | number; hide?: boolean; length: number; newId: () => string }
): { texts: TextItem[]; made: { findId: string; textId: string; match: string; start: number; end: number }[]; skipped: { findId: string; why: string }[] } => {
  const ref = opts.ref ?? '';
  const { state } = sourceState(raw, ref);
  if (!state?.finds.length) throw new Error(ref ? 'Nothing found on that reference yet: look at it first.' : 'Nothing found on this video yet: look at it first.');
  const refName = ref ? ref.split('|')[0] : '';
  const asked = opts.asks.map((a) => ({ ask: a, find: state.finds.find((f) => f.id === a.findId) ?? null }));
  const first = Math.min(...asked.filter((a) => a.find).map((a) => a.find!.start));
  const made: TextItem[] = [];
  const done: { findId: string; textId: string; match: string; start: number; end: number }[] = [];
  const skipped: { findId: string; why: string }[] = [];
  for (const { ask, find: f } of asked) {
    if (!f) {
      skipped.push({ findId: ask.findId, why: 'no such find' });
      continue;
    }
    const words = ask.text.trim();
    if (!words) {
      skipped.push({ findId: f.id, why: 'no words given' });
      continue;
    }
    const matches = matchesOfFind(f);
    // Asked for by key, else the one that plays most like it: its own motion as keyframes, unless an animation does better.
    const match = ask.match ? (matches.find((m) => m.key === ask.match) ?? null) : bestMatch(matches);
    if (!match) {
      skipped.push({ findId: f.id, why: ask.match ? `no match ${ask.match}` : 'not watched yet, and no motion was measured: look at it again' });
      continue;
    }
    const span = Math.max(0.5, f.end - f.start);
    const at = opts.at === undefined || opts.at === 'same' ? f.start : Math.max(0, opts.at + (f.start - first));
    const end = Math.min(opts.length || at + span, at + span);
    if (!(end > at)) {
      skipped.push({ findId: f.id, why: 'it would start after the video ends' });
      continue;
    }
    const was = texts.find((t) => t.copy?.find === f.id && t.copy.lane === opts.lang && (t.copy.ref ?? '') === refName);
    const item = copiedText({
      id: was?.id ?? opts.newId(),
      text: words,
      lane: opts.lang,
      match,
      look: lookOfFind(f),
      from: f.text,
      refLetters: Math.max(1, graphemes(f.text.replace(/\s+/g, '')).length),
      refLines: Math.max(1, f.text.split('\n').length),
      start: at,
      end,
      find: f.id,
      ...(refName ? { ref: refName } : {}),
      auto: false,
      hide: !ref && Boolean(opts.hide),
      ...(f.trace ? { trace: f.trace } : {}),
    });
    made.push(item);
    done.push({ findId: f.id, textId: item.id, match: match.name, start: item.start, end: item.end });
  }
  const byId = new Map(made.map((t) => [t.id, t]));
  const next = [...texts.map((t) => byId.get(t.id) ?? t), ...made.filter((t) => !texts.some((x) => x.id === t.id))].sort((a, b) => a.start - b.start);
  return { texts: next, made: done, skipped };
};
