import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Columns2, Download, Eye, EyeOff, Loader2, Pause, Play, Repeat, RotateCcw, ScanSearch, Spline, SquareDashedMousePointer, StepBack, StepForward, X } from 'lucide-react';
import { StableLabel } from './StableLabel';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle, Segmented } from './InspectorCard';
import { ColorPicker } from './ColorPicker';
import { PopupMenu } from './VideoInsertLane';
import { Select } from './Select';
import { DEFAULT_LANGUAGES } from './ProHeader';
import { languageName } from './CopyAnimationCard';
import { PhoneticTextarea } from './review/PhoneticTextarea';
import type { ScreenSource, ScreenText } from './ScreenTextPanel';
import { clockText, type ScreenFind, type ShareBox } from '../services/screenText';
import { translateScreenTexts } from '../services/screenTextScan';
import { keepable, openGraphicScanner, type ScanSpot } from '../services/graphicScan';
import {
  READY_MOTIONS, animationsIn, colourOf, compSize, graphicComp, likenessOf, moveIn, placeGraphic, placedOf, poseOf, readyLangs, restOf, seconds, spanOf, wordsOf,
  type CopyPart, type Curve, type Graphic, type PartEdit, type PartKind, type ReadyMotion,
} from '../services/graphicCopy';
import { compReady, drawCompItem } from '../services/comp/item';
import { bezierEase } from '../services/comp/value';
import type { Comp } from '../services/comp/model';
import { facesFor } from '../services/fontKinds';
import type { TextItem } from '../services/textOverlay';

/*
 * Copy animation (the full mock, 2026-12-22): a reference's whole graphic —
 * its words, bars, lines, discs, rings and logo — as layers with a clear
 * background, moving as they do there, in the user's words. The list sits in
 * the Library, the picked layer in the Inspector, and the reference beside the
 * copy in the viewer. What is on the timeline follows every change.
 */

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isStop = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';
const KINDS: [PartKind, string][] = [
  ['text', 'Texts'],
  ['shape', 'Shapes and lines'],
  ['picture', 'Pictures and logos'],
  ['effect', 'Effects'],
];
const HOW: Record<CopyPart['form'], string> = {
  text: 'Text, drawn again',
  rect: 'Shape, drawn again',
  ellipse: 'Shape, drawn again',
  ring: 'Line, drawn again',
  frame: 'Line, drawn again',
  picture: 'Cut out of the video',
  sparks: 'Made again: alike, not the same',
};

export type CopyView = 'side' | 'wipe' | 'diff' | 'yours';

