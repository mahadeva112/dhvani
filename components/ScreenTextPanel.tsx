import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Languages, Loader2, Palette, Play, Replace, ReplaceAll, ScanText, Square, Undo2, X, Orbit, Type, Eraser } from 'lucide-react';
import { InspectorCard, InspectorRow, Segmented } from './InspectorCard';
import { Select } from './Select';
import {
  clockText,
  coverFor,
  fillFromScript,
  gatherFinds,
  normalizeScreenText,
  replacementText,
  sameAs,
  textKey,
  type CoverKind,
  type FoundMotion,
  type ScreenFind,
  type ScreenTextState,
  type ScriptPair,
} from '../services/screenText';
import { openMeasurer, scanScreenText, translateScreenTexts, type Measurer } from '../services/screenTextScan';
import { loadCovers, type TextItem } from '../services/textOverlay';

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

export type ScreenText = ReturnType<typeof useScreenText>;

/** Everything the Screen page does, shared by its list and its Inspector. */
export const useScreenText = ({
  videoUrl,
  duration,
  aspect,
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
    onSave(s.finds.length || s.scannedTo ? s : null);
  };
  const patchFind = (id: string, patch: Partial<ScreenFind>) => save((s) => ({ ...s, finds: s.finds.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));

  const [pickedId, setPickedId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [measuring, setMeasuring] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [before, setBefore] = useState(false);
  const scanStop = useRef<AbortController | null>(null);
  const measureStop = useRef<AbortController | null>(null);
  const measurer = useRef<Promise<Measurer> | null>(null);
  const queue = useRef<string[]>([]);
  const measuringNow = useRef(false);

  const getMeasurer = () => (measurer.current ??= openMeasurer(videoUrl));
  useEffect(
    () => () => {
      scanStop.current?.abort();
      measureStop.current?.abort();
      measurer.current?.then((m) => m.close()).catch(() => undefined);
    },
    []
  );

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
          patchFind(id, { start: got.start, end: got.end, look: got.look, thumb, measured: true });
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
  /** Applied only while its text is still there (an Undo takes it away). */
  const stateOf = (f: ScreenFind): 'applied' | 'ready' | 'empty' | 'skipped' =>
    f.skipped ? 'skipped' : f.textId && textIds.has(f.textId) ? 'applied' : f.replace.trim() ? 'ready' : 'empty';

  /** Builds the texts that replace `finds` (fetching clean plates), then puts them all in at once: one Undo takes them back. */
  const apply = async (list: ScreenFind[]) => {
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
        if (was) item = { ...was, text: item.text, cover: item.cover, screen: item.screen };
        made.push(item);
        ids[f.id] = item.id;
      }
      await loadCovers(made);
      const byId = new Map(made.map((t) => [t.id, t]));
      const kept = textsRef.current.map((t) => byId.get(t.id) ?? t);
      const added = made.filter((t) => !textsRef.current.some((x) => x.id === t.id));
      onTextsChange([...kept, ...added].sort((a, b) => a.start - b.start));
      save((s) => ({ ...s, finds: s.finds.map((f) => (ids[f.id] ? { ...f, textId: ids[f.id], skipped: false } : f)) }));
      setNote({ ok: true, text: ready.length > 1 ? `Replaced ${ready.length} texts.` : 'Replaced.' });
    } catch (err) {
      setNote({ ok: false, text: `Could not replace: ${errorText(err)}` });
    } finally {
      setBusy(null);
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

  const pick = (f: ScreenFind | null) => {
    setPickedId(f?.id ?? null);
    if (f) onSeek(f.start + Math.min(0.6, (f.end - f.start) / 2));
  };

  return {
    state,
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
    apply,
    unapply,
    translate,
    patchFind,
    setStep: (step: number) => save((s) => ({ ...s, step })),
    setCover: (cover: CoverKind | 'auto') => save((s) => ({ ...s, cover })),
    /** The same words, all of them, said with this find's replacement. */
    sameWords: (f: ScreenFind) => {
      const same = sameAs(f, stateRef.current.finds);
      save((s) => ({ ...s, finds: s.finds.map((x) => (same.some((y) => y.id === x.id) ? { ...x, replace: f.replace, line: f.line } : x)) }));
      return same.map((x) => ({ ...x, replace: f.replace, line: f.line }));
    },
    pairs,
    duration,
  };
};

type Filter = 'all' | 'ready' | 'empty' | 'applied';

const Thumb: React.FC<{ src?: string; className?: string }> = ({ src, className = '' }) =>
  src ? <img src={src} alt="" className={`w-16 h-9 rounded object-cover bg-black shrink-0 ${className}`} /> : <span className={`w-16 h-9 rounded bg-slate-800/80 shrink-0 grid place-items-center ${className}`}><Loader2 className="w-3.5 h-3.5 text-slate-500 animate-spin" /></span>;

/** The Screen page's list: looking, what was found, and its replacement. */
export const ScreenTextPanel: React.FC<{ screen: ScreenText }> = ({ screen }) => {
  const { state, running, measuring, busy, note } = screen;
  const [filter, setFilter] = useState<Filter>('all');
  const counts = { all: 0, ready: 0, empty: 0, applied: 0 };
  for (const f of state.finds) {
    const s = screen.stateOf(f);
    if (s !== 'skipped') counts.all++;
    if (s === 'ready' || s === 'empty' || s === 'applied') counts[s]++;
  }
  const shown = state.finds.filter((f) => {
    const s = screen.stateOf(f);
    return filter === 'all' ? s !== 'skipped' : s === filter;
  });
  const ready = state.finds.filter((f) => screen.stateOf(f) === 'ready');
  const empty = state.finds.filter((f) => screen.stateOf(f) === 'empty');
  const share = screen.duration ? Math.min(1, state.scannedTo / screen.duration) : 0;
  const neverLooked = !state.finds.length && !state.scannedTo && !running;
  // About a second of looking per 15 s of video at one frame a second, as measured on a laptop.
  const minutes = Math.max(1, Math.round((screen.duration / state.step / 15 / 60) * 1.2));

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <ScanText className="w-4 h-4 text-fuchsia-300 shrink-0" />
        <span className="text-[13px] font-semibold">Screen text</span>
        {state.finds.length > 0 && <span className="h-5 px-2 rounded-full bg-indigo-500/15 text-indigo-200 text-[11px] leading-5 tabular-nums">{counts.all} found</span>}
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
      </div>

      {neverLooked ? (
        <div className="rounded-xl border border-edge p-3 flex flex-col gap-3 text-[12px]">
          <p className="text-slate-400 leading-relaxed">Finds English words burned into the video (titles, lower thirds, subtitles) and puts your translation in their place. Logos and words on filmed things are left alone.</p>
          <InspectorRow label="Look every">
            <Segmented value={state.step === 0.5 ? 'half' : 'one'} options={[['one', '1 s'], ['half', '0.5 s']]} onChange={(v) => screen.setStep(v === 'half' ? 0.5 : 1)} label="How often to look" />
          </InspectorRow>
          <InspectorRow label="Hide old text">
            <Segmented value={state.cover} options={[['auto', 'Auto'], ['band', 'Band'], ['plate', 'Clean plate']]} onChange={(v) => screen.setCover(v)} label="How old text is hidden" />
          </InspectorRow>
          <p className="text-[11.5px] text-slate-500 leading-relaxed">
            Replaced with: your script's lines only. A text not in the script stays empty until you type it or press Translate.
            <br />
            {clockText(screen.duration)} video: about {minutes} min. You can keep working; what is found shows as it is found.
          </p>
          <button type="button" onClick={() => void screen.find()} className="self-start h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12.5px] font-semibold text-white flex items-center gap-1.5 cursor-default">
            <ScanText className="w-3.5 h-3.5" /> Find screen text
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5 text-[11.5px] text-slate-400">
          <div className="flex items-center gap-2">
            {running ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />
                <span>
                  Looking… <span className="font-mono tabular-nums">{clockText(state.scannedTo)} / {clockText(screen.duration)}</span>
                </span>
                <span className="flex-1" />
                <button type="button" onClick={screen.stopFinding} className="h-6 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default">
                  <Square className="w-3 h-3" /> Stop
                </button>
              </>
            ) : (
              <>
                <span>{state.done ? 'Looked at the whole video.' : `Looked up to ${clockText(state.scannedTo)}.`}</span>
                {measuring > 0 && <span className="text-slate-500">Measuring {measuring}…</span>}
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => void screen.find()}
                  title={state.done ? 'Look across the whole video again: texts found already stay as they are' : 'Carry on from where it stopped'}
                  className="h-6 px-2 rounded-md text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1 cursor-default"
                >
                  <ScanText className="w-3 h-3" /> {state.done ? 'Look again' : 'Carry on'}
                </button>
              </>
            )}
          </div>
          {(running || !state.done) && (
            <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-violet-500 transition-[width]" style={{ width: `${share * 100}%` }} />
            </div>
          )}
        </div>
      )}

      {note && <p className={`text-[11.5px] ${note.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{note.text}</p>}

      {state.finds.length > 0 && (
        <>
          <div className="flex items-center gap-2 flex-wrap">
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
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={!ready.length || Boolean(busy)}
              onClick={() => void screen.apply(ready)}
              title="Put every replacement that has words in at once (one Undo takes them all back)"
              className="h-7 px-2.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:hover:bg-violet-600 text-[12px] font-semibold text-white flex items-center gap-1.5 cursor-default"
            >
              <ReplaceAll className="w-3.5 h-3.5" /> Apply all ready ({ready.length})
            </button>
            {empty.length > 0 && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void screen.translate(empty)}
                title="Translate the texts your script does not have (only these, only now)"
                className="h-7 px-2.5 rounded-lg border border-edge text-[12px] text-slate-200 hover:text-white hover:bg-white/5 disabled:opacity-40 flex items-center gap-1.5 cursor-default"
              >
                <Languages className="w-3.5 h-3.5" /> Translate empty ({empty.length})
              </button>
            )}
            {busy && (
              <span className="text-[11.5px] text-slate-400 flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" /> {busy}
              </span>
            )}
          </div>
          <div role="listbox" aria-label="Screen text found" className="flex-1 min-h-0 overflow-y-auto custom-scrollbar -mx-3 border-t border-edge">
            {shown.map((f) => {
              const s = screen.stateOf(f);
              const on = screen.picked?.id === f.id;
              const same = sameAs(f, state.finds).length;
              return (
                <div
                  key={f.id}
                  role="option"
                  aria-selected={on}
                  tabIndex={0}
                  onClick={() => screen.pick(f)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') screen.pick(f);
                  }}
                  className={`grid grid-cols-[64px_1fr] gap-2.5 px-3 py-2 border-b border-white/[0.04] cursor-default ${on ? 'bg-indigo-500/10 shadow-[inset_2px_0_0_#6366f1]' : 'hover:bg-white/[0.03]'}`}
                >
                  <Thumb src={f.thumb} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 font-mono tabular-nums">
                      {clockText(f.start)} – {clockText(f.end)}
                      {same > 1 && <span className="font-sans px-1.5 rounded-full bg-indigo-500/15 text-indigo-200">×{same} same</span>}
                      {s === 'applied' && <Check className="w-3 h-3 text-emerald-400" aria-label="Replaced" />}
                    </div>
                    <div className="text-[12px] text-slate-300 truncate" title={f.text}>{f.text.replace(/\n/g, ' / ')}</div>
                    {f.replace.trim() ? (
                      <div className="text-[12.5px] text-slate-50 truncate" title={f.replace}>{f.replace.replace(/\n/g, ' / ')}</div>
                    ) : (
                      <div className="text-[11.5px] text-amber-300">Not in your script · type or translate</div>
                    )}
                  </div>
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
        <textarea
          value={find.replace}
          onChange={(e) => screen.patchFind(find.id, { replace: e.target.value, line: undefined })}
          rows={Math.max(2, find.replace.split('\n').length)}
          placeholder="Type what it should say, or pick a script line"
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
          <p className="text-[11.5px] text-slate-500 flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" /> Measuring how it comes in and goes…
          </p>
        )}
      </InspectorCard>

      {look && (
        <InspectorCard icon={Palette} title="Look (matched)">
          <InspectorRow label="Text">
            <input type="color" value={look.textColor} onChange={(e) => setColor('textColor', e.target.value)} aria-label="Text colour" className="w-8 h-6 rounded border border-edge bg-transparent cursor-default" />
          </InspectorRow>
          <InspectorRow label="Band">
            <input type="color" value={look.bandColor} onChange={(e) => setColor('bandColor', e.target.value)} aria-label="Band colour" className="w-8 h-6 rounded border border-edge bg-transparent cursor-default" />
          </InspectorRow>
        </InspectorCard>
      )}

      <InspectorCard icon={Eraser} title="Hide old text">
        <Segmented<CoverKind> value={cover} options={[['band', 'Band'], ['plate', 'Clean plate']]} onChange={(v) => screen.patchFind(find.id, { cover: v })} label="How old text is hidden" />
        <p className="text-[11px] text-slate-500 leading-relaxed">
          {cover === 'band' ? 'A band of the colour behind the words.' : 'The picture from just before the text showed: best on a still shot.'}
          {!find.cover && look?.cover ? ' Picked by what was measured: the text ' + (look.cover === 'band' ? 'sits on a flat colour.' : 'sits on a textured shot.') : ''}
          {s === 'applied' && find.cover && ' Press Apply again to use it.'}
        </p>
      </InspectorCard>

      <div className="flex items-center gap-1.5 flex-wrap">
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
        <button
          type="button"
          disabled={!find.replace.trim() || Boolean(screen.busy)}
          onClick={() => void screen.apply([find])}
          className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:hover:bg-violet-600 text-[12.5px] font-semibold text-white flex items-center gap-1.5 cursor-default"
        >
          <Check className="w-3.5 h-3.5" /> {s === 'applied' ? 'Apply again' : 'Apply'}
        </button>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap text-[11.5px]">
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
        <button
          type="button"
          onClick={() => screen.patchFind(find.id, { skipped: !find.skipped })}
          title={find.skipped ? 'List it again' : 'Leave it as it is and hide it from the list'}
          className="h-7 px-2 rounded-md text-slate-400 hover:text-white hover:bg-white/5 cursor-default"
        >
          {find.skipped ? 'List it again' : 'Leave it'}
        </button>
      </div>
      {screen.note && <p className={`text-[11.5px] ${screen.note.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{screen.note.text}</p>}
    </div>
  );
};
