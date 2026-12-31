import type { Graphic } from '../services/graphicCopy';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Check, Clapperboard, Eye, FolderOpen, EyeOff, Languages, Loader2, Palette, Play, Replace, ReplaceAll, ScanText, Square, SquareDashed, SquareDashedMousePointer, Trash2, Undo2, X, Orbit, Type, Eraser } from 'lucide-react';
import { InspectorCard, InspectorRow, Segmented } from './InspectorCard';
import { Select } from './Select';
import { ColorPicker } from './ColorPicker';
import {
  boxOf,
  clockText,
  coverFor,
  fillFromScript,
  gatherFinds,
  groupFinds,
  normalizeScreenText,
  placeOf,
  unsureFind,
  replacementText,
  sameAs,
  textKey,
  type CoverKind,
  type ShareBox,
  type FoundMotion,
  type FindGroup,
  type ScreenFind,
  type ScreenTextState,
  type ScriptPair,
} from '../services/screenText';
import { openMeasurer, readScreenSpot, scanScreenText, translateScreenTexts, type Measurer } from '../services/screenTextScan';
import { loadCovers, type TextItem } from '../services/textOverlay';
import { CLIP_RATES, clipName, makeScreenClip, type MadeClip } from '../services/screenTextClips';
import { revealExportedVideo } from '../services/videoExport';
import { openHiddenVideo, readFps } from '../services/personCutout';
import type { ReviewClock } from './ReviewVideoPanel';
import { PhoneticTextarea } from './review/PhoneticTextarea';

/*
 * Video edit's Screen page (Mock A): words burned into the video found while
 * the user works, listed on the left with what replaces each, and the one
 * picked set in the Inspector. Apply puts a text of Video edit's in its place
 * over a band or a clean plate that hides the old words. Replacements come
 * from the user's script; nothing is translated unless they press Translate.
 */

const EMPTY: ScreenTextState = { step: 1, scannedTo: 0, done: false, finds: [], cover: 'auto' };
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isStop = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';
const BOXES_KEY = 'dhvani.screenText.boxes';

export type ScreenText = ReturnType<typeof useScreenText>;