/** Everything the panel, the Inspector and the viewer share: the animations found, the one open, its picked layer, and what changing it does. */
export const useCopyGraphic = ({
  screen,
  refName,
  active,
  dubLanguage,
  texts,
  onTextsChange,
  playhead,
  length,
}: {
  screen: ScreenText;
  /** The reference's file name; null when it is this video. */
  refName: string | null;
  /** The page is open. */
  active: boolean;
  dubLanguage: string;
  texts: TextItem[];
  onTextsChange: (texts: TextItem[]) => void;
  playhead: number;
  length: number;
}) => {
  const saved = useMemo(() => screen.state.graphics ?? [], [screen.state.graphics]);
  const [subtitles, setSubtitles] = useState(false);
  const finds = useMemo(
    () => screen.state.finds.filter((f) => !f.skipped && f.text.trim() && f.measured && (subtitles || screen.groupOf(f) !== 'srt')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screen.state.finds, subtitles]
  );
  const spots = useMemo<ScanSpot[]>(() => animationsIn<ScreenFind>(finds), [finds]);
  /** The list: each animation the texts tell of, and any taken apart by hand. */
  const list = useMemo(() => {
    const out: { key: string; name: string; start: number; spot: ScanSpot | null; graphic: Graphic | null }[] = spots.map((s) => {
      const graphic = saved.find((g) => s.finds.some((f) => f.id === g.spot || g.parts.some((p) => p.find === f.id))) ?? null;
      return { key: graphic?.id ?? s.finds[0].id, name: s.name, start: s.start, spot: s, graphic };
    });
    for (const g of saved) if (!out.some((o) => o.graphic?.id === g.id)) out.push({ key: g.id, name: g.name, start: g.start, spot: null, graphic: g });
    return out.sort((a, b) => a.start - b.start);
  }, [spots, saved]);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const entry = list.find((e) => e.key === openKey) ?? list[0] ?? null;

  // A change shows at once and is kept (with the timeline's copies) a moment after the last one, so a slider is one step to undo.
  const [draft, setDraft] = useState<Graphic | null>(null);
  const graphic = draft && draft.id === entry?.graphic?.id ? draft : (entry?.graphic ?? null);
  const live = useRef({ texts, graphic, draft, onTextsChange, playhead, length, refName });
  live.current = { texts, graphic, draft, onTextsChange, playhead, length, refName };
  const timer = useRef<number | null>(null);
  const keep = useCallback(
    (g: Graphic) => {
      const now = live.current;
      screen.setGraphics((was) => (was.some((x) => x.id === g.id) ? was.map((x) => (x.id === g.id ? g : x)) : [...was, g]));
      const here = placedOf(now.texts, g).filter((t) => !t.copy?.own);
      if (!here.length) return;
      const langs = [...new Set(here.map((t) => t.copy!.lane))];
      const { texts: next } = placeGraphic(now.texts, g, langs, { at: here[0].start, limit: now.length, split: Boolean(g.split), ...(now.refName ? { ref: now.refName } : {}) });
      now.onTextsChange(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [screen.setGraphics]
  );
  const keepRef = useRef(keep);
  keepRef.current = keep;
  const flush = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const d = live.current.draft;
    if (d) keepRef.current(d);
    setDraft(null);
  }, []);
  const change = useCallback((next: (g: Graphic) => Graphic) => {
    const g = live.current.graphic;
    if (!g) return;
    const made = next(g);
    live.current = { ...live.current, graphic: made, draft: made };
    setDraft(made);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flush(), 320);
  }, [flush]);
  // Leaving the page or the animation keeps what was being changed.
  useEffect(() => () => flush(), [flush, entry?.key]);

  const [partId, setPartId] = useState<string | null>(null);
  const part = graphic?.parts.find((p) => p.id === partId) ?? graphic?.parts.find((p) => p.kind === 'text') ?? graphic?.parts[0] ?? null;
  const editPart = useCallback((id: string, patch: Partial<PartEdit>) => change((g) => ({ ...g, parts: g.parts.map((p) => (p.id === id ? { ...p, edit: tidy({ ...p.edit, ...patch }) } : p)) })), [change]);

  /* ---- taking apart ---- */
  const [scan, setScan] = useState<{ share: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const scanner = useRef<{ url: string; open: ReturnType<typeof openGraphicScanner> } | null>(null);
  const stop = useRef<AbortController | null>(null);
  const failed = useRef(new Set<string>());
  useEffect(
    () => () => {
      stop.current?.abort();
      void scanner.current?.open.then((s) => s.close()).catch(() => undefined);
      scanner.current = null;
      failed.current.clear();
    },
    [screen.videoUrl]
  );
  const takeApart = useCallback(
    async (spot: ScanSpot, opts: { drawn?: ShareBox[]; known?: Graphic } = {}) => {
      if (!screen.videoUrl) return;
      flush();
      stop.current?.abort();
      const mine = (stop.current = new AbortController());
      setScan({ share: 0 });
      setError(null);
      setNote(null);
      try {
        if (scanner.current?.url !== screen.videoUrl) scanner.current = { url: screen.videoUrl, open: openGraphicScanner(screen.videoUrl) };
        const s = await scanner.current!.open;
        const got = await s.scan(spot, { signal: mine.signal, onProgress: (share) => setScan({ share }), ...opts });
        const g: Graphic = { ...got, spot: opts.known?.spot ?? spot.finds[0]?.id };
        screen.setGraphics((was) => (was.some((x) => x.id === g.id) ? was.map((x) => (x.id === g.id ? g : x)) : [...was.filter((x) => !g.spot || x.spot !== g.spot), g]));
        setOpenKey(g.id);
        setPartId(opts.known ? (g.parts[g.parts.length - 1]?.id ?? null) : null);
        if (opts.known) setNote(`Added ${g.parts.slice(opts.known.parts.length).map((p) => p.name).join(', ')}.`);
      } catch (err) {
        if (isStop(err)) return;
        if (spot.finds[0]) failed.current.add(spot.finds[0].id);
        setError(errorText(err));
      } finally {
        if (stop.current === mine) {
          stop.current = null;
          setScan(null);
        }
      }
    },
    [flush, screen]
  );
  // The animation picked is taken apart by itself, once its texts are measured.
  const waiting = active && entry && !entry.graphic && entry.spot && !scan && !screen.running && !screen.measuring && !failed.current.has(entry.spot.finds[0].id) ? entry.spot : null;
  useEffect(() => {
    if (waiting) void takeApart(waiting);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting?.finds[0].id]);

  const spotOf = (g: Graphic): ScanSpot => ({ name: g.name, start: g.start, end: g.end, finds: screen.state.finds.filter((f) => g.parts.some((p) => p.find === f.id)) });
  /** A spot the user drew round on the reference: whatever comes in there is a layer too. */
  const addArea = (box: ShareBox) => {
    setDrawing(false);
    if (box.w < 0.008 || box.h < 0.008) return;
    if (graphic) void takeApart(spotOf(graphic), { drawn: [box], known: graphic });
  };
  /** An animation with no words: taken apart from the moment the reference shows. */
  const atMoment = (t: number) => {
    // Words are up then: that animation is the one meant, words and all.
    const there = list.find((e) => (e.spot ? e.spot.start <= t && t <= e.spot.end : e.graphic && e.graphic.start <= t && t <= e.graphic.end));
    if (there) {
      flush();
      setOpenKey(there.key);
      if (!there.graphic && there.spot) {
        failed.current.clear();
        void takeApart(there.spot);
      }
      return;
    }
    void takeApart({ name: 'Animation', finds: [], start: Math.max(0, t - 1.2), end: t + 1.2, wide: true });
  };

  /* ---- the words ---- */
  const langs = graphic ? (Object.keys(graphic.words).length ? Object.keys(graphic.words) : [dubLanguage]) : [];
  const [langKey, setLang] = useState('');
  const lang = langs.includes(langKey) ? langKey : (langs[0] ?? dubLanguage);
  const setWords = (l: string, id: string, text: string, auto = false) =>
    change((g) => ({ ...g, words: { ...g.words, [l]: { ...g.words[l], [id]: text } }, auto: { ...g.auto, [l]: { ...g.auto?.[l], [id]: auto } } }));
  const [translating, setTranslating] = useState<string | null>(null);
  /** Translates this language's texts, only when asked. */
  const automatic = async (l: string) => {
    const g = live.current.graphic;
    if (!g) return;
    const parts = g.parts.filter((p) => p.kind === 'text');
    setTranslating(l);
    setError(null);
    try {
      const out = await translateScreenTexts(parts.map((p) => p.text ?? ''), l);
      change((now) => ({
        ...now,
        words: { ...now.words, [l]: { ...now.words[l], ...Object.fromEntries(parts.map((p, i) => [p.id, out[i] ?? ''])) } },
        auto: { ...now.auto, [l]: { ...now.auto?.[l], ...Object.fromEntries(parts.map((p) => [p.id, true])) } },
      }));
    } catch (err) {
      setError(`Could not translate: ${errorText(err)}`);
    } finally {
      setTranslating(null);
    }
  };

  /* ---- on the timeline ---- */
  const placed = graphic ? placedOf(texts, graphic) : [];
  const ready = graphic ? readyLangs(graphic, langs) : [];
  const put = () => {
    if (!graphic || !ready.length) return;
    flush();
    const at = Math.max(0, Math.min(playhead, Math.max(0, length - 0.3)));
    const { texts: next } = placeGraphic(live.current.texts, graphic, ready, { at, limit: length, split: Boolean(graphic.split), ...(refName ? { ref: refName } : {}) });
    onTextsChange(next);
    setNote(`On the timeline in ${ready.map(languageName).join(' and ')}, with a clear background.`);
  };
  const setSplit = (split: boolean) => change((g) => ({ ...g, split }));

  const [drawing, setDrawing] = useState(false);
  const [view, setView] = useState<CopyView>('side');
  const [tab, setTab] = useState<'words' | 'motion' | 'look'>('words');
  return {
    screen, refName, list, entry, open: (key: string) => { flush(); setOpenKey(key); setPartId(null); setError(null); setNote(null); }, graphic, change, part, pick: setPartId, editPart,
    scan, stopScan: () => stop.current?.abort(), error, note, setNote, takeApart, again: () => { if (entry?.spot) { failed.current.clear(); void takeApart(entry.spot); } else if (graphic) void takeApart(spotOf(graphic)); },
    addArea, atMoment, langs, lang, setLang, setWords, automatic, translating, placed, ready, put, setSplit, drawing, setDrawing, view, setView, tab, setTab, subtitles, setSubtitles,
  };
};
export type CopyGraphicState = ReturnType<typeof useCopyGraphic>;

/** An edit with what is as the reference left out, so a layer is changed only where it is. */
const tidy = (e: PartEdit): PartEdit => {
  const plain: Partial<Record<keyof PartEdit, unknown>> = { off: false, hidden: false, motion: 'exact', noIn: false, noOut: false, speed: 1, shift: 0, dx: 0, dy: 0, size: 1, follow: false };
  return Object.fromEntries(Object.entries(e).filter(([k, v]) => v !== undefined && v !== plain[k as keyof PartEdit])) as PartEdit;
};

/** A layer on its own, small, on a checked ground. */
const PartThumb: React.FC<{ graphic: Graphic; part: CopyPart }> = ({ graphic, part }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    const comp = graphicComp({ ...graphic, parts: [{ ...part, edit: {} }] }, null);
    void compReady(comp).then(() => {
      const ctx = ref.current?.getContext('2d');
      if (gone || !ctx) return;
      const { w, h } = comp;
      const b = part.box;
      const across = Math.max(b.w * w * 1.15, b.h * h * 2.1, 60);
      const k = 96 / across;
      ctx.clearRect(0, 0, 96, 54);
      ctx.save();
      ctx.translate(48 - (b.x + b.w / 2) * w * k, 27 - (b.y + b.h / 2) * h * k);
      drawCompItem(ctx, comp, w * k, h * k, ((part.from + part.to) / 2) * 1000, 0.5, 0.5, 1, new Set());
      ctx.restore();
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphic.id, part.id]);
  return <canvas ref={ref} width={96} height={54} aria-hidden="true" className="w-12 h-[27px] rounded-[3px] shrink-0" style={{ background: CHECKS }} />;
};
const CHECKS = 'repeating-conic-gradient(#2f3238 0 25%, #212328 0 50%) 0 0 / 8px 8px';

