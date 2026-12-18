/*
 * Looks (colour grades over stretches of the video) and the Screen page's
 * replacements of words burned into the video, for AI apps (MCP tools
 * dhvani_app_looks and dhvani_app_screen_text). The same helpers as Video
 * edit's Filters page and Screen page, so the project comes out the same.
 */

import { LOOKS, newLook, normalizeLooks, type LookId, type VideoLook } from './videoLooks.ts';
import { coverFor, findState, normalizeScreenText, replacementText, type ScreenTextState } from './screenText.ts';
import type { TextItem } from './textOverlay.ts';

/** The looks on offer: ids and names. */
export const lookOptions = () => LOOKS.map((l) => ({ id: l.id, label: l.label }));

export type LookChange =
  | { action: 'add'; look: string; start: number; end?: number; strength?: number; grade?: Record<string, unknown> }
  | { action: 'edit'; id: string; look?: string; start?: number; end?: number; strength?: number; grade?: Record<string, unknown> }
  | { action: 'remove'; id: string };

/** The looks after `change`, made safe by normalizeLooks (so an AI can never save one the MP4 could not draw). */
export const changeLooks = (looks: VideoLook[], change: LookChange, total: number): { looks: VideoLook[]; id: string } => {
  const ids = new Set(LOOKS.map((l) => l.id));
  const lookId = (v: string | undefined) => {
    if (v === undefined) return undefined;
    const hit = LOOKS.find((l) => l.id === v || l.label.toLowerCase() === v.toLowerCase());
    if (!hit) throw new Error(`No look ${v}. Looks: ${[...ids].join(', ')}.`);
    return hit.id as LookId;
  };
  let id: string;
  let next: VideoLook[];
  if (change.action === 'add') {
    const made = newLook(lookId(change.look)!, change.start, total);
    id = made.id;
    next = [
      ...looks,
      {
        ...made,
        ...(change.end !== undefined ? { end: change.end } : {}),
        ...(change.strength !== undefined ? { strength: change.strength } : {}),
        ...(change.grade ? { grade: { ...made.grade, ...change.grade } as VideoLook['grade'] } : {}),
      },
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
      next = looks.map((l) =>
        l.id !== was.id
          ? l
          : {
              ...l,
              look,
              start,
              end: change.end ?? (change.start !== undefined ? start + len : was.end),
              ...(change.strength !== undefined ? { strength: change.strength } : {}),
              ...(change.grade ? { grade: { ...(l.grade ?? {}), ...change.grade } as VideoLook['grade'] } : {}),
            }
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