/** Everything the Screen page does, shared by its list and its Inspector. */
export const useScreenText = ({
  videoUrl,
  duration,
  aspect,
  videoSize = null,
  projectName = 'DHVANI',
  pairs,
  language,
  saved,
  onSave,
  texts,
  onTextsChange,
  onSeek,
}: {
  videoUrl: string;
  duration: number;
  aspect: number;
  /** The video's own size: B-roll clips are made this size. */
  videoSize?: { width: number; height: number } | null;
  projectName?: string;
  pairs: ScriptPair[];
  language: string;
  saved: unknown;
  onSave: (state: ScreenTextState | null) => void;
  texts: TextItem[];
  onTextsChange: (texts: TextItem[]) => void;
  onSeek: (t: number) => void;
}) => {
  const state = useMemo(() => normalizeScreenText(saved) ?? EMPTY, [saved]);
  // The latest, for work that runs across renders (the looking, the measuring).
  const stateRef = useRef(state);
  stateRef.current = state;
  const textsRef = useRef(texts);
  textsRef.current = texts;
  const save = (next: (was: ScreenTextState) => ScreenTextState) => {
    const s = next(stateRef.current);
    stateRef.current = s;
    onSave(s.finds.length || s.scannedTo || s.refs || s.graphics?.length ? s : null);
  };
  const patchFind = (id: string, patch: Partial<ScreenFind>) => save((s) => ({ ...s, finds: s.finds.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));

  const [pickedId, setPickedId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [measuring, setMeasuring] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [before, setBefore] = useState(false);
  /** The finds drawn as boxes on the picture while the page is open (kept on this computer). */
  const [boxes, setBoxesState] = useState(() => localStorage.getItem(BOXES_KEY) !== 'off');
  const setBoxes = (on: boolean) => {
    setBoxesState(on);
    localStorage.setItem(BOXES_KEY, on ? 'on' : 'off');
  };
  /** Drawing a box on the picture to read the words in it. */
  const [drawing, setDrawing] = useState(false);
  /** The spot being read, drawn on the picture until it is read. */
  const [reading, setReading] = useState<ShareBox | null>(null);
  /** The last find dropped, for its Undo. */
  const [droppedSome, setDropped] = useState<{ finds: ScreenFind[]; texts: TextItem[] } | null>(null);
  /** Finds picked together (Ctrl or Shift click, Ctrl+A): what Delete drops. The one picked alone is in it too. */
  const [chosen, setChosen] = useState<string[]>([]);
  const spotter = useRef<Promise<Measurer> | null>(null);
  const spotStop = useRef<AbortController | null>(null);
  const scanStop = useRef<AbortController | null>(null);
  const measureStop = useRef<AbortController | null>(null);
  const measurer = useRef<Promise<Measurer> | null>(null);
  const queue = useRef<string[]>([]);
  const measuringNow = useRef(false);

  const getMeasurer = () => (measurer.current ??= openMeasurer(videoUrl));
  // Another video (a reference brought in from the Media bin, or back to this one): what was open on the last one is put away.
  useEffect(
    () => () => {
      scanStop.current?.abort();
      measureStop.current?.abort();
      spotStop.current?.abort();
      traceStop.current?.abort();
      measurer.current?.then((m) => m.close()).catch(() => undefined);
      spotter.current?.then((m) => m.close()).catch(() => undefined);
      copier.current?.then((m) => m.close()).catch(() => undefined);
      measurer.current = null;
      spotter.current = null;
      copier.current = null;
      queue.current = [];
      measuringNow.current = false;
      setPickedId(null);
      setChosen([]);
      setDrawing(false);
    },
    [videoUrl]
  );
  const traceStop = useRef<AbortController | null>(null);
  /** Its own video off screen for Copy animation, so the watching never seeks under the measuring. */
  const copier = useRef<Promise<Measurer> | null>(null);
  const getCopier = () => (copier.current ??= openMeasurer(videoUrl));
  /** A find being watched frame by frame for Copy animation. */
  const [tracing, setTracing] = useState<string | null>(null);
  /**
   * Watches how a find comes in, frame by frame (Copy animation), and keeps
   * it with the find; also its clean frame from just before it, to show a
   * copy on. Measured first if it is not yet.
   */
  const traceFind = async (f: ScreenFind): Promise<string | null> => {
    if (!videoUrl) return null;
    traceStop.current?.abort();
    const stop = (traceStop.current = new AbortController());
    setTracing(f.id);
    try {
      const m = await getCopier();
      let now = stateRef.current.finds.find((x) => x.id === f.id) ?? f;
      if (!now.measured) {
        const got = await m.measure(now, stateRef.current.step, stop.signal);
        patchFind(f.id, { start: got.start, end: got.end, look: got.look, measured: true });
        now = stateRef.current.finds.find((x) => x.id === f.id) ?? now;
      }
      const trace = await m.trace(now, stop.signal);
      const clean = await m.plate({ x: 0, y: 0, w: 1, h: 1 }, Math.max(0, now.start - 0.2), stop.signal, 640);
      if (trace) patchFind(f.id, { trace });
      return clean;
    } catch (err) {
      if (!isStop(err)) setNote({ ok: false, text: `Could not watch how it comes in: ${errorText(err)}` });
      return null;
    } finally {
      if (traceStop.current === stop) {
        traceStop.current = null;
        setTracing(null);
      }
    }
  };

  /** Measures the queued finds one after another: tight box, colours, edges, how they come and go. */
  const measureQueued = async () => {
    if (measuringNow.current) return;
    measuringNow.current = true;
    const stop = (measureStop.current = new AbortController());
    try {
      const m = await getMeasurer();
      while (queue.current.length && !stop.signal.aborted) {
        setMeasuring(queue.current.length);
        const id = queue.current.shift()!;
        const find = stateRef.current.finds.find((f) => f.id === id);
        if (!find || find.measured) continue;
        try {
          const got = await m.measure(find, stateRef.current.step, stop.signal);
          const thumb = await m.plate({ x: 0, y: 0, w: 1, h: 1 }, (got.start + got.end) / 2, stop.signal, 128);
          // A box set by hand while it was being measured stays where it was put; so does one drawn round several lines (measuring finds one line).
          const now = stateRef.current.finds.find((f) => f.id === id);
          const keep = now && (now.placed || (now.drawn && now.text.includes('\n')));
          const look = keep ? { ...got.look, box: boxOf(now) } : got.look;
          patchFind(id, { start: got.start, end: got.end, look, thumb, measured: true });
        } catch (err) {
          if (isStop(err)) break;
          patchFind(id, { measured: true });
        }
      }
    } catch (err) {
      if (!isStop(err)) setNote({ ok: false, text: `The finds could not be measured: ${errorText(err)}` });
    } finally {
      measuringNow.current = false;
      setMeasuring(0);
    }
  };
  // Finds left unmeasured last time are measured now.
  useEffect(() => {
    const left = state.finds.filter((f) => !f.measured).map((f) => f.id);
    if (left.length && !measuringNow.current) {
      queue.current.push(...left.filter((id) => !queue.current.includes(id)));
      void measureQueued();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Looks across the video from where it stopped (from the start once it has looked at all of it). */
  const find = async () => {
    if (running || !videoUrl || !duration) return;
    const stop = (scanStop.current = new AbortController());
    setRunning(true);
    setNote(null);
    const s0 = stateRef.current;
    const from = s0.done ? 0 : s0.scannedTo;
    const step = s0.step;
    const known = new Set(s0.finds.map((f) => `${Math.round(f.start)}|${textKey(f.text)}`));
    const add = (samples: Parameters<typeof gatherFinds>[0], at: number, all: boolean) => {
      const fresh = gatherFinds(samples, step, duration, () => newId('sf')).filter((f) => all || f.end <= at - step / 2 + 1e-6);
      const added: ScreenFind[] = [];
      for (const f of fresh) {
        // One already listed (found when the looking last went past it) is kept as it is.
        const near = [Math.round(f.start) - 1, Math.round(f.start), Math.round(f.start) + 1].map((s) => `${s}|${textKey(f.text)}`);
        if (near.some((k) => known.has(k))) continue;
        known.add(`${Math.round(f.start)}|${textKey(f.text)}`);
        added.push(f);
      }
      const filled = fillFromScript(added, pairs);
      save((s) => ({ ...s, scannedTo: Math.max(from, at), done: false, finds: [...s.finds, ...filled].sort((a, b) => a.start - b.start) }));
      if (filled.length) {
        queue.current.push(...filled.map((f) => f.id));
        void measureQueued();
      }
    };
    try {
      let last: { at: number; samples: Parameters<typeof gatherFinds>[0] } = { at: from, samples: [] };
      await scanScreenText(videoUrl, duration, {
        step,
        from,
        signal: stop.signal,
        onProgress: (p) => {
          last = p;
          add(p.samples, p.at, false);
        },
      });
      add(last.samples, duration, true);
      save((s) => ({ ...s, scannedTo: duration, done: true }));
    } catch (err) {
      if (!isStop(err)) setNote({ ok: false, text: `Looking for screen text stopped: ${errorText(err)}` });
    } finally {
      setRunning(false);
      scanStop.current = null;
    }
  };
  const stopFinding = () => scanStop.current?.abort();

  const textIds = useMemo(() => new Set(texts.map((t) => t.id)), [texts]);
  /** SRT (burned-in subtitles) or text animation, for every find. */
  const groups = useMemo(() => groupFinds(state.finds), [state.finds]);
  const groupOf = (f: ScreenFind): FindGroup => groups.get(f.id) ?? 'motion';
  /** Moves finds to the other group by hand (kept with the project). */
  const setGroup = (list: ScreenFind[], group: FindGroup) => {
    const ids = new Set(list.map((f) => f.id));
    save((s) => ({ ...s, finds: s.finds.map((f) => (ids.has(f.id) ? { ...f, group } : f)) }));
  };
  /** Applied only while its text is still there (an Undo takes it away). */
  const stateOf = (f: ScreenFind): 'applied' | 'ready' | 'empty' | 'skipped' =>
    f.skipped ? 'skipped' : f.textId && textIds.has(f.textId) ? 'applied' : f.replace.trim() ? 'ready' : 'empty';

  /** Builds the texts that replace `finds` (fetching clean plates), then puts them all in at once: one Undo takes them back. */
  const apply = async (list: ScreenFind[], opts: { moved?: boolean } = {}) => {
    const ready = list.filter((f) => f.replace.trim());
    if (!ready.length) return;
    setBusy(ready.length > 1 ? `Replacing ${ready.length}…` : 'Replacing…');
    setNote(null);
    const stop = new AbortController();
    try {
      const m = list.some((f) => coverFor(f, stateRef.current) === 'plate') ? await getMeasurer() : null;
      const made: TextItem[] = [];
      const ids: Record<string, string> = {};
      for (const f of ready) {
        const was = f.textId ? (textsRef.current.find((t) => t.id === f.textId) ?? null) : null;
        const cover = coverFor(f, stateRef.current);
        let item = replacementText(f, { id: was?.id ?? newId('t'), aspect, cover, was });
        if (cover === 'plate' && m && item.cover) {
          const plate = await m.plate(item.cover, Math.max(0, f.start - 0.1), stop.signal);
          item = { ...item, cover: { ...item.cover, kind: 'plate', plate } };
        }
        // A replacement already there keeps what was changed on it in the Texts Inspector; only its words and cover follow.
        if (was) item = opts.moved ? { ...was, text: item.text, cover: item.cover, screen: item.screen, x: item.x, y: item.y, size: item.size, frame: item.frame } : { ...was, text: item.text, cover: item.cover, screen: item.screen };
        made.push(item);
        ids[f.id] = item.id;
      }
      await loadCovers(made);
      const byId = new Map(made.map((t) => [t.id, t]));
      const kept = textsRef.current.map((t) => byId.get(t.id) ?? t);
      const added = made.filter((t) => !textsRef.current.some((x) => x.id === t.id));
      onTextsChange([...kept, ...added].sort((a, b) => a.start - b.start));
      save((s) => ({ ...s, finds: s.finds.map((f) => (ids[f.id] ? { ...f, textId: ids[f.id], skipped: false } : f)) }));
      if (!opts.moved) setNote({ ok: true, text: ready.length > 1 ? `Replaced ${ready.length} texts.` : 'Replaced.' });
    } catch (err) {
      setNote({ ok: false, text: `Could not replace: ${errorText(err)}` });
    } finally {
      setBusy(null);
    }
  };

  /** B-roll being made: which clip of how many and how far, or the clips made last. */
  const [broll, setBroll] = useState<{ n: number; of: number; share: number } | null>(null);
  const [brollMade, setBrollMade] = useState<MadeClip[] | null>(null);
  const brollStop = useRef<AbortController | null>(null);
  /** The replacements a find list has put in (those can be made into clips). */
  const replacedIn = (list: ScreenFind[]) => list.flatMap((f) => (f.textId ? textsRef.current.filter((t) => t.id === f.textId) : []));
  /**
   * Makes each replacement of `list` a clip with a clear background and the
   * same animation (ProRes 4444 .mov), to lay over the video as B-roll.
   * `fps` 0 = read from the video.
   */
  const makeBroll = async (list: ScreenFind[], { fps, cover }: { fps: number; cover: boolean }) => {
    const items = replacedIn(list);
    if (!items.length || broll) return;
    const stop = (brollStop.current = new AbortController());
    setNote(null);
    setBrollMade(null);
    setBroll({ n: 1, of: items.length, share: 0 });
    const made: MadeClip[] = [];
    try {
      let rate = fps;
      if (!rate) {
        const hidden = await openHiddenVideo(videoUrl);
        try {
          const read = await readFps(hidden, 25);
          rate = CLIP_RATES.reduce((best, r) => (Math.abs(r - read) < Math.abs(best - read) ? r : best), 25 as number);
        } finally {
          hidden.removeAttribute('src');
          hidden.load();
        }
      }
      const width = videoSize?.width ?? Math.round(1080 * aspect);
      const height = videoSize?.height ?? 1080;
      // Numbered as DaVinci's screen text is: every replacement in time order.
      const order = textsRef.current.filter((t) => t.screen).sort((a, b) => a.start - b.start);
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        made.push(
          await makeScreenClip({
            item,
            name: clipName(projectName, order.indexOf(item) + 1 || i + 1, item),
            fps: rate,
            width: width - (width % 2),
            height: height - (height % 2),
            cover,
            signal: stop.signal,
            onProgress: (share) => setBroll({ n: i + 1, of: items.length, share }),
          })
        );
      }
      setBrollMade(made);
      setNote({ ok: true, text: made.length > 1 ? `Made ${made.length} B-roll clips (${rate} fps, clear background).` : `Made the B-roll clip (${rate} fps, clear background).` });
    } catch (err) {
      if (made.length) setBrollMade(made);
      setNote(isStop(err) ? { ok: true, text: made.length ? `Stopped after ${made.length} clips.` : 'Stopped.' } : { ok: false, text: `Could not make the B-roll: ${errorText(err)}` });
    } finally {
      brollStop.current = null;
      setBroll(null);
    }
  };

  /** Takes a replacement away: the video's own words show again. */
  const unapply = (f: ScreenFind) => {
    if (f.textId) onTextsChange(textsRef.current.filter((t) => t.id !== f.textId));
    patchFind(f.id, { textId: undefined });
  };

  /** Translates the finds given (only on the user's Translate). */
  const translate = async (list: ScreenFind[]) => {
    if (!list.length) return;
    setBusy('Translating…');
    setNote(null);
    try {
      const out = await translateScreenTexts(list.map((f) => f.text), language);
      const by = new Map(list.map((f, i) => [f.id, out[i] ?? '']));
      save((s) => ({ ...s, finds: s.finds.map((f) => (by.get(f.id) ? { ...f, replace: by.get(f.id)!, line: undefined } : f)) }));
    } catch (err) {
      setNote({ ok: false, text: `Could not translate: ${errorText(err)}` });
    } finally {
      setBusy(null);
    }
  };

  const pick = (f: ScreenFind | null, opts: { seek?: boolean } = {}) => {
    setPickedId(f?.id ?? null);
    setChosen(f ? [f.id] : []);
    if (f && opts.seek !== false) onSeek(f.start + Math.min(0.6, (f.end - f.start) / 2));
  };

  /** Sets where a find sits (dragged on the picture): its replacement, if put in, moves with it. */
  const place = (f: ScreenFind, box: ShareBox) => {
    const b = { x: Math.max(0, box.x), y: Math.max(0, box.y), w: Math.min(1 - Math.max(0, box.x), box.w), h: Math.min(1 - Math.max(0, box.y), box.h) };
    patchFind(f.id, f.look ? { look: { ...f.look, box: b }, placed: true } : { box: b, placed: true });
    const now = stateRef.current.finds.find((x) => x.id === f.id);
    if (now && stateOf(now) === 'applied') void apply([now], { moved: true });
  };

  /** Drops finds from the list (their replacements too): one Undo in the note brings them all back. */
  const drop = (list: ScreenFind[]) => {
    if (!list.length) return;
    const ids = new Set(list.map((f) => f.id));
    const textIds = new Set(list.map((f) => f.textId).filter((id): id is string => Boolean(id)));
    const texts = textsRef.current.filter((t) => textIds.has(t.id));
    if (texts.length) onTextsChange(textsRef.current.filter((t) => !textIds.has(t.id)));
    save((st) => ({ ...st, finds: st.finds.map((f) => (ids.has(f.id) ? { ...f, skipped: true, textId: undefined } : f)) }));
    if (pickedId && ids.has(pickedId)) setPickedId(null);
    setChosen((c) => c.filter((id) => !ids.has(id)));
    setDropped({ finds: list, texts });
    setNote(null);
  };
  const undrop = () => {
    if (!droppedSome) return;
    const { finds, texts } = droppedSome;
    const back = texts.filter((t) => !textsRef.current.some((x) => x.id === t.id));
    if (back.length) onTextsChange([...textsRef.current, ...back].sort((a, b) => a.start - b.start));
    const byId = new Map(finds.map((f) => [f.id, f]));
    save((st) => ({ ...st, finds: st.finds.map((f) => (byId.has(f.id) ? { ...f, skipped: false, textId: byId.get(f.id)!.textId } : f)) }));
    setChosen(finds.map((f) => f.id));
    setDropped(null);
  };

  /** Picks finds in the list: alone (a click), one more or one less (Ctrl), or every one from the last picked (Shift, in `order`). */
  const choose = (f: ScreenFind, how: 'one' | 'toggle' | 'range', order: ScreenFind[]) => {
    if (how === 'one') {
      setChosen([f.id]);
      pick(f);
      return;
    }
    if (how === 'toggle') {
      const on = chosen.includes(f.id);
      setChosen(on ? chosen.filter((id) => id !== f.id) : [...chosen, f.id]);
      if (!on) setPickedId(f.id);
      else if (pickedId === f.id) setPickedId(null);
      return;
    }
    const from = order.findIndex((x) => x.id === (pickedId ?? chosen[chosen.length - 1]));
    const to = order.findIndex((x) => x.id === f.id);
    if (from < 0 || to < 0) return choose(f, 'one', order);
    const [a, b] = from < to ? [from, to] : [to, from];
    setChosen(Array.from(new Set([...chosen, ...order.slice(a, b + 1).map((x) => x.id)])));
  };

  /**
   * Reads the words in the spot `box` the user drew at `t`, follows them back
   * and forward to when they come and go, and lists them as one find,
   * measured like the others.
   */
  const readSpot = async (box: ShareBox, t: number) => {
    if (!videoUrl || box.w < 0.01 || box.h < 0.01) return;
    spotStop.current?.abort();
    const stop = (spotStop.current = new AbortController());
    setDrawing(false);
    setReading(box);
    setNote(null);
    try {
      const m = await (spotter.current ??= openMeasurer(videoUrl));
      const items = await readScreenSpot(await m.spot(box, t, stop.signal), stop.signal);
      if (!items.length) {
        setNote({ ok: false, text: 'No words were read in that box. Draw it a little bigger round them.' });
        return;
      }
      const sorted = [...items].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
      const x0 = Math.min(...sorted.map((i) => i.box.x));
      const y0 = Math.min(...sorted.map((i) => i.box.y));
      const x1 = Math.max(...sorted.map((i) => i.box.x + i.box.w));
      const y1 = Math.max(...sorted.map((i) => i.box.y + i.box.h));
      const found: ShareBox = { x: box.x + x0 * box.w, y: box.y + y0 * box.h, w: (x1 - x0) * box.w, h: (y1 - y0) * box.h };
      const text = sorted.map((i) => i.text).join('\n');
      const { start, end } = await m.follow(found, t, stop.signal);
      const same = stateRef.current.finds.find((f) => !f.skipped && textKey(f.text) === textKey(text) && f.start <= t + 0.5 && t - 0.5 <= f.end);
      if (same) {
        pick(same, { seek: false });
        setNote({ ok: true, text: 'Already in the list: picked it.' });
        return;
      }
      const kind = sorted.some((i) => i.kind === 'caption') ? 'caption' : 'title';
      const [made] = fillFromScript([{ id: newId('sf'), text, kind, start, end, box: found, replace: '', drawn: true }], pairs);
      save((s) => ({ ...s, finds: [...s.finds, made].sort((a, b) => a.start - b.start) }));
      setPickedId(made.id);
      queue.current.push(made.id);
      void measureQueued();
      setNote({ ok: true, text: `Found "${text.replace(/\n/g, ' / ')}", ${clockText(start)}–${clockText(end)}.` });
    } catch (err) {
      if (!isStop(err)) setNote({ ok: false, text: `Could not read that box: ${errorText(err)}` });
    } finally {
      if (spotStop.current === stop) {
        spotStop.current = null;
        setReading(null);
      }
    }
  };

  return {
    state,
    /** A find as it is now (after an await, `state` is the one from before). */
    latestFind: (id: string) => stateRef.current.finds.find((f) => f.id === id) ?? null,
    picked: state.finds.find((f) => f.id === pickedId) ?? null,
    pick,
    running,
    measuring,
    busy,
    note,
    before,
    setBefore,
    find,
    stopFinding,
    stateOf,
    broll,
    brollMade,
    setBrollMade,
    makeBroll,
    stopBroll: () => brollStop.current?.abort(),
    groupOf,
    setGroup,
    apply,
    unapply,
    translate,
    patchFind,
    boxes,
    setBoxes,
    drawing,
    setDrawing,
    reading,
    readSpot,
    place,
    drop,
    dropped: droppedSome?.finds ?? null,
    undrop,
    chosen,
    setChosen,
    choose,
    setDropped,
    boxOf,
    setStep: (step: number) => save((s) => ({ ...s, step })),
    /** Whole graphics taken apart from this video (Copy animation). */
    setGraphics: (change: (was: Graphic[]) => Graphic[]) => save((s) => ({ ...s, graphics: change(s.graphics ?? []) })),
    setCover: (cover: CoverKind | 'auto') => save((s) => ({ ...s, cover })),
    /** The same words, all of them, said with this find's replacement. */
    sameWords: (f: ScreenFind) => {
      const same = sameAs(f, stateRef.current.finds);
      save((s) => ({ ...s, finds: s.finds.map((x) => (same.some((y) => y.id === x.id) ? { ...x, replace: f.replace, line: f.line } : x)) }));
      return same.map((x) => ({ ...x, replace: f.replace, line: f.line }));
    },
    pairs,
    duration,
    aspect,
    language,
    videoUrl,
    tracing,
    traceFind,
    /** The whole frame at `t` as a JPEG data URL (a clean frame to show a copy on). */
    frameAt: async (t: number) => {
      if (!videoUrl) return null;
      try {
        const m = await getCopier();
        return await m.plate({ x: 0, y: 0, w: 1, h: 1 }, Math.max(0, t), new AbortController().signal, 640);
      } catch {
        return null;
      }
    },
    /** Keeps a reference video's Screen page state with this one's (by the reference file's key). */
    saveRef: (key: string, ref: ScreenTextState | null) =>
      save((s) => {
        const refs = { ...(s.refs ?? {}) };
        if (ref && (ref.finds.length || ref.scannedTo || ref.graphics?.length)) refs[key] = { ...ref, refs: undefined };
        else delete refs[key];
        return { ...s, refs: Object.keys(refs).length ? refs : undefined };
      }),
  };
};

type Filter = 'all' | 'ready' | 'empty' | 'applied';

const Thumb: React.FC<{ src?: string; className?: string }> = ({ src, className = '' }) =>
  src ? <img src={src} alt="" className={`w-16 h-9 rounded object-cover bg-black shrink-0 ${className}`} /> : <span className={`w-16 h-9 rounded bg-slate-800/80 shrink-0 grid place-items-center ${className}`}><Loader2 className="w-3.5 h-3.5 text-slate-500 animate-spin" /></span>;

const MINI_BOX: Record<'applied' | 'ready' | 'empty' | 'unsure', string> = {
  applied: 'border-indigo-300 bg-indigo-300/20',
  ready: 'border-emerald-300 bg-emerald-300/20',
  empty: 'border-amber-300 bg-amber-300/20',
  unsure: 'border-slate-300 border-dashed bg-slate-300/15',
};

/** A small picture of the whole frame in its own shape, with where the find sits drawn on it. */
const MiniFrame: React.FC<{ src?: string; box: ShareBox; aspect: number; kind: keyof typeof MINI_BOX }> = ({ src, box, aspect, kind }) => (
  <span className="w-[72px] h-[40.5px] rounded bg-black shrink-0 grid place-items-center overflow-hidden">
    <span className="relative block max-w-full max-h-full" style={aspect >= 16 / 9 ? { width: '100%', aspectRatio: String(aspect) } : { height: '100%', aspectRatio: String(aspect) }}>
      {src ? <img src={src} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <span className="absolute inset-0 bg-slate-800/80" />}
      <span className={`absolute border-[1.5px] rounded-[1px] ${MINI_BOX[kind]}`} style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${Math.max(3, box.w * 100)}%`, height: `${Math.max(5, box.h * 100)}%` }} />
    </span>
  </span>
);

/** Draw a box on the picture to read the words in it (on the frame at the playhead). */
const DrawButton: React.FC<{ screen: ScreenText; big?: boolean }> = ({ screen, big = false }) => (
  <button
    type="button"
    onClick={() => screen.setDrawing(!screen.drawing)}
    aria-pressed={screen.drawing}
    disabled={Boolean(screen.reading)}
    title={screen.drawing ? 'Drawing: drag a box round words on the picture (Esc stops)' : 'Draw a box round words on the picture (Shift C): only that spot is read, then followed to when it comes and goes'}
    className={`${big ? 'h-8 px-3 rounded-lg text-[12.5px] border' : 'h-6 px-2 rounded-md text-[11.5px]'} flex items-center gap-1.5 cursor-default disabled:opacity-50 ${
      screen.drawing ? 'bg-violet-500/20 border-violet-400/60 text-violet-100' : big ? 'border-edge text-slate-200 hover:text-white hover:bg-white/5' : 'text-slate-300 hover:text-white hover:bg-white/5'
    }`}
  >
    {screen.reading ? <Loader2 className="w-3 h-3 animate-spin" /> : <SquareDashedMousePointer className={big ? 'w-3.5 h-3.5' : 'w-3 h-3'} />}
    {screen.reading ? 'Reading…' : 'Draw a box'}
  </button>
);

/** The Screen page's list: looking, what was found, and its replacement. */
/** Which video the Screen page looks at: this one, or a video in the Media bin brought in only as a reference (to copy its animations). */
export interface ScreenSource {
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

export const ScreenTextPanel: React.FC<{ screen: ScreenText; source?: ScreenSource; reference?: boolean }> = ({ screen, source, reference = false }) => {
  const { state, running, measuring, busy, note } = screen;
  // Shift C: draw a box round a text on the picture (its animation can then be copied).
  const drawRef = useRef(screen);
  drawRef.current = screen;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'c' || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      drawRef.current.setDrawing(!drawRef.current.drawing);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const [filter, setFilter] = useState<Filter>('all');
  const [group, setGroupView] = useState<FindGroup>('motion');
  const inGroup = state.finds.filter((f) => screen.groupOf(f) === group);
  const perGroup = { motion: 0, srt: 0 };
  for (const f of state.finds) if (screen.stateOf(f) !== 'skipped') perGroup[screen.groupOf(f)]++;
  const counts = { all: 0, ready: 0, empty: 0, applied: 0 };
  for (const f of inGroup) {
    const s = screen.stateOf(f);
    if (s !== 'skipped') counts.all++;
    if (s === 'ready' || s === 'empty' || s === 'applied') counts[s]++;
  }
  const shown = inGroup.filter((f) => {
    const s = screen.stateOf(f);
    return filter === 'all' ? s !== 'skipped' : s === filter;
  });
  const chosenShown = shown.filter((f) => screen.chosen.includes(f.id));
  const unsureShown = shown.filter((f) => screen.stateOf(f) !== 'applied' && unsureFind(f));
  const ready = inGroup.filter((f) => screen.stateOf(f) === 'ready');
  const empty = inGroup.filter((f) => screen.stateOf(f) === 'empty');
  // B-roll: the picked replacements, else every one put in on this list.
  const [brollOpen, setBrollOpen] = useState(false);
  const [brollFps, setBrollFpsState] = useState(() => {
    try {
      return localStorage.getItem('dhvani.screenText.brollFps') || '0';
    } catch {
      return '0';
    }
  });
  const setBrollFps = (v: string) => {
    setBrollFpsState(v);
    try {
      localStorage.setItem('dhvani.screenText.brollFps', v);
    } catch {
      /* kept for this window only */
    }
  };
  const [brollCover, setBrollCover] = useState<'on' | 'off'>('on');
  const pickedDone = chosenShown.filter((f) => screen.stateOf(f) === 'applied');
  const brollList = pickedDone.length ? pickedDone : inGroup.filter((f) => screen.stateOf(f) === 'applied');
  const otherGroup: FindGroup = group === 'srt' ? 'motion' : 'srt';
  const otherName = otherGroup === 'srt' ? 'SRT' : 'Text animation';
  const share = screen.duration ? Math.min(1, state.scannedTo / screen.duration) : 0;
  const neverLooked = !state.finds.length && !state.scannedTo && !running;
  // About a second of looking per 15 s of video at one frame a second, as measured on a laptop.
  const minutes = Math.max(1, Math.round((screen.duration / state.step / 15 / 60) * 1.2));

  /** What it is doing or did, said in the place of the line on how far it has looked: a line of its own pushed the list. */
  const said = busy ? (
    <span role="status" className="min-w-0 flex items-center gap-1 text-slate-300">
      <Loader2 className="w-3 h-3 shrink-0 animate-spin" /> <span className="min-w-0 truncate" title={busy}>{busy}</span>
    </span>
  ) : note ? (
    <span role="status" className={`min-w-0 truncate ${note.ok ? 'text-emerald-300' : 'text-rose-300'}`} title={note.text}>{note.text}</span>
  ) : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        {/* The panel's head says Screen text (2026-12-19): not again here */}
        {state.finds.length > 0 && <span className="h-5 px-2 rounded-full bg-indigo-500/15 text-indigo-200 text-[11px] leading-5 tabular-nums">{perGroup.motion + perGroup.srt} found</span>}
        <span className="flex-1" />
        {counts.applied > 0 && (
          <button
            type="button"
            onClick={() => screen.setBefore(!screen.before)}
            title={screen.before ? 'Showing the video as it was: click to show your replacements' : 'Showing your replacements: click to see the video as it was'}
            className={`h-6 px-2 rounded-md text-[11.5px] flex items-center gap-1.5 cursor-default ${screen.before ? 'bg-amber-400/15 text-amber-200' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
          >
            {screen.before ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {screen.before ? 'Before' : 'After'}
          </button>
        )}
        {state.finds.length > 0 && (
          <button
            type="button"
            onClick={() => screen.setBoxes(!screen.boxes)}
            aria-pressed={screen.boxes}
            title={screen.boxes ? 'Boxes on the picture show where each text is: click to hide them' : 'Show where each text is as a box on the picture'}
            className={`h-6 px-2 rounded-md text-[11.5px] flex items-center gap-1.5 cursor-default ${screen.boxes ? 'text-slate-200 bg-white/[0.06]' : 'text-slate-500 hover:text-white hover:bg-white/5'}`}
          >
            <SquareDashed className="w-3.5 h-3.5" /> Boxes
          </button>
        )}
      </div>
      {source && source.options.length > 1 && (
        <InspectorRow label="Look in">
          <Select value={source.value} onChange={source.onChange} size="sm" ariaLabel="Which video to look in" options={source.options} />
        </InspectorRow>
      )}
      {reference && (
        <p className="text-[11.5px] text-slate-500 leading-relaxed -mt-1">A reference: only to learn from. It is not on your timeline and not in the export. Pick a text and copy its animation in the Inspector.</p>
      )}

      {neverLooked ? (
        <div className="rounded-xl border border-edge p-3 flex flex-col gap-3 text-[12px]">
          <p className="text-slate-400 leading-relaxed">
            {reference
              ? 'Finds the texts in the reference video (titles, lower thirds, call-outs), so you can copy how each one moves. Or draw a box round one (Shift C).'
              : 'Finds English words burned into the video (titles, lower thirds, subtitles) and puts your translation in their place. Logos and words on filmed things are left alone.'}
          </p>
          <InspectorRow label="Look every">
            <Segmented value={state.step === 0.5 ? 'half' : 'one'} options={[['one', '1 s'], ['half', '0.5 s']]} onChange={(v) => screen.setStep(v === 'half' ? 0.5 : 1)} label="How often to look" />
          </InspectorRow>
          {!reference && (
            <InspectorRow label="Hide old text">
              <Segmented value={state.cover} options={[['auto', 'Auto'], ['band', 'Band'], ['plate', 'Clean plate']]} onChange={(v) => screen.setCover(v)} label="How old text is hidden" />
            </InspectorRow>
          )}
          <p className="text-[11.5px] text-slate-500 leading-relaxed">
            {!reference && "Replaced with: your script's lines only. A text not in the script stays empty until you type it or press Translate."}
            {!reference && <br />}
            {clockText(screen.duration)} video: about {minutes} min. You can keep working; what is found shows as it is found.
          </p>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button type="button" onClick={() => void screen.find()} className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12.5px] font-semibold text-white flex items-center gap-1.5 cursor-default">
              <ScanText className="w-3.5 h-3.5" /> Find in whole video
            </button>
            <DrawButton screen={screen} big />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 text-[11.5px] text-slate-400">
          <div className="flex items-center gap-2">
            {running ? (
              <>
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-violet-300" />
                {said ?? <span>
                  Looking… <span className="font-mono tabular-nums">{clockText(state.scannedTo)} / {clockText(screen.duration)}</span>
                </span>}
                <span className="flex-1" />
                <button type="button" onClick={screen.stopFinding} className="h-6 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default">
                  <Square className="w-3 h-3" /> Stop
                </button>
              </>
            ) : (
              <>
                {said ?? <span>{state.done ? 'Looked at the whole video.' : state.scannedTo > 0 ? `Looked up to ${clockText(state.scannedTo)}.` : 'Only boxes you drew.'}</span>}
                {!said && measuring > 0 && <span className="text-slate-500">Measuring {measuring}…</span>}
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => void screen.find()}
                  title={state.done ? 'Look across the whole video again: texts found already stay as they are' : state.scannedTo > 0 ? 'Carry on from where it stopped' : 'Look across the whole video for words burned in'}
                  className="h-6 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default"
                >
                  <ScanText className="w-3 h-3" /> {state.done ? 'Look again' : state.scannedTo > 0 ? 'Carry on' : 'Whole video'}
                </button>
                <DrawButton screen={screen} />
              </>
            )}
          </div>
          {/* Its place is kept once it is done, so the list does not jump up */}
          <div className={`h-1 rounded-full bg-slate-800 overflow-hidden ${running || !state.done ? '' : 'invisible'}`}>
            <div className="h-full bg-violet-500 transition-[width]" style={{ width: `${share * 100}%` }} />
          </div>
        </div>
      )}

      {neverLooked && note && <p className={`text-[11.5px] ${note.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{note.text}</p>}
      {screen.dropped && (
        <div className="flex items-center gap-2 text-[11.5px] text-slate-400">
          <span className="truncate">{screen.dropped.length > 1 ? `Deleted ${screen.dropped.length} texts.` : `Deleted "${screen.dropped[0].text.replace(/\n/g, ' / ')}".`}</span>
          <button type="button" onClick={screen.undrop} className="h-6 px-2 rounded-md text-slate-200 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default">
            <Undo2 className="w-3 h-3" /> Undo
          </button>
          <span className="flex-1" />
          <button type="button" onClick={() => screen.setDropped(null)} aria-label="Close" className="h-6 w-6 rounded-md text-slate-500 hover:text-white hover:bg-white/5 grid place-items-center cursor-default">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {state.finds.length > 0 && (
        <>
          <Segmented<FindGroup>
            value={group}
            options={[
              ['motion', `Text animation ${perGroup.motion}`],
              ['srt', `SRT ${perGroup.srt}`],
            ]}
            onChange={(g) => {
              setGroupView(g);
              screen.setChosen([]);
            }}
            label="Which group to list"
          />
          <p className="text-[11.5px] text-slate-500 leading-relaxed -mt-1">
            {group === 'srt'
              ? 'Subtitles burned into the video: centred low down, one after another. Replace them like any text, or pick them all (Ctrl+A) and Delete to leave them as they are.'
              : reference
                ? 'Titles, names, lower thirds and call-outs. Pick one to copy how it moves onto your words.'
                : 'Titles, names, lower thirds and call-outs. Each is replaced with the same animation it came in and went out with.'}
          </p>
          {!reference && <div className="flex items-center gap-2 flex-wrap">
            <Segmented<Filter>
              value={filter}
              options={[
                ['all', `All ${counts.all}`],
                ['ready', `Ready ${counts.ready}`],
                ['empty', `Empty ${counts.empty}`],
                ['applied', `Done ${counts.applied}`],
              ]}
              onChange={setFilter}
              label="Which finds to list"
            />
          </div>}
          {!reference && <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={!ready.length || Boolean(busy)}
              onClick={() => void screen.apply(ready)}
              title="Put every replacement that has words in at once (one Undo takes them all back)"
              className="h-7 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:hover:bg-violet-600 text-[12px] font-semibold text-white flex items-center gap-1.5 cursor-default"
            >
              <ReplaceAll className="w-3.5 h-3.5" /> Apply all ready ({ready.length})
            </button>
            <button
                type="button"
                disabled={Boolean(busy) || !empty.length}
                onClick={() => void screen.translate(empty)}
                title="Translate the texts your script does not have (only these, only now)"
                className="h-7 px-2.5 rounded-lg border border-edge text-[12px] text-slate-200 hover:text-white hover:bg-white/5 disabled:opacity-40 flex items-center gap-1.5 cursor-default"
              >
                <Languages className="w-3.5 h-3.5" /> Translate empty ({empty.length})
              </button>
            <button
              type="button"
              disabled={!brollList.length || Boolean(screen.broll)}
              onClick={() => setBrollOpen(!brollOpen)}
              aria-expanded={brollOpen}
              title={brollList.length ? 'Make each replacement a clip with a clear background and the same animation, to lay over the video as B-roll' : 'Apply a replacement first: its words and animation make the clip'}
              className={`h-7 px-2.5 rounded-lg border text-[12px] disabled:opacity-40 flex items-center gap-1.5 cursor-default ${brollOpen ? 'border-violet-400/60 bg-violet-500/15 text-violet-100' : 'border-edge text-slate-200 hover:text-white hover:bg-white/5'}`}
            >
              <Clapperboard className="w-3.5 h-3.5" /> B-roll ({brollList.length})
            </button>
          </div>}
          {!reference && (brollOpen || screen.broll) && (
            <div className="rounded-xl border border-edge p-3 flex flex-col gap-2.5 text-[12px]">
              <p className="text-slate-400 leading-relaxed">
                {pickedDone.length ? `The ${pickedDone.length} picked` : `All ${brollList.length}`} replacement{brollList.length === 1 ? '' : 's'} as clips with a clear background (.mov, ProRes 4444), with the same animation, timed to lay over the video in DaVinci, Premiere or Final Cut.
              </p>
              <InspectorRow label="Frame rate">
                <Select
                  value={brollFps}
                  onChange={setBrollFps}
                  size="sm"
                  ariaLabel="Frame rate of the clips"
                  options={[{ value: '0', label: 'As the video' }, ...CLIP_RATES.map((r) => ({ value: String(r), label: `${r} fps` }))]}
                />
              </InspectorRow>
              <InspectorRow label="Old words">
                <Segmented value={brollCover} options={[['on', 'Hidden'], ['off', 'Not in clip']]} onChange={(v) => setBrollCover(v === 'off' ? 'off' : 'on')} label="Whether the clip hides the old words" />
              </InspectorRow>
              {screen.broll ? (
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />
                  <span className="text-slate-300 tabular-nums">
                    Clip {screen.broll.n} of {screen.broll.of} · {Math.round(screen.broll.share * 100)}%
                  </span>
                  <span className="flex-1" />
                  <button type="button" onClick={screen.stopBroll} className="h-6 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default">
                    <Square className="w-3 h-3" /> Stop
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void screen.makeBroll(brollList, { fps: Number(brollFps) || 0, cover: brollCover === 'on' })}
                    className="h-7 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12px] font-semibold text-white flex items-center gap-1.5 cursor-default"
                  >
                    <Clapperboard className="w-3.5 h-3.5" /> Make {brollList.length} clip{brollList.length === 1 ? '' : 's'}
                  </button>
                  {screen.brollMade?.length ? (
                    <button
                      type="button"
                      onClick={() => void revealExportedVideo(screen.brollMade![0].path).catch(() => undefined)}
                      title={screen.brollMade[0].path}
                      className="h-7 px-2.5 rounded-lg border border-edge text-[12px] text-slate-200 hover:text-white hover:bg-white/5 flex items-center gap-1.5 cursor-default"
                    >
                      <FolderOpen className="w-3.5 h-3.5" /> Show in folder
                    </button>
                  ) : null}
                  <span className="flex-1" />
                  <button type="button" onClick={() => setBrollOpen(false)} className="h-7 px-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 cursor-default">
                    Close
                  </button>
                </div>
              )}
              <p className="text-[11px] text-slate-500">Saved in Documents\DHVANI\Screen text clips. A file there is never replaced.</p>
            </div>
          )}
          {(chosenShown.length > 0 || unsureShown.length > 0) && (
            <div className="flex items-center gap-1.5 text-[11.5px] text-slate-400 min-h-7">
              {chosenShown.length === 1 ? (
                <button
                  type="button"
                  onClick={() => screen.setGroup(chosenShown, otherGroup)}
                  title={`This is in the wrong group: move it to ${otherName}`}
                  className="h-6 px-2 rounded-md text-slate-200 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default"
                >
                  <ArrowRightLeft className="w-3 h-3" /> Move to {otherName}
                </button>
              ) : chosenShown.length > 1 ? (
                <>
                  <span className="text-slate-200 tabular-nums">{chosenShown.length} picked</span>
                  <button
                    type="button"
                    onClick={() => screen.setGroup(chosenShown, otherGroup)}
                    title={`These are in the wrong group: move them to ${otherName}`}
                    className="h-6 px-2 rounded-md text-slate-200 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default"
                  >
                    <ArrowRightLeft className="w-3 h-3" /> Move to {otherName}
                  </button>
                  <button
                    type="button"
                    onClick={() => screen.drop(chosenShown)}
                    title="Delete the picked texts from the list, and their replacements (Delete key; one Undo brings them back)"
                    className="h-6 px-2 rounded-md text-rose-200 hover:text-white hover:bg-rose-500/20 flex items-center gap-1 cursor-default"
                  >
                    <Trash2 className="w-3 h-3" /> Delete
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void screen.translate(chosenShown)}
                    title={`Translate the picked texts into ${screen.language} (only these, only now; what they say now is replaced)`}
                    className="h-6 px-2 rounded-md text-slate-200 hover:text-white hover:bg-white/5 disabled:opacity-40 flex items-center gap-1 cursor-default"
                  >
                    <Languages className="w-3 h-3" /> Translate
                  </button>
                  <button type="button" onClick={() => screen.setChosen(screen.picked ? [screen.picked.id] : [])} className="h-6 px-2 rounded-md text-slate-400 hover:text-white hover:bg-white/5 cursor-default">
                    Clear
                  </button>
                </>
              ) : (
                <span className="text-slate-500">Ctrl or Shift click to pick several</span>
              )}
              <span className="flex-1" />
              {unsureShown.length > 0 && (
                <button
                  type="button"
                  onClick={() => screen.setChosen(unsureShown.map((f) => f.id))}
                  title="Pick every text that may not be screen text (one short word, or a flash): then Delete drops them all"
                  className="h-6 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default"
                >
                  <SquareDashed className="w-3 h-3" /> Pick unsure ({unsureShown.length})
                </button>
              )}
            </div>
          )}
          <div
            role="listbox"
            aria-label="Screen text found"
            aria-multiselectable="true"
            onKeyDown={(e) => {
              if ((e.key === 'Delete' || e.key === 'Backspace') && chosenShown.length) {
                e.preventDefault();
                e.stopPropagation();
                screen.drop(chosenShown);
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
                e.preventDefault();
                e.stopPropagation();
                screen.setChosen(shown.map((f) => f.id));
              } else if (e.key === 'Escape' && chosenShown.length > 1) {
                e.stopPropagation();
                screen.setChosen(screen.picked ? [screen.picked.id] : []);
              }
            }}
            className="flex-1 min-h-0 overflow-y-auto custom-scrollbar -mx-3 border-t border-edge"
          >
            {shown.map((f) => {
              const s = screen.stateOf(f);
              const on = screen.chosen.includes(f.id);
              const same = sameAs(f, state.finds).length;
              const unsure = s !== 'applied' && unsureFind(f);
              const box = boxOf(f);
              return (
                <div
                  key={f.id}
                  role="option"
                  aria-selected={on}
                  tabIndex={0}
                  onClick={(e) => screen.choose(f, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'one', shown)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') screen.choose(f, 'one', shown);
                    else if (e.key === ' ') {
                      e.preventDefault();
                      screen.choose(f, 'toggle', shown);
                    }
                  }}
                  className={`group grid grid-cols-[72px_1fr_auto] gap-2.5 px-3 py-2 select-none border-b border-white/[0.04] cursor-default ${on ? 'bg-indigo-500/10 shadow-[inset_2px_0_0_#6366f1]' : 'hover:bg-white/[0.03]'} ${unsure && !on ? 'opacity-55' : ''}`}
                >
                  <MiniFrame src={f.thumb} box={box} aspect={screen.aspect} kind={unsure ? 'unsure' : s === 'skipped' ? 'empty' : s} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 font-mono tabular-nums">
                      {clockText(f.start)} – {clockText(f.end)}
                      <span className="font-sans px-1 rounded bg-white/[0.05] text-slate-400" title="Where it is on the picture">{placeOf(box)}</span>
                      {same > 1 && <span className="font-sans px-1.5 rounded-full bg-indigo-500/15 text-indigo-200">×{same} same</span>}
                      {s === 'applied' && <Check className="w-3 h-3 text-emerald-400" aria-label="Replaced" />}
                    </div>
                    <div className="text-[12px] text-slate-300 truncate" title={f.text}>{f.text.replace(/\n/g, ' / ')}</div>
                    {reference ? (
                      <div className="text-[11.5px] text-slate-400 truncate">{f.copy?.langs.some((l) => l.text.trim()) ? f.copy.langs.filter((l) => l.text.trim()).map((l) => l.text.replace(/\n/g, ' / ')).join(' · ') : 'Copy its animation in the Inspector'}</div>
                    ) : f.replace.trim() ? (
                      <div className="text-[12.5px] text-slate-50 truncate" title={f.replace}>{f.replace.replace(/\n/g, ' / ')}</div>
                    ) : unsure ? (
                      <div className="text-[11.5px] text-slate-400">Not screen text? ✕ deletes it</div>
                    ) : (
                      <div className="text-[11.5px] text-amber-300">Not in your script · type or translate</div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      screen.drop([f]);
                    }}
                    title={s === 'applied' ? 'Drop it and take its replacement away' : 'Drop it from the list'}
                    aria-label={`Drop ${f.text}`}
                    className={`h-6 w-6 -mr-1 rounded-md grid place-items-center text-slate-500 hover:text-white hover:bg-white/10 cursor-default ${unsure || on ? '' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
            {shown.length === 0 && <p className="px-3 py-3 text-[12px] text-slate-500">Nothing here.</p>}
          </div>
        </>
      )}
    </div>
  );
};

const motionValue = (m: FoundMotion | undefined) => (m ? `${m.kind}${m.side ? `:${m.side}` : ''}` : 'cut');
/** The ways a text can come in or go, as the Inspector lists them. */
const MOTION_CHOICES: Record<'in' | 'out', { value: string; label: string }[]> = {
  in: [
    { value: 'cut', label: 'At once (cut)' },
    { value: 'fade', label: 'Fade' },
    { value: 'slide:left', label: 'Slide from left' },
    { value: 'slide:right', label: 'Slide from right' },
    { value: 'slide:down', label: 'Rise from below' },
    { value: 'slide:up', label: 'Drop from above' },
    { value: 'pop', label: 'Pop (grows)' },
    { value: 'punch', label: 'Punch (shrinks in)' },
    { value: 'typewriter', label: 'Typewriter' },
  ],
  out: [
    { value: 'cut', label: 'At once (cut)' },
    { value: 'fade', label: 'Fade' },
    { value: 'slide:left', label: 'Slide out left' },
    { value: 'slide:right', label: 'Slide out right' },
    { value: 'slide:down', label: 'Drop away' },
    { value: 'slide:up', label: 'Rise away' },
    { value: 'pop', label: 'Zoom out (shrinks)' },
    { value: 'punch', label: 'Punch out (grows)' },
    { value: 'typewriter', label: 'Typewriter back' },
  ],
};

/** The Inspector for the find picked on the Screen page. */
export const ScreenTextInspector: React.FC<{ screen: ScreenText; find: ScreenFind; onEditText: (id: string) => void }> = ({ screen, find, onEditText }) => {
  const s = screen.stateOf(find);
  const same = sameAs(find, screen.state.finds);
  const mid = (find.start + find.end) / 2;
  // Lines said near it, to pick the one whose words it is.
  const near = screen.pairs.filter((p) => p.target.trim() && Math.abs((p.start + p.end) / 2 - mid) < 120);
  const lineOptions = [
    { value: '', label: find.line ? 'Typed by hand' : 'Pick a script line…' },
    ...near.map((p) => ({ value: String(p.line), label: `Line ${p.line} · ${p.source.slice(0, 60)}`, hint: p.target.slice(0, 80) })),
  ];
  const look = find.look;
  const cover = coverFor(find, screen.state);
  const setMotion = (side: 'in' | 'out', v: string) => {
    if (!look) return;
    const [kind, where] = v.split(':') as [FoundMotion['kind'], FoundMotion['side'] | undefined];
    const was = look[side];
    const m: FoundMotion = kind === 'cut' ? { kind, seconds: 0.1 } : { kind, seconds: was.kind !== 'cut' ? was.seconds : 0.4, ...(where ? { side: where } : {}) };
    screen.patchFind(find.id, { look: { ...look, [side]: m }, motionSet: { ...find.motionSet, [side]: true } });
  };
  const setColor = (key: 'textColor' | 'bandColor', v: string) => look && screen.patchFind(find.id, { look: { ...look, [key]: v } });

  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
        {clockText(find.start)} – {clockText(find.end)}
        <span className="flex-1" />
        <button type="button" onClick={() => screen.pick(find)} title="Play it from where it shows" className="h-6 px-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/5 flex items-center gap-1 font-sans cursor-default">
          <Play className="w-3 h-3" /> Go to it
        </button>
        <button type="button" onClick={() => screen.pick(null)} aria-label="Close" className="h-6 w-6 rounded-md text-slate-400 hover:text-white hover:bg-white/5 grid place-items-center cursor-default">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <InspectorCard icon={ScanText} title="On screen now">
        <div className="rounded-lg border border-edge bg-black/20 px-2.5 py-2 text-slate-300 whitespace-pre-wrap">{find.text}</div>
      </InspectorCard>

      <InspectorCard icon={Replace} title="Replace with">
        <PhoneticTextarea
          value={find.replace}
          onChange={(v) => screen.patchFind(find.id, { replace: v, line: undefined })}
          language={screen.language}
          lang={screen.language || undefined}
          spellCheck={false}
          rows={Math.max(2, find.replace.split('\n').length)}
          title={`Type in English letters for ${screen.language || 'the dub language'}: each word turns into its script at Space · a number picks another spelling · Ctrl + G phonetic on or off`}
          placeholder="Type in English letters, or pick a script line"
          className="w-full rounded-lg border border-violet-500/60 bg-black/30 px-2.5 py-2 text-[14px] text-slate-50 leading-snug resize-y outline-none focus:border-violet-400"
          style={{ fontFamily: '"Nirmala UI", "Noto Sans Devanagari", Inter, sans-serif' }}
        />
        <div className="flex items-center gap-1.5 flex-wrap">
          {find.line ? <span className="h-5 px-2 rounded-full bg-emerald-500/15 text-emerald-300 text-[11px] leading-5">From script line {find.line}</span> : null}
          <Select
            size="sm"
            value={find.line ? String(find.line) : ''}
            onChange={(v) => {
              const p = screen.pairs.find((x) => String(x.line) === v);
              if (p) screen.patchFind(find.id, { replace: p.target.trim(), line: p.line });
            }}
            options={lineOptions}
            ariaLabel="Script line it says"
            menuWidth={360}
            className="min-w-0 flex-1"
          />
          <button
            type="button"
            disabled={Boolean(screen.busy)}
            onClick={() => void screen.translate([find])}
            title="Translate this text (only now, only this one)"
            className="h-7 px-2 rounded-lg border border-edge text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-40 flex items-center gap-1 cursor-default"
          >
            <Languages className="w-3.5 h-3.5" /> Translate
          </button>
        </div>
      </InspectorCard>

      <InspectorCard icon={Orbit} title={look ? 'Animation (found)' : 'Animation'}>
        {look ? (
          <>
            {(['in', 'out'] as const).map((side) => (
              <InspectorRow key={side} label={side === 'in' ? 'In' : 'Out'}>
                <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
                  <Select
                    size="sm"
                    value={motionValue(look[side])}
                    onChange={(v) => setMotion(side, v)}
                    options={MOTION_CHOICES[side].map((o) => ({ ...o, label: !find.motionSet?.[side] && o.value === motionValue(look[side]) ? `${o.label} · found` : o.label }))}
                    ariaLabel={side === 'in' ? 'How it comes in' : 'How it goes'}
                    className="min-w-0 flex-1"
                  />
                  {look[side].kind !== 'cut' && <span className="text-[11px] text-slate-500 tabular-nums shrink-0">{look[side].seconds.toFixed(1)} s</span>}
                </div>
              </InspectorRow>
            ))}
            {s === 'applied' && find.motionSet && <p className="text-[11px] text-slate-500">Press Apply again to use it.</p>}
          </>
        ) : (
          // Both rows from the start, so Hide old text and Apply stay when the measuring ends.
          (['In', 'Out'] as const).map((side) => (
            <InspectorRow key={side} label={side}>
              <Select size="sm" disabled value="" onChange={() => {}} options={[]} placeholder={side === 'In' ? 'Measuring how it comes in and goes…' : '…'} ariaLabel={side} className="min-w-0 flex-1" />
            </InspectorRow>
          ))
        )}
      </InspectorCard>

      <InspectorCard icon={Palette} title="Look (matched)">
          <InspectorRow label="Text">
            <span className={look ? '' : 'invisible'}><ColorPicker value={look?.textColor ?? '#ffffff'} onChange={(c) => setColor('textColor', c)} label="Text colour" /></span>
          </InspectorRow>
          <InspectorRow label="Band">
            <span className={look ? '' : 'invisible'}><ColorPicker value={look?.bandColor ?? '#000000'} onChange={(c) => setColor('bandColor', c)} label="Band colour" /></span>
          </InspectorRow>
      </InspectorCard>

      <InspectorCard icon={Eraser} title="Hide old text">
        <Segmented<CoverKind> value={cover} options={[['band', 'Band'], ['plate', 'Clean plate']]} onChange={(v) => screen.patchFind(find.id, { cover: v })} label="How old text is hidden" />
        <p className="text-[11px] text-slate-500 leading-relaxed">
          {cover === 'band' ? 'A band of the colour behind the words.' : 'The picture from just before the text showed: best on a still shot.'}
          {!find.cover && look?.cover ? ' Picked by what was measured: the text ' + (look.cover === 'band' ? 'sits on a flat colour.' : 'sits on a textured shot.') : ''}
          {s === 'applied' && find.cover && ' Press Apply again to use it.'}
        </p>
      </InspectorCard>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          disabled={!find.replace.trim() || Boolean(screen.busy)}
          onClick={() => void screen.apply([find])}
          className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:hover:bg-violet-600 text-[12.5px] font-semibold text-white flex items-center gap-1.5 cursor-default"
        >
          <Check className="w-3.5 h-3.5" /> {s === 'applied' ? 'Apply again' : 'Apply'}
        </button>
        {same.length > 1 && (
          <button
            type="button"
            disabled={!find.replace.trim() || Boolean(screen.busy)}
            onClick={() => void screen.apply(screen.sameWords(find))}
            className="h-8 px-2.5 rounded-lg border border-edge text-slate-200 hover:text-white hover:bg-white/5 disabled:opacity-40 flex items-center gap-1.5 cursor-default"
          >
            <ReplaceAll className="w-3.5 h-3.5" /> Apply to all {same.length} same
          </button>
        )}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap text-[11.5px]">
        <button
          type="button"
          onClick={() => screen.patchFind(find.id, { skipped: !find.skipped })}
          title={find.skipped ? 'List it again' : 'Leave it as it is and hide it from the list'}
          className="h-7 px-2 rounded-md text-slate-400 hover:text-white hover:bg-white/5 cursor-default"
        >
          {find.skipped ? 'List it again' : 'Leave it'}
        </button>
        {s === 'applied' && find.textId && (
          <>
            <button type="button" onClick={() => onEditText(find.textId!)} className="h-7 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default">
              <Type className="w-3.5 h-3.5" /> Edit as text
            </button>
            <button type="button" onClick={() => screen.unapply(find)} className="h-7 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default">
              <Undo2 className="w-3.5 h-3.5" /> Show the old text again
            </button>
          </>
        )}
      </div>
      {screen.note && <p className={`text-[11.5px] ${screen.note.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{screen.note.text}</p>}
    </div>
  );
};

/** The picture's place in a box it is fitted into whole (object-contain), in px. */
const fittedIn = (boxW: number, boxH: number, aspect: number) => {
  if (!(boxW > 0 && boxH > 0 && aspect > 0)) return { x: 0, y: 0, w: boxW, h: boxH };
  const w = Math.min(boxW, boxH * aspect);
  const h = w / aspect;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
};

type Side = 'move' | 'l' | 'r' | 't' | 'b' | 'tl' | 'tr' | 'bl' | 'br';
const HANDLES: { side: Side; cls: string; cursor: string }[] = [
  { side: 'tl', cls: '-left-[5px] -top-[5px]', cursor: 'nwse-resize' },
  { side: 'tr', cls: '-right-[5px] -top-[5px]', cursor: 'nesw-resize' },
  { side: 'bl', cls: '-left-[5px] -bottom-[5px]', cursor: 'nesw-resize' },
  { side: 'br', cls: '-right-[5px] -bottom-[5px]', cursor: 'nwse-resize' },
  { side: 'l', cls: '-left-[5px] top-[calc(50%-4px)]', cursor: 'ew-resize' },
  { side: 'r', cls: '-right-[5px] top-[calc(50%-4px)]', cursor: 'ew-resize' },
  { side: 't', cls: 'left-[calc(50%-4px)] -top-[5px]', cursor: 'ns-resize' },
  { side: 'b', cls: 'left-[calc(50%-4px)] -bottom-[5px]', cursor: 'ns-resize' },
];
const pct = (b: ShareBox): React.CSSProperties => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
const BOX_LOOK: Record<'applied' | 'ready' | 'empty' | 'unsure', { box: string; label: string; word: string }> = {
  applied: { box: 'border-indigo-300 bg-indigo-400/[0.06]', label: 'bg-indigo-950 text-indigo-200', word: 'replaced' },
  ready: { box: 'border-emerald-300 bg-emerald-400/[0.06]', label: 'bg-emerald-950 text-emerald-200', word: 'ready' },
  empty: { box: 'border-amber-300 bg-amber-300/[0.06]', label: 'bg-amber-950 text-amber-200', word: 'empty' },
  unsure: { box: 'border-slate-400 border-dashed', label: 'bg-slate-800 text-slate-300', word: 'not screen text?' },
};

/**
 * The Screen page on the picture: every find on screen at the playhead as a
 * box (green ready, amber empty, dashed when it may not be screen text at
 * all). A click picks it; the picked one's box and edges drag to set where
 * the new words go. While drawing, a box drawn on the picture is read.
 * Laid over the picture in its own shape (`aspect`), shares of the video.
 */
export const ScreenBoxes: React.FC<{ screen: ScreenText; clock: ReviewClock; aspect: number; reference?: boolean }> = ({ screen, clock, aspect, reference = false }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const picRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** A box being dragged (the picked one moved or sized, or a new one drawn), in shares, shown until let go. */
  const [drag, setDrag] = useState<{ id: string | null; box: ShareBox } | null>(null);
  const { drawing, setDrawing } = screen;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Esc puts the drawing away (before the window's own keys see it).
  useEffect(() => {
    if (!drawing) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setDrawing(false);
      setDrag(null);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [drawing, setDrawing]);

  const t = clock.currentTime;
  const pic = fittedIn(size.w, size.h, aspect);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = picRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const onScreen = screen.boxes && !clock.isPlaying ? screen.state.finds.filter((f) => !f.skipped && f.start <= t && t <= f.end) : [];
  const picked = screen.picked;

  /** Follows the pointer from `e` until let go: `next` makes the box from how far it went (shares). */
  const follow = (e: React.PointerEvent, id: string | null, next: (dx: number, dy: number, p: { x: number; y: number }) => ShareBox, done: (box: ShareBox) => void) => {
    e.preventDefault();
    e.stopPropagation();
    const from = at(e);
    let box: ShareBox | null = null;
    const move = (ev: PointerEvent) => {
      const p = at(ev);
      box = next(p.x - from.x, p.y - from.y, p);
      setDrag({ id, box });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDrag(null);
      if (box) done(box);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const startEdit = (e: React.PointerEvent, f: ScreenFind, side: Side) => {
    if (e.button !== 0) return;
    const b0 = boxOf(f);
    const min = 0.01;
    follow(
      e,
      f.id,
      (dx, dy) => {
        if (side === 'move') return { ...b0, x: Math.min(1 - b0.w, Math.max(0, b0.x + dx)), y: Math.min(1 - b0.h, Math.max(0, b0.y + dy)) };
        let x0 = b0.x;
        let y0 = b0.y;
        let x1 = b0.x + b0.w;
        let y1 = b0.y + b0.h;
        if (side.includes('l')) x0 = Math.min(x1 - min, Math.max(0, x0 + dx));
        if (side.includes('r')) x1 = Math.max(x0 + min, Math.min(1, x1 + dx));
        if (side.includes('t')) y0 = Math.min(y1 - min, Math.max(0, y0 + dy));
        if (side.includes('b')) y1 = Math.max(y0 + min, Math.min(1, y1 + dy));
        return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      },
      (box) => {
        // A click without a move is only a pick.
        if (Math.abs(box.x - b0.x) + Math.abs(box.y - b0.y) + Math.abs(box.w - b0.w) + Math.abs(box.h - b0.h) > 0.002) screen.place(f, box);
      }
    );
  };

  const startDraw = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p0 = at(e);
    follow(
      e,
      null,
      (_dx, _dy, p) => ({ x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) }),
      (box) => void screen.readSpot(box, clock.currentTime)
    );
  };

  if (!onScreen.length && !drawing && !screen.reading && !drag) return <div ref={rootRef} className="absolute inset-0 pointer-events-none" />;
  return (
    <div ref={rootRef} className="absolute inset-0 pointer-events-none z-10">
      <div ref={picRef} className="absolute" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }}>
        {onScreen.map((f) => {
          const on = picked?.id === f.id;
          const also = !on && screen.chosen.includes(f.id);
          const s = screen.stateOf(f);
          // On a reference nothing is replaced: a text is one to copy (green), or may not be text at all.
          const kind = unsureFind(f) && s !== 'applied' ? 'unsure' : reference ? 'ready' : s === 'skipped' ? 'empty' : s;
          const look = reference && kind === 'ready' ? { ...BOX_LOOK.ready, word: 'copy its animation' } : BOX_LOOK[kind];
          const b = drag && drag.id === f.id ? drag.box : boxOf(f);
          return (
            <div
              key={f.id}
              role="button"
              aria-label={`Screen text: ${f.text}`}
              title={on ? 'Drag to move where the new words go; drag an edge to size it' : 'Click to pick it; Ctrl click to pick several'}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                if (e.ctrlKey || e.metaKey || e.shiftKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  screen.choose(f, 'toggle', onScreen);
                  return;
                }
                if (!on) {
                  e.preventDefault();
                  e.stopPropagation();
                  screen.pick(f, { seek: false });
                  return;
                }
                startEdit(e, f, 'move');
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              className={`group/box absolute border-[1.5px] rounded-[2px] pointer-events-auto ${look.box} ${on ? 'z-20 border-2 cursor-move shadow-[0_0_0_9999px_rgba(0,0,0,0.25)]' : also ? 'border-2 cursor-pointer ring-2 ring-white/40' : 'cursor-pointer hover:border-2 hover:z-10'} ${drawing ? 'pointer-events-none' : ''}`}
              style={pct(b)}
            >
              <span className={`absolute left-[-1.5px] bottom-[calc(100%+3px)] max-w-[260px] truncate rounded px-1.5 py-px text-[10.5px] font-semibold leading-4 pointer-events-none ${look.label} ${on || !picked ? '' : 'hidden group-hover/box:block'}`}>
                {on ? `${f.text.replace(/\n/g, ' / ')} · ` : ''}
                {look.word}
              </span>
              {on &&
                HANDLES.map((h) => (
                  <span
                    key={h.side}
                    onPointerDown={(e) => startEdit(e, f, h.side)}
                    className={`absolute w-2 h-2 rounded-[2px] bg-white border border-slate-900 ${h.cls}`}
                    style={{ cursor: h.cursor }}
                  />
                ))}
            </div>
          );
        })}
        {screen.reading && (
          <div className="absolute border-[1.5px] border-dashed border-violet-300 bg-violet-400/10" style={pct(screen.reading)}>
            <span className="absolute left-[-1.5px] top-[calc(100%+4px)] rounded px-1.5 py-px text-[10.5px] font-semibold bg-violet-950 text-violet-200 flex items-center gap-1 whitespace-nowrap">
              <Loader2 className="w-3 h-3 animate-spin" /> Reading…
            </span>
          </div>
        )}
        {drawing && (
          <div onPointerDown={startDraw} onDoubleClick={(e) => e.stopPropagation()} className="absolute inset-0 pointer-events-auto cursor-crosshair">
            {drag && drag.id === null && <div className="absolute border-[1.5px] border-dashed border-violet-300 bg-violet-400/10" style={pct(drag.box)} />}
            <span className="absolute left-1/2 top-2 -translate-x-1/2 rounded-md bg-black/70 px-2 py-1 text-[11.5px] text-violet-100 whitespace-nowrap pointer-events-none">
              Draw a box round the words · Esc stops
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