const Tick: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button type="button" role="checkbox" aria-checked={on} aria-label={label} title={label} onClick={() => onChange(!on)} className={`w-[15px] h-[15px] rounded-[3px] border grid place-items-center shrink-0 cursor-default ${on ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-500'}`}>
    {on && <Check className="w-3 h-3" strokeWidth={3} />}
  </button>
);

const smallButton = 'h-6 px-2 rounded-md text-[11.5px] text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap cursor-default';

/** The Library's page: the reference, its animations, and the layers of the one open. */
export const CopyGraphicPanel: React.FC<{ copy: CopyGraphicState; source: ScreenSource; refTime: () => number; onOpenInMotion: (id: string) => void; children?: React.ReactNode }> = ({ copy, source, refTime, onOpenInMotion, children }) => {
  const { screen, graphic, entry, scan, list } = copy;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const looked = screen.state.done || screen.state.finds.length > 0 || list.length > 0;
  const looking = screen.running || screen.measuring > 0;
  const on = graphic?.parts.filter((p) => !p.edit.off) ?? [];
  const colours = graphic ? [...new Set(graphic.parts.filter((p) => p.form !== 'picture').map((p) => p.color))].slice(0, 6) : [];
  const save = async (format: 'mov' | 'webm') => {
    if (!graphic) return;
    setSaving('Making it…');
    try {
      const { exportMotion } = await import('../services/comp/export');
      const text = await exportMotion({ ...graphicComp(graphic, copy.ready[0] ?? copy.lang), name: `${graphic.name} ${copy.lang}` }, format, setSaving, new AbortController().signal);
      copy.setNote(String(text || 'Saved.'));
    } catch (err) {
      copy.setNote(`Could not save it: ${errorText(err)}`);
    } finally {
      setSaving(null);
    }
  };
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar text-[12px]">
        <div className="px-3 py-2 flex flex-col gap-1.5 border-b border-edge">
          <InspectorRow label="Reference">
            <Select value={source.value} onChange={source.onChange} size="sm" ariaLabel="Which video to copy from" className="flex-1 min-w-0" options={source.options} />
          </InspectorRow>
          {source.options.length < 2 && <p className="text-[11px] text-slate-500">To copy from another video, bring it into Media first. It is only looked at: never on the timeline nor in the MP4.</p>}
          {/* Always there: it came with the first find and went when the search was stopped, and the buttons under it with it */}
            <InspectorRow label="Animation">
              <Select
                disabled={list.length === 0}
                placeholder={looking ? '…' : 'None found yet'}
                value={entry?.key ?? ''}
                onChange={copy.open}
                size="sm"
                ariaLabel="Which animation"
                className="flex-1 min-w-0"
                options={list.map((e, i) => ({ value: e.key, label: `${i + 1} of ${list.length} · ${e.name}`, description: e.spot?.finds.map((f) => f.text.replace(/\n/g, ' ')).join(' / ').slice(0, 60) }))}
              />
            </InspectorRow>
          <div className="flex items-center gap-1 flex-wrap">
            {looking ? (
              <>
                <span className="flex items-center gap-1.5 text-slate-300"><Loader2 className="w-3.5 h-3.5 animate-spin" /> {screen.running ? `Looking for animations… ${clockText(screen.state.scannedTo)}` : `Measuring ${screen.measuring}…`}</span>
                <span className="flex-1" />
                {screen.running && <button type="button" className={smallButton} onClick={screen.stopFinding}>Stop</button>}
              </>
            ) : (
              <>
                <button type="button" onClick={() => void screen.find()} disabled={!screen.videoUrl || Boolean(scan)} title="Reads the words in the video to find its titles and lower thirds" className={looked ? smallButton : 'h-8 px-3 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-default'}>
                  <ScanSearch className="w-3.5 h-3.5" /> {looked ? 'Look again' : 'Look for animations'}
                </button>
                <button type="button" onClick={() => copy.atMoment(refTime())} disabled={!screen.videoUrl || Boolean(scan) || !screen.state.done} title={screen.state.done ? 'For an animation with no words: go to where it is all there, then press this' : 'Look for animations first. This is for one with no words in it'} className={smallButton}>
                  Take apart this moment
                </button>
                {graphic && copy.view === 'yours' && (
                  <button type="button" onClick={() => copy.setView('side')} title="The reference and yours side by side again" className={`${smallButton} text-indigo-200`}>
                    <Columns2 className="w-3.5 h-3.5" /> Compare
                  </button>
                )}
              </>
            )}
          </div>
          {screen.note && !screen.note.ok && <p role="alert" className="text-[11px] text-rose-300">{screen.note.text}</p>}
          {screen.state.done && !list.length && !looking && <p className="text-[11px] text-slate-400">No titles were found in it. Go to where the animation is all there and press Take apart this moment.</p>}
        </div>

        {scan && (
          <div role="status" className="px-3 py-3 flex flex-col gap-2 border-b border-edge">
            <span className="flex items-center gap-2 text-slate-200">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Watching it frame by frame… <span className="font-mono tabular-nums">{Math.round(scan.share * 100)}%</span>
              <span className="flex-1" />
              <button type="button" className={smallButton} onClick={copy.stopScan}>Stop</button>
            </span>
            <span className="h-1 rounded-full bg-slate-700 overflow-hidden"><span className="block h-full bg-indigo-400" style={{ width: `${scan.share * 100}%` }} /></span>
            <span className="text-[11px] text-slate-500">On this computer: words, shapes and pictures are told from the video behind them.</span>
          </div>
        )}
        {copy.error && !scan && (
          <div role="alert" className="px-3 py-2 text-[11.5px] text-rose-300 border-b border-edge flex items-start gap-2">
            <span className="flex-1">{copy.error}</span>
            {entry && !graphic && <button type="button" className={smallButton} onClick={copy.again}>Try again</button>}
          </div>
        )}

        {graphic && !scan && (
          <>
            <div className="h-9 pl-3 pr-1.5 flex items-center gap-2">
              <Tick on={on.length === graphic.parts.length} label="Copy all of them, or none" onChange={(all) => copy.change((g) => ({ ...g, parts: g.parts.map((p) => ({ ...p, edit: tidy({ ...p.edit, off: !all }) })) }))} />
              <span className="flex-1 text-slate-200 whitespace-nowrap">Copy {on.length} of {graphic.parts.length}</span>
              <button type="button" aria-pressed={copy.drawing} onClick={() => { copy.setView('side'); copy.setDrawing(!copy.drawing); }} title="Something missed? Draw a box round it on the reference" className={`${smallButton} ${copy.drawing ? 'bg-indigo-500/20 text-indigo-100' : ''}`}>
                <SquareDashedMousePointer className="w-3.5 h-3.5" /> Add by box
              </button>
            </div>
            {KINDS.map(([kind, title]) => {
              const parts = graphic.parts.filter((p) => p.kind === kind);
              if (!parts.length) return null;
              return (
                <section key={kind} aria-label={title}>
                  <div className="h-6 px-3 flex items-center text-[11px] text-slate-500 bg-[#131417]">{title}</div>
                  {parts.map((p) => {
                    const alike = likenessOf(p);
                    const picked = copy.part?.id === p.id;
                    return (
                      <div key={p.id} className={`h-10 pl-3 pr-2 flex items-center gap-2 border-b border-[#1c1e22] ${picked ? 'bg-indigo-500/15' : 'hover:bg-white/[0.03]'}`}>
                        <Tick on={!p.edit.off} label={`Copy ${p.name}`} onChange={(v) => copy.editPart(p.id, { off: !v })} />
                        <span className={p.edit.off ? 'opacity-40' : ''}><PartThumb graphic={graphic} part={p} /></span>
                        <button type="button" onClick={() => copy.pick(p.id)} aria-pressed={picked} className={`flex-1 min-w-0 h-full text-left cursor-default ${p.edit.off ? 'opacity-40' : ''}`}>
                          <span className="block truncate text-slate-100">{p.name}</span>
                          <span className="block truncate text-[10.5px] text-slate-500">{p.kind === 'text' ? p.text?.replace(/\n/g, ' / ') : HOW[p.form]}</span>
                        </button>
                        {!p.edit.off && (
                          <span title="How alike it moves, measured frame by frame" className={`font-mono tabular-nums text-[11px] ${alike >= 85 ? 'text-emerald-400' : 'text-amber-300'}`}>
                            {alike}%
                          </span>
                        )}
                      </div>
                    );
                  })}
                </section>
              );
            })}
            <div className="px-3 py-2 flex flex-col gap-1.5">
              <InspectorRow label="Put as">
                <Segmented<'one' | 'own'> value={graphic.split ? 'own' : 'one'} options={[['one', 'One clip'], ['own', 'Own tracks']]} onChange={(v) => copy.setSplit(v === 'own')} label="One clip of every layer, or a track for each" />
              </InspectorRow>
              {children}
              {colours.length > 0 && (
                <InspectorRow label="Colours in it">
                  <span className="flex items-center gap-1.5">
                    {colours.map((c) => (
                      <ColorPicker key={c} value={graphic.colors?.[c] ?? c} onChange={(to) => copy.change((g) => ({ ...g, colors: { ...g.colors, [c]: to } }))} label={`${c} everywhere it is used`} />
                    ))}
                    {Object.keys(graphic.colors ?? {}).length > 0 && (
                      <button type="button" onClick={() => copy.change((g) => ({ ...g, colors: undefined }))} title="The reference's colours" aria-label="The reference's colours" className="text-slate-400 hover:text-white cursor-default"><RotateCcw className="w-3 h-3" /></button>
                    )}
                  </span>
                </InspectorRow>
              )}
              <InspectorRow label="The reference's subtitles">
                <InspectorToggle on={copy.subtitles} onChange={copy.setSubtitles} label="List the reference's own subtitles too" />
              </InspectorRow>
              <button type="button" onClick={copy.again} className={`${smallButton} self-start -ml-2`} title="Watch it again from the start: your changes to its layers go">Watch it again</button>
            </div>
          </>
        )}
      </div>
      {graphic && !scan && (
        <div className="shrink-0 border-t border-black/70 px-3 py-2.5 flex flex-col gap-2 text-[12px]">
          {copy.note && <p role="status" className="text-[11px] text-emerald-300">{copy.note}</p>}
          {saving && <p role="status" className="text-[11px] text-slate-300 flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" /> {saving}</p>}
          {!copy.ready.length && <p className="text-[11px] text-amber-300">Give its words first: Inspector, Words.</p>}
          {copy.placed.some((t) => t.copy?.own) && <p className="text-[11px] text-slate-400">Changed in Motion: changes here leave it alone. Put it again to start over from here.</p>}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!copy.ready.length || !on.length}
              onClick={copy.put}
              title={copy.placed.length ? 'It is on the timeline and follows your changes. Press to put it there again, in every language with words' : 'A new track at the playhead, with a clear background'}
              className="flex-1 h-8 rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white font-semibold whitespace-nowrap cursor-default"
            >
              {copy.placed.length ? 'On the timeline · update' : 'Put at the playhead'}
            </button>
            <button type="button" aria-label="Save it" title="Save it with a clear background, or open it in Motion" disabled={Boolean(saving)} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.right - 250, y: b.top - 118 }); }} className="w-8 h-8 rounded-md border border-edge text-slate-200 hover:bg-white/5 disabled:opacity-40 grid place-items-center cursor-default">
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
      {menu && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          title="Save it"
          label="Save the copy"
          onClose={() => setMenu(null)}
          groups={[
            [
              { label: 'ProRes 4444 .mov, clear background', on: () => void save('mov') },
              { label: 'WebM, clear background', on: () => void save('webm') },
            ],
            [{ label: 'Open in Motion', on: () => copy.placed[0] && onOpenInMotion(copy.placed[0].id), disabled: !copy.placed.length }],
          ]}
        />
      )}
    </>
  );
};

/** The way in's curve against the reference's: two handles to bend it by. */
const CurveCard: React.FC<{ part: CopyPart; onChange: (curve: Curve | undefined) => void }> = ({ part, onChange }) => {
  const svg = useRef<SVGSVGElement>(null);
  const own = part.in?.curve ?? null;
  const now: Curve = part.edit.curve ?? moveIn(part)?.curve ?? own ?? [0.25, 0.1, 0.25, 1];
  const X = (v: number) => 16 + v * 208;
  const Y = (v: number) => 88 - v * 62;
  const line = (e: Curve) => Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${X(i / 40).toFixed(1)} ${Y(bezierEase(e, i / 40)).toFixed(1)}`).join('');
  const drag = (n: 0 | 2) => (e: React.PointerEvent) => {
    e.preventDefault();
    const box = svg.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const c = [...now] as Curve;
      c[n] = Math.round(Math.min(1, Math.max(0, (((ev.clientX - box.left) / box.width) * 240 - 16) / 208)) * 100) / 100;
      c[n + 1] = Math.round(Math.min(1.5, Math.max(-0.3, (88 - ((ev.clientY - box.top) / box.height) * 110) / 62)) * 100) / 100;
      onChange(c);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const nudge = (n: 0 | 2) => (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    const c = [...now] as Curve;
    c[n] = Math.min(1, Math.max(0, c[n] + by[0]));
    c[n + 1] = Math.min(1.5, Math.max(-0.3, c[n + 1] + by[1]));
    onChange(c);
  };
  return (
    <svg ref={svg} viewBox="0 0 240 110" className="w-full rounded-[3px] bg-[#0c0d0f] touch-none select-none" aria-label="Speed curve">
      <path d={`M0 ${Y(0)}H240M0 ${Y(1)}H240`} stroke="#26282d" />
      {own && <path d={line(own)} fill="none" stroke="#6b7280" strokeWidth={1.5} />}
      <path d={line(now)} fill="none" stroke="#818cf8" strokeWidth={2} />
      <path d={`M${X(0)} ${Y(0)}L${X(now[0])} ${Y(now[1])}M${X(1)} ${Y(1)}L${X(now[2])} ${Y(now[3])}`} stroke="#ffffff66" />
      {([0, 2] as const).map((n) => (
        <circle key={n} cx={X(now[n])} cy={Y(now[n + 1])} r={5} fill="#fff" tabIndex={0} role="slider" aria-label={n ? 'How it lands' : 'How it sets off'} aria-valuenow={Math.round(now[n + 1] * 100)} onPointerDown={drag(n)} onKeyDown={nudge(n)} className="outline-none focus-visible:stroke-indigo-400" strokeWidth={3} />
      ))}
    </svg>
  );
};

const TABS: ['words' | 'motion' | 'look', string][] = [
  ['words', 'Words'],
  ['motion', 'Motion'],
  ['look', 'Look'],
];

/** The picked layer in the Inspector. */
export const CopyGraphicInspector: React.FC<{ copy: CopyGraphicState }> = ({ copy }) => {
  const { graphic, part } = copy;
  const file = useRef<HTMLInputElement>(null);
  if (!graphic || !part) return null;
  const e = part.edit;
  const set = (patch: Partial<PartEdit>) => copy.editPart(part.id, patch);
  const text = part.kind === 'text';
  const tabs = TABS.filter(([id]) => text || id !== 'words');
  const tab = tabs.some(([id]) => id === copy.tab) ? copy.tab : tabs[0][0];
  const by = e.by ?? part.order?.by ?? 'whole';
  const alike = likenessOf(part);
  const used = new Set(copy.langs);
  const pickPicture = (f: File) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d')!.drawImage(img, 0, 0);
      const image = keepable(c);
      URL.revokeObjectURL(img.src);
      if (image) set({ image });
    };
    img.src = URL.createObjectURL(f);
  };
  return (
    <div className="flex flex-col gap-3 text-[12px]">
      <div className="flex items-center gap-2 -mx-3 -mt-3 px-3 h-9 border-b border-edge">
        <span className="font-semibold text-slate-100 truncate">{part.name}</span>
        <span className="text-[11px] text-slate-500 truncate flex-1">{HOW[part.form]}</span>
        <button type="button" disabled={!Object.keys(e).length} onClick={() => copy.change((g) => ({ ...g, parts: g.parts.map((p) => (p.id === part.id ? { ...p, edit: e.off ? { off: true } : {} } : p)) }))} title="Everything on this layer as the reference" aria-label="Reset this layer" className="text-slate-400 hover:text-white disabled:opacity-30 cursor-default"><RotateCcw className="w-3.5 h-3.5" /></button>
      </div>
      <div role="tablist" aria-label="Layer" className="flex -mx-3 -mt-3 border-b border-edge">
        {tabs.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => copy.setTab(id)} className={`flex-1 h-8 border-b-2 cursor-default ${tab === id ? 'border-indigo-400 text-white' : 'border-transparent text-slate-400 hover:text-white'}`}>{name}</button>
        ))}
      </div>
      {tab === 'words' && (
        <>
          {copy.langs.map((l) => (
            <InspectorCard key={l} icon={Check} title={languageName(l)} foldable={false} value={graphic.auto?.[l]?.[part.id] ? 'Automatic' : ''}>
              <PhoneticTextarea
                value={wordsOf(graphic, part, l)}
                language={l}
                onChange={(v) => { copy.setLang(l); copy.setWords(l, part.id, v); }}
                onFocus={() => copy.setLang(l)}
                rows={Math.min(3, Math.max(1, wordsOf(graphic, part, l).split('\n').length))}
                placeholder={copy.translating === l ? 'Translating…' : `${languageName(l)} words`}
                aria-label={`${part.name} in ${l}`}
                className="w-full resize-none rounded-md bg-[#0c0d0f] border border-edge px-2 py-1.5 text-[13px] text-white outline-none focus:border-indigo-400"
              />
              <div className="flex items-center gap-1 flex-wrap">
                <button type="button" className={smallButton} disabled={Boolean(copy.translating)} onClick={() => void copy.automatic(l)} title="Translates every text of this animation, only now that you ask. Typing makes them yours">
                  <StableLabel at={copy.translating === l ? 1 : 0} className="gap-1.5">{['Automatic, all texts', <React.Fragment key="busy"><Loader2 className="w-3 h-3 animate-spin" /> Automatic…</React.Fragment>]}</StableLabel>
                </button>
                <button type="button" className={smallButton} onClick={() => copy.change((g) => ({ ...g, words: { ...g.words, [l]: Object.fromEntries(g.parts.filter((p) => p.kind === 'text').map((p) => [p.id, g.words[l]?.[p.id]?.trim() ? g.words[l][p.id] : (p.text ?? '')])) } }))} title="Fills the empty ones with the reference's own words">
                  As the reference
                </button>
                {copy.langs.length > 1 && (
                  <button type="button" className={`${smallButton} ml-auto`} aria-label={`Remove ${l}`} title={`Take ${l} out`} onClick={() => copy.change((g) => ({ ...g, words: Object.fromEntries(Object.entries(g.words).filter(([k]) => k !== l)) }))}><X className="w-3 h-3" /></button>
                )}
              </div>
            </InspectorCard>
          ))}
          <InspectorRow label={<>In the reference: <span className="text-slate-300">{part.text?.replace(/\n/g, ' / ')}</span></>}>
            <Select value="" size="sm" ariaLabel="Add a language" placeholder="+ Language" className="w-[118px] shrink-0" options={DEFAULT_LANGUAGES.filter((l) => !used.has(l.code)).map((l) => ({ value: l.code, label: l.label }))} onChange={(l) => { copy.setLang(l); copy.change((g) => ({ ...g, words: { ...Object.fromEntries(copy.langs.map((x) => [x, g.words[x] ?? {}])), [l]: g.words[l] ?? {} } })); }} />
          </InspectorRow>
          <InspectorCard icon={Check} title="Font" foldable={false}>
            <InspectorRow label={languageName(copy.lang)}>
              <Select
                value={e.font ?? graphic.fonts?.[copy.lang] ?? ''}
                size="sm"
                ariaLabel={`Font for ${copy.lang}`}
                className="flex-1 min-w-0"
                options={[{ value: '', label: 'Nearest to the reference' }, ...[...new Set(facesFor(wordsOf(graphic, part, copy.lang) || part.text || '').map((f) => f.font))].map((f) => ({ value: f, label: f }))]}
                onChange={(font) => set({ font: font || undefined })}
              />
            </InspectorRow>
            <p className="text-[11px] text-slate-500">Longer words are made smaller to stay in their bar. To widen the bar instead, pick it and set Width to Follows words.</p>
          </InspectorCard>
        </>
      )}
      {tab === 'motion' && (
        <>
          <InspectorCard icon={Check} title="Motion" foldable={false} value={<span className={alike >= 85 ? 'text-emerald-400' : 'text-amber-300'} title="How alike it moves to the reference">{alike}% alike</span>}>
            {part.form !== 'sparks' && (
              <InspectorRow label="Way in">
                <Select value={e.motion ?? 'exact'} size="sm" ariaLabel="Way in" className="flex-1 min-w-0" options={READY_MOTIONS.map(([value, label]) => ({ value, label, hint: `${likenessOf({ ...part, edit: { ...e, motion: value } })}%` }))} onChange={(v) => set({ motion: v as ReadyMotion, curve: undefined })} />
              </InspectorRow>
            )}
            <InspectorRow label="Copy">
              <span className="flex gap-1.5">
                {([['noIn', 'In', 'How it comes in'], ['noOut', 'Out', 'How it goes']] as const).map(([k, label, tip]) => (
                  <button key={k} type="button" aria-pressed={!e[k]} title={tip} onClick={() => set({ [k]: !e[k] })} className={`h-6 px-3 rounded-md cursor-default ${e[k] ? 'bg-slate-800 text-slate-400' : 'bg-indigo-500 text-white'}`}>{label}</button>
                ))}
              </span>
            </InspectorRow>
            {text && (
              <>
                <InspectorRow label="Comes in by">
                  <Segmented value={by} options={[['whole', 'Whole'], ['word', 'Word'], ['letter', 'Letter']]} onChange={(v) => set({ by: v === (part.order?.by ?? 'whole') ? undefined : v, step: undefined })} label="Comes in by" />
                </InspectorRow>
                {by !== 'whole' && <InspectorRange label="Between" value={Math.round((e.step ?? part.order?.step ?? 0.03) * 1000)} min={0} max={300} step={2} shown={`${Math.round((e.step ?? part.order?.step ?? 0.03) * 1000)} ms`} onChange={(v) => set({ step: v / 1000 })} def={Math.round((part.order?.step ?? 0.03) * 1000)} />}
              </>
            )}
            <InspectorRange label="Speed" value={e.speed ?? 1} min={0.25} max={3} step={0.05} shown={`${(e.speed ?? 1).toFixed(2)}×`} onChange={(speed) => set({ speed })} def={1} />
            <InspectorRange label="Starts" value={e.shift ?? 0} min={-1} max={2} step={0.04} shown={`${(e.shift ?? 0) > 0 ? '+' : ''}${(e.shift ?? 0).toFixed(2)}s`} onChange={(shift) => set({ shift })} def={0} />
          </InspectorCard>
          {moveIn(part) && (
            <InspectorCard icon={Check} title="Speed curve" foldable={false} value={part.in?.curve ? 'grey: the reference' : ''} onReset={() => set({ curve: undefined })} resetDisabled={!e.curve} resetTip="The reference's curve">
              <CurveCard part={part} onChange={(curve) => set({ curve })} />
              {!part.in?.curve && part.in && !e.curve && <p className="text-[11px] text-slate-500">It moves by {part.in.keys.length} keys, frame by frame: no one curve tells it. Bending this makes it one.</p>}
            </InspectorCard>
          )}
          {part.form === 'sparks' && <p className="text-[11px] text-amber-300">Particles are made again from their colour, number and drift: alike, never the same dots.</p>}
        </>
      )}
      {tab === 'look' && (
        <>
          <InspectorCard icon={Check} title="Look" foldable={false}>
            {part.form !== 'picture' && (
              <InspectorRow label="Colour">
                <span className="flex items-center gap-2">
                  <ColorPicker value={colourOf(graphic, part)} onChange={(color) => set({ color })} label={`${part.name} colour`} />
                  {e.color && <button type="button" onClick={() => set({ color: undefined })} title="As the reference" aria-label="Colour as the reference" className="text-slate-400 hover:text-white cursor-default"><RotateCcw className="w-3 h-3" /></button>}
                </span>
              </InspectorRow>
            )}
            <InspectorRange label="Size" value={e.size ?? 1} min={0.4} max={2} step={0.01} shown={`${Math.round((e.size ?? 1) * 100)} %`} onChange={(size) => set({ size })} def={1} />
            <InspectorRange label="Left, right" value={e.dx ?? 0} min={-0.6} max={0.6} step={0.001} shown={`${((e.dx ?? 0) * 100).toFixed(1)} %`} onChange={(dx) => set({ dx })} def={0} />
            <InspectorRange label="Up, down" value={e.dy ?? 0} min={-0.8} max={0.4} step={0.001} shown={`${((e.dy ?? 0) * 100).toFixed(1)} %`} onChange={(dy) => set({ dy })} def={0} />
            {part.form === 'rect' && graphic.parts.some((p) => p.kind === 'text') && (
              <InspectorRow label="Width">
                <Segmented<'as' | 'words'>
                  value={e.follow ? 'words' : 'as'}
                  options={[['as', 'As reference'], ['words', 'Follows words']]}
                  // A bar and the line under it grow together.
                  onChange={(v) => copy.change((g) => ({ ...g, parts: g.parts.map((p) => (p.form === 'rect' && Math.abs(p.box.w - part.box.w) < 0.03 ? { ...p, edit: tidy({ ...p.edit, follow: v === 'words' }) } : p)) }))}
                  label="Width"
                />
              </InspectorRow>
            )}
          </InspectorCard>
          {part.form === 'picture' && (
            <InspectorCard icon={Check} title="Picture" foldable={false}>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button type="button" onClick={() => file.current?.click()} className="h-7 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 whitespace-nowrap cursor-default">{e.image ? 'Change my picture' : 'Use my picture'}</button>
                {e.image && <button type="button" onClick={() => set({ image: undefined })} className={smallButton}>Back to the cut-out</button>}
              </div>
              <p className="text-[11px] text-slate-500">Your logo moves the same way. The cut-out is only as clean as the reference.</p>
              <input ref={file} type="file" accept="image/*" hidden onChange={(ev) => { const f = ev.target.files?.[0]; if (f) pickPicture(f); ev.target.value = ''; }} />
            </InspectorCard>
          )}
        </>
      )}
    </div>
  );
};

/* ---------- the viewer ---------- */

const VIEWS: [CopyView, string][] = [
  ['side', 'Side by side'],
  ['wipe', 'Wipe'],
  ['diff', 'Difference'],
  ['yours', 'Timeline'],
];
type Ground = 'video' | 'clear' | 'black';

/** The reference and the copy playing in step, over the Program viewer while the page is open. */
export const CopyCompareViewer: React.FC<{
  copy: CopyGraphicState;
  /** The reference (or this video), and the project's video with the time under the copy. */
  url: string;
  ownUrl: string;
  ownAt: number;
  ownAspect: number;
  onTime?: (t: number) => void;
}> = ({ copy, url, ownUrl, ownAt, ownAspect }) => {
  const { graphic, part, view } = copy;
  const refVideo = useRef<HTMLVideoElement>(null);
  const ownVideo = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ground, setGround] = useState<Ground>('video');
  const [path, setPath] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [rate, setRate] = useState(1);
  const [t, setT] = useState(0);
  const [wipe, setWipe] = useState(0.5);
  const [box, setBox] = useState<ShareBox | null>(null);
  const long = graphic ? seconds(graphic) : 1;
  const start = graphic?.start ?? 0;
  const aspect = graphic?.aspect ?? 16 / 9;
  const comp = useMemo<Comp | null>(() => {
    if (!graphic) return null;
    // Against the reference its own words tell what differs; else the user's, and the reference's until they are given.
    const own = graphic.parts.some((p) => p.kind === 'text' && wordsOf(graphic, p, copy.lang).trim());
    const shown = view === 'diff' || !own ? { ...graphic, words: { ...graphic.words, [copy.lang]: Object.fromEntries(graphic.parts.map((p) => [p.id, p.text ?? ''])) } } : graphic;
    return graphicComp(shown, copy.lang);
  }, [graphic, copy.lang, view]);
  const live = useRef({ comp, t, view, ground });
  live.current = { comp, t, view, ground };

  const seek = useCallback((to: number) => {
    const at = Math.min(long + 0.3, Math.max(-0.3, to));
    setT(at);
    const v = refVideo.current;
    if (v) v.currentTime = Math.max(0, start + at + 0.001);
    const o = ownVideo.current;
    if (o) o.currentTime = Math.max(0, ownAt + at);
  }, [long, start, ownAt]);
  // The animation opened: at where it is all there.
  useEffect(() => {
    setPlaying(false);
    if (graphic) seek(Math.min(long * 0.5, 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphic?.id, url, view === 'yours']);

  const draw = useCallback(() => {
    const c = canvas.current;
    const { comp: now, t: at, view: v, ground: g } = live.current;
    if (!c || !now) return;
    const ctx = c.getContext('2d')!;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, c.width, c.height);
    if (v === 'diff' && refVideo.current && refVideo.current.readyState >= 2) {
      ctx.drawImage(refVideo.current, 0, 0, c.width, c.height);
      ctx.globalCompositeOperation = 'difference';
    } else if (g === 'black') {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    if (at >= 0 && at <= now.duration) {
      try {
        if (ctx.globalCompositeOperation === 'difference') {
          // The copy drawn whole first: its layers must not take from one another.
          const off = document.createElement('canvas');
          off.width = c.width;
          off.height = c.height;
          drawCompItem(off.getContext('2d')!, now, c.width, c.height, at * 1000, 0.5, 0.5, 1, new Set());
          ctx.drawImage(off, 0, 0);
        } else drawCompItem(ctx, now, c.width, c.height, at * 1000, 0.5, 0.5, 1, new Set());
      } catch {
        /* a font or a picture still loading: drawn on the next frame */
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }, []);
  useEffect(() => {
    draw();
    if (!comp) return;
    let gone = false;
    void compReady(comp).then(() => !gone && draw());
    return () => {
      gone = true;
    };
  }, [comp, t, view, ground, draw]);

  useEffect(() => {
    const v = refVideo.current;
    const o = ownVideo.current;
    if (!v) return;
    if (!playing) {
      v.pause();
      o?.pause();
      return;
    }
    v.playbackRate = rate;
    void v.play().catch(() => setPlaying(false));
    if (o) {
      o.playbackRate = rate;
      void o.play().catch(() => undefined);
    }
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const at = v.currentTime - start;
      if (at > long + 0.3) {
        if (loop) seek(-0.3);
        else setPlaying(false);
        return;
      }
      if (o && Math.abs(o.currentTime - ownAt - at) > 0.12) o.currentTime = Math.max(0, ownAt + at);
      setT(at);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, rate, loop, start, long, seek, ownAt, view]);

  if (view === 'yours' || !graphic) return null;
  const side = view === 'side';
  const { w: cw, h: ch } = compSize(aspect);
  const at = part && !part.edit.off ? poseOf(part, t) : null;
  const rest = part ? restOf(graphic, part, copy.lang) : null;
  const e = part?.edit ?? {};
  const middle = rest ? { x: rest.x + rest.w / 2 + (e.dx ?? 0), y: rest.y + rest.h / 2 + (e.dy ?? 0) } : null;
  const size = e.size ?? 1;
  /** The picked layer's way in, a dot a frame. */
  const dots = (() => {
    const m = part && moveIn(part);
    if (!m || !middle || !path || playing) return [];
    const out: { x: number; y: number }[] = [];
    for (let q = m.keys[0].t; q <= m.keys[m.keys.length - 1].t + 1e-6 && out.length < 120; q += 1 / 30) {
      const p = poseOf(part!, q);
      if (p) out.push({ x: middle.x + p.x, y: middle.y + p.y });
    }
    return out;
  })();
  const inFrame = (ev: { clientX: number; clientY: number }, el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height };
  };
  /** Follows the pointer till it is let go. */
  const follow = (move: (ev: PointerEvent) => void, up?: () => void) => {
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      up?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  const drawBox = (ev: React.PointerEvent) => {
    if (!copy.drawing) return;
    const el = ev.currentTarget;
    const a = inFrame(ev, el);
    let now: ShareBox = { x: a.x, y: a.y, w: 0, h: 0 };
    follow(
      (m) => {
        const b = inFrame(m, el);
        const cl = (v: number) => Math.min(1, Math.max(0, v));
        now = { x: cl(Math.min(a.x, b.x)), y: cl(Math.min(a.y, b.y)), w: Math.abs(cl(a.x) - cl(b.x)), h: Math.abs(cl(a.y) - cl(b.y)) };
        setBox(now);
      },
      () => {
        setBox(null);
        copy.addArea(now);
      }
    );
  };
  const grab = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    const el = ev.currentTarget;
    if (view === 'wipe') {
      const go = (m: { clientX: number; clientY: number }) => setWipe(Math.min(1, Math.max(0, inFrame(m, el).x)));
      go(ev);
      follow(go);
      return;
    }
    if (view !== 'side') return;
    const a = inFrame(ev, el);
    // The topmost layer under the pointer.
    const hit = [...graphic.parts].sort((x, y) => y.z - x.z).find((p) => {
      if (p.edit.off || p.edit.hidden || !poseOf(p, t)) return false;
      const b = restOf(graphic, p, copy.lang);
      const x = a.x - (p.edit.dx ?? 0);
      const y = a.y - (p.edit.dy ?? 0);
      return x >= b.x - 0.005 && x <= b.x + b.w + 0.005 && y >= b.y - 0.008 && y <= b.y + b.h + 0.008;
    });
    if (!hit) return;
    copy.pick(hit.id);
    const from = { dx: hit.edit.dx ?? 0, dy: hit.edit.dy ?? 0 };
    let moved = false;
    follow((m) => {
      const b = inFrame(m, el);
      if (!moved && Math.hypot(b.x - a.x, b.y - a.y) < 0.006) return;
      moved = true;
      copy.editPart(hit.id, { dx: from.dx + b.x - a.x, dy: from.dy + b.y - a.y });
    });
  };
  const wrap = 'relative flex-1 min-w-0 min-h-0 pt-6 pb-1 [container-type:size] grid place-items-center';
  const frame = (a: number): React.CSSProperties => ({ aspectRatio: String(a), width: `min(100cqw - 12px, 100cqh * ${a})` });
  const chip = 'h-6 min-w-6 px-1.5 rounded grid place-items-center text-slate-300 hover:text-white hover:bg-white/10 cursor-default';
  const step = (n: number) => {
    setPlaying(false);
    seek(t + n / 30);
  };
  return (
    <div
      className="absolute inset-0 flex flex-col bg-[#0b0c0d] text-[11px]"
      aria-label="Reference and copy"
      role="region"
      onKeyDown={(ev) => {
        if (ev.target instanceof HTMLInputElement) return;
        if (ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); setPlaying(!playing); }
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); step(ev.key === 'ArrowLeft' ? -1 : 1); }
        if (ev.key === 'Escape' && copy.drawing) { ev.stopPropagation(); copy.setDrawing(false); }
      }}
      tabIndex={-1}
    >
      <div className="shrink-0 min-h-8 px-2 py-1 flex flex-wrap items-center gap-1.5 bg-[#111214] border-b border-white/10">
        <Segmented<CopyView> value={view} options={VIEWS} onChange={copy.setView} label="How to compare" />
        <span className="flex-1" />
        <button type="button" aria-pressed={path} onClick={() => setPath(!path)} title="The picked layer's path, a dot for each frame" aria-label="Show its path" className={`${chip} ${path ? 'bg-white/10 text-white' : ''}`}><Spline className="w-3.5 h-3.5" /></button>
        {view !== 'diff' && <Segmented<Ground> value={ground} options={[['video', 'On video'], ['clear', 'Clear'], ['black', 'Black']]} onChange={setGround} label="What is behind the copy" />}
      </div>
      <div className="flex-1 min-h-0 flex [container-type:size]">
        <div className="flex-1 min-w-0 min-h-0 flex [@container(max-width:560px)]:flex-col">
          <div className={side ? wrap : 'absolute w-px h-px overflow-hidden opacity-0 pointer-events-none'}>
            {side && <span className="absolute left-2 top-1.5 text-slate-300">Reference <span className="font-mono tabular-nums text-slate-500">{clockText(Math.max(0, start + t))}</span></span>}
            <div className={`relative ${copy.drawing ? 'cursor-crosshair' : ''}`} style={side ? frame(aspect) : { width: 1, height: 1 }} onPointerDown={drawBox}>
              <video ref={refVideo} src={url} muted playsInline preload="auto" onSeeked={draw} onLoadedData={() => seek(t)} className="absolute inset-0 w-full h-full" />
              {box && <span className="absolute border border-indigo-300 bg-indigo-400/20 pointer-events-none" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}
              {copy.drawing && !box && <span className="absolute left-1/2 top-2 -translate-x-1/2 px-2 h-6 leading-6 rounded bg-black/75 text-white whitespace-nowrap pointer-events-none">Drag a box round what was missed · Esc stops</span>}
            </div>
          </div>
          <div className={`${wrap} ${side ? 'border-l border-black' : ''}`}>
            <span className="absolute left-2 top-1.5 text-slate-300">{side ? <>Yours <span className="text-slate-500">{languageName(copy.lang)}</span></> : view === 'wipe' ? 'Reference left of the line, yours right of it' : 'Black where both are the same'}</span>
            <div className="relative overflow-hidden touch-none bg-black" style={{ ...frame(aspect), ...(ground === 'clear' && view !== 'diff' ? { background: 'repeating-conic-gradient(#3a3d44 0 25%, #2a2c31 0 50%) 0 0 / 18px 18px' } : {}) }} onPointerDown={grab}>
              {ground === 'video' && view !== 'diff' && <video ref={ownVideo} src={ownUrl} muted playsInline preload="auto" className="absolute inset-0 w-full h-full" style={{ objectFit: ownAspect < aspect ? 'cover' : 'contain' }} />}
              <canvas ref={canvas} width={cw / 1.5} height={ch / 1.5} className="absolute inset-0 w-full h-full" />
              {view === 'wipe' && (
                <>
                  <MirrorVideo from={refVideo} t={t} share={wipe} />
                  <span aria-hidden="true" className="absolute inset-y-0 w-0.5 -ml-px bg-white pointer-events-none" style={{ left: `${wipe * 100}%` }} />
                </>
              )}
              {side && middle && rest && (
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
                  {at && !playing && <rect x={(middle.x + at.x - (rest.w * at.sx * size) / 2) * 100} y={(middle.y + at.y - (rest.h * at.sy * size) / 2) * 100} width={rest.w * at.sx * size * 100} height={rest.h * at.sy * size * 100} fill="none" stroke="#818cf8" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
                  {dots.length > 1 && <polyline points={dots.map((d) => `${d.x * 100},${d.y * 100}`).join(' ')} fill="none" stroke="#818cf8" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
                  {dots.map((d, i) => <line key={i} x1={d.x * 100} x2={d.x * 100} y1={d.y * 100} y2={d.y * 100} stroke="#fff" strokeWidth={3.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
                </svg>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="h-9 shrink-0 flex items-center gap-1 px-2 border-t border-white/10 bg-[#111214]">
        <button type="button" onClick={() => step(-1)} aria-label="One frame back" title="One frame back (←)" className={chip}><StepBack className="w-3.5 h-3.5" /></button>
        <button type="button" onClick={() => { if (!playing && t >= long) seek(-0.3); setPlaying(!playing); }} aria-label={playing ? 'Pause both' : 'Play both'} title={playing ? 'Pause (Space)' : 'Play both (Space)'} className={chip}>{playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}</button>
        <button type="button" onClick={() => step(1)} aria-label="One frame on" title="One frame on (→)" className={chip}><StepForward className="w-3.5 h-3.5" /></button>
        <button type="button" aria-pressed={loop} onClick={() => setLoop(!loop)} aria-label="Round and round" title="Play it round and round" className={`${chip} ${loop ? 'bg-white/10 text-white' : ''}`}><Repeat className="w-3.5 h-3.5" /></button>
        <input type="range" min={-0.3} max={long + 0.3} step={0.01} value={t} aria-label="Where in the animation" onChange={(ev) => { setPlaying(false); seek(Number(ev.target.value)); }} className="flex-1 min-w-10 accent-indigo-400" />
        <span className="font-mono tabular-nums text-slate-400 w-[92px] text-right">{Math.max(0, t).toFixed(2)} / {long.toFixed(2)}</span>
        <Select value={String(rate)} size="sm" ariaLabel="Speed of the preview" options={[0.25, 0.5, 1].map((r) => ({ value: String(r), label: `${r}×` }))} onChange={(v) => setRate(Number(v))} />
      </div>
    </div>
  );
};

/** The reference's frame drawn over the copy, up to the wipe's line. */
const MirrorVideo: React.FC<{ from: React.RefObject<HTMLVideoElement | null>; t: number; share: number }> = ({ from, t, share }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const v = from.current;
    const draw = () => {
      const c = ref.current;
      if (!v || !c || v.readyState < 2) return;
      const ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(v, 0, 0, v.videoWidth * share, v.videoHeight, 0, 0, c.width * share, c.height);
    };
    draw();
    v?.addEventListener('seeked', draw);
    return () => v?.removeEventListener('seeked', draw);
  }, [from, t, share]);
  return <canvas ref={ref} width={1280} height={720} className="absolute inset-0 w-full h-full pointer-events-none" />;
};

/** The layers of a copied clip under it on the timeline: when each comes and goes, dragged to come sooner or later. */
export const CopyLayerBar: React.FC<{ item: TextItem; graphic: Graphic; part: CopyPart; picked: boolean; pct: (s: number) => number; windowSeconds: number; onPick: () => void; onShift: (seconds: number) => void }> = ({ item, graphic, part, picked, pct, windowSeconds, onPick, onShift }) => {
  const more = item.end - item.start - seconds(graphic);
  const span = spanOf(part, more);
  const a = Math.max(0, span.from);
  const b = Math.min(item.end - item.start, span.to);
  const inn = moveIn(part);
  const keys = [a, ...(inn ? [inn.keys[inn.keys.length - 1].t] : []), ...(part.out && !part.edit.noOut ? [part.out.keys[0].t + (part.edit.shift ?? 0) + more] : []), b].filter((k) => k >= a - 0.01 && k <= b + 0.01);
  const off = Boolean(part.edit.off || part.edit.hidden);
  return (
    <div
      role="button"
      tabIndex={-1}
      title={`${part.name}\nDrag: only this layer comes sooner or later`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        onPick();
        const width = e.currentTarget.parentElement?.getBoundingClientRect().width || 1;
        const x0 = e.clientX;
        const was = part.edit.shift ?? 0;
        let moved = false;
        const move = (m: PointerEvent) => {
          if (!moved && Math.abs(m.clientX - x0) < 4) return;
          moved = true;
          onShift(Math.round(Math.min(2, Math.max(-1, was + ((m.clientX - x0) / width) * windowSeconds)) * 100) / 100);
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      }}
      className={`absolute top-1 bottom-1 rounded-[3px] cursor-grab active:cursor-grabbing touch-none ${off ? 'opacity-30' : ''} ${picked ? 'bg-indigo-400/60 outline outline-1 outline-white/80' : 'bg-indigo-400/35'}`}
      style={{ left: `${pct(item.start + a)}%`, width: `${((b - a) / windowSeconds) * 100}%` }}
    >
      {keys.map((k, i) => (
        <span key={i} aria-hidden="true" className="absolute top-1/2 w-1.5 h-1.5 -mt-[3px] -ml-[3px] rotate-45 rounded-[1px] bg-white" style={{ left: `${((k - a) / Math.max(0.01, b - a)) * 100}%` }} />
      ))}
    </div>
  );
};

/** A layer's eye on the timeline. */
export const LayerEye: React.FC<{ part: CopyPart; onChange: (hidden: boolean) => void }> = ({ part, onChange }) => {
  const off = Boolean(part.edit.hidden || part.edit.off);
  return (
    <button type="button" aria-pressed={!off} aria-label={off ? `Show ${part.name}` : `Hide ${part.name}`} title={off ? `Show ${part.name}` : `Hide ${part.name}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onChange(!off); }} className={`ml-auto shrink-0 w-5 h-5 rounded grid place-items-center hover:bg-white/10 cursor-default ${off ? 'text-slate-600' : 'text-slate-300'}`}>
      {off ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
    </button>
  );
};
