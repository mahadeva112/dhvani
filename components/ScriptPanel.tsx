import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Play, Scissors, Undo2 } from 'lucide-react';
import type { ReviewClock } from './ReviewVideoPanel';
import { InspectorRange } from './InspectorCard';
import { useLiveFrame } from './useLiveTime';
import { timecodeFps } from '../services/timecode';
import { keptLength, type VideoSpan, type VideoTrim } from '../services/videoEdit';
import {
  cutSpans,
  cutTest,
  fillersIn,
  pausesOf,
  pauseSpan,
  putAllBack,
  putBackSpans,
  removedSeconds,
  spansOfWords,
  wordsInOrder,
  type PlacedWord,
  type ScriptLine,
  type ScriptPause,
  type ScriptVoice,
  type ScriptWord,
} from '../services/scriptCuts';

/*
 * Video edit's Script panel (docs/video-edit-next-mocks.html, Mock A): the script as text, and V1 cut by it.
 * Drag over words and press Delete; a pause between two lines is cut with a click; every pause or filler word
 * goes with one button. A cut is a piece of V1 left out, as the Blade and Delete make it, so it shows on the
 * timeline, one Undo takes it back, and the MP4 and DaVinci leave it out.
 */

/** A word's place: its line, and its number in that line. */
type Spot = { line: number; word: number };
type Pick = { from: Spot; to: Spot };
const before = (a: Spot, b: Spot) => a.line < b.line || (a.line === b.line && a.word <= b.word);
const ordered = (p: Pick): Pick => (before(p.from, p.to) ? p : { from: p.to, to: p.from });
const inPick = (p: Pick, line: number, word: number) => before(p.from, { line, word }) && before({ line, word }, p.to);

const KEEP_KEY = 'dhvani.videoEdit.scriptPauses';
const PAUSE_MIN = 0.8;
const PAUSE_KEEP = 0.2;
const readPauses = () => {
  try {
    const kept = JSON.parse(localStorage.getItem(KEEP_KEY) ?? 'null') as { min?: number; keep?: number } | null;
    const within = (v: unknown, lo: number, hi: number, usual: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : usual);
    return { min: within(kept?.min, 0.3, 3, PAUSE_MIN), keep: within(kept?.keep, 0, 1, PAUSE_KEEP) };
  } catch {
    return { min: PAUSE_MIN, keep: PAUSE_KEEP };
  }
};

const clockOf = (t: number) => {
  const tenths = Math.round(Math.max(0, t) * 10);
  const s = Math.floor(tenths / 10);
  const h = Math.floor(s / 3600);
  const tail = `${String(s % 60).padStart(2, '0')}.${tenths % 10}`;
  return h > 0 ? `${h}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${tail}` : `${Math.floor(s / 60)}:${tail}`;
};
const secondsOf = (t: number) => `${t.toFixed(1)} s`;

type PauseMark = { pause: ScriptPause; span: VideoSpan | null; cut: boolean };

/** Where the letters change: [from, to) of each run of the same one. */
const runsOf = (letters: string) => {
  const out: [number, number][] = [];
  for (let n = 0; n < letters.length; n++) {
    if (n > 0 && letters[n] === letters[n - 1]) out[out.length - 1][1] = n + 1;
    else out.push([n, n + 1]);
  }
  return out;
};

/** One line: its time and speaker, its words, and the other voice under them. Drawn again only when something in it changes. */
const Line = React.memo<{
  line: ScriptLine;
  index: number;
  voice: ScriptVoice;
  /** One letter a word: x is left out of the MP4. */
  cut: string;
  /** The same for the other voice's words, under them. */
  cutUnder: string;
  /** The first and last picked word, or -1. */
  pickFrom: number;
  pickTo: number;
  /** The word being said now, -1 for none; null when the line is not the one being said. */
  now: number | null;
  /** Words marked as filler, one letter a word. */
  filler: string;
  /** Pauses inside the line, by the word they follow. */
  pauses: Record<number, PauseMark> | null;
  onSeek: (t: number) => void;
  onPause: (mark: PauseMark) => void;
}>(({ line, index, voice, cut, cutUnder, pickFrom, pickTo, now, filler, pauses, onSeek, onPause }) => {
  const words = line[voice];
  const under = line[voice === 'original' ? 'dub' : 'original'];
  const gap = line.tight && voice === 'original' ? '' : ' ';
  const at = words[0]?.start ?? line.start;
  return (
    <div data-script-line={index} className={`relative px-3 pt-[7px] pb-1.5 [content-visibility:auto] [contain-intrinsic-size:auto_64px] ${now !== null ? 'bg-white/[0.04]' : ''}`}>
      {now !== null && <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-0.5 bg-indigo-400" />}
      <div className="h-[18px] flex items-center gap-2 text-[11px] text-slate-500 min-w-0">
        <button type="button" onClick={() => onSeek(at)} title="Go here" className="font-mono tabular-nums hover:text-white cursor-default">
          {clockOf(at)}
        </button>
        {line.who && <span className="truncate">{line.who}</span>}
      </div>
      {words.length > 0 && (
        <p data-script-words="" className="text-[14px] leading-[1.7] text-slate-100 select-none cursor-text touch-pan-y">
          {words.map((w, n) => {
            const out = cut[n] === 'x';
            const on = n >= pickFrom && n <= pickTo && pickFrom >= 0;
            const mark = pauses?.[n];
            return (
              <React.Fragment key={n}>
                <span
                  data-w={`${index}.${n}`}
                  data-cut={out || undefined}
                  className={`rounded-[3px] py-0.5 ${
                    on
                      ? `bg-indigo-500 text-white ${out ? 'line-through decoration-white/80' : ''}`
                      : out
                        ? 'text-slate-500 line-through decoration-[#d0575c] decoration-[1.5px]'
                        : `hover:bg-slate-700 ${now === n ? 'bg-white/10' : ''} ${filler[n] === 'f' ? 'underline decoration-dotted decoration-amber-300 underline-offset-4' : ''}`
                  }`}
                >
                  {w.text}
                </span>
                {mark ? (
                  <>
                    {' '}
                    <button
                      type="button"
                      onClick={() => onPause(mark)}
                      title={mark.cut ? 'Put this pause back' : 'Cut this pause out'}
                      className={`align-middle h-[18px] px-1 rounded-[3px] font-mono text-[10px] leading-none tabular-nums whitespace-nowrap cursor-default ${mark.cut ? 'text-[#d98185] line-through bg-[#d0575c]/10' : 'text-slate-500 bg-white/[0.04] hover:text-white hover:bg-slate-700'}`}
                    >
                      {secondsOf(mark.pause.end - mark.pause.start)}
                    </button>{' '}
                  </>
                ) : (
                  gap
                )}
              </React.Fragment>
            );
          })}
        </p>
      )}
      {under.length > 0 && (
        <p className="text-[12px] leading-[1.55] text-slate-500">
          {runsOf(cutUnder).map(([from, to]) => {
            const text = under.slice(from, to).map((w) => w.text).join(line.tight && voice === 'dub' ? '' : ' ');
            return (
              <React.Fragment key={from}>
                {cutUnder[from] === 'x' ? <span className="line-through decoration-[#d0575c]/80">{text}</span> : text}{' '}
              </React.Fragment>
            );
          })}
        </p>
      )}
    </div>
  );
});
Line.displayName = 'ScriptLine';

/** A pause between two lines, or before the first and after the last. */
const PauseRow: React.FC<{ mark: PauseMark; onPause: (mark: PauseMark) => void }> = ({ mark, onPause }) => (
  <button
    type="button"
    onClick={() => onPause(mark)}
    title={mark.cut ? 'Put this pause back' : 'Cut this pause out'}
    className={`w-full h-[22px] px-3 flex items-center gap-2 font-mono text-[11px] tabular-nums cursor-default hover:bg-slate-800 ${mark.cut ? 'text-[#d98185]' : 'text-slate-500 hover:text-white'}`}
  >
    <span aria-hidden="true" className={`h-px flex-1 ${mark.cut ? 'bg-[#7a3a3f]' : 'bg-slate-700'}`} />
    {secondsOf(mark.pause.end - mark.pause.start)}
    {mark.cut ? ' · cut' : ''}
    <span aria-hidden="true" className={`h-px flex-1 ${mark.cut ? 'bg-[#7a3a3f]' : 'bg-slate-700'}`} />
  </button>
);

/** Lines drawn together: a drag over the words, or the word being said, draws only the group it is in. */
const GROUP = 40;
const groupAt = (n: number) => Math.floor(n / GROUP) * GROUP;

/** A group of lines, with the pauses under each. */
const LineGroup = React.memo<{
  lines: ScriptLine[];
  /** Its first line. */
  first: number;
  voice: ScriptVoice;
  cuts: { own: string; under: string }[];
  /** The picked words as far as this group goes: first line and word, last line and word; -1 when none are here. */
  fromLine: number;
  fromWord: number;
  toLine: number;
  toWord: number;
  nowLine: number;
  nowWord: number;
  filler: Map<number, string>;
  marks: { inside: Map<number, Record<number, PauseMark>>; under: Map<number, PauseMark[]> };
  onSeek: (t: number) => void;
  onPause: (mark: PauseMark) => void;
}>(({ lines, first, voice, cuts, fromLine, fromWord, toLine, toWord, nowLine, nowWord, filler, marks, onSeek, onPause }) => (
  <>
    {lines.slice(first, first + GROUP).map((line, n) => {
      const index = first + n;
      const has = fromLine >= 0 && index >= fromLine && index <= toLine && line[voice].length > 0;
      return (
        <React.Fragment key={line.id}>
          <Line
            line={line}
            index={index}
            voice={voice}
            cut={cuts[index].own}
            cutUnder={cuts[index].under}
            pickFrom={has ? (index === fromLine ? fromWord : 0) : -1}
            pickTo={has ? (index === toLine ? toWord : line[voice].length - 1) : -1}
            now={nowLine === index ? nowWord : null}
            filler={filler.get(index) ?? ''}
            pauses={marks.inside.get(index) ?? null}
            onSeek={onSeek}
            onPause={onPause}
          />
          {marks.under.get(index)?.map((mark) => <PauseRow key={mark.pause.start} mark={mark} onPause={onPause} />)}
        </React.Fragment>
      );
    })}
  </>
));
LineGroup.displayName = 'ScriptLines';

export const ScriptPanel: React.FC<{
  lines: ScriptLine[];
  voice: ScriptVoice;
  /** The language the original is spoken in, for its filler words. */
  language?: string;
  /** The project has a dub: what is cut by the original's words takes the dub at that time too. */
  dubbed: boolean;
  trim: VideoTrim;
  length: number;
  leadIn?: number;
  clock: ReviewClock;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  onTrim: (trim: VideoTrim) => void;
  onNote: (note: string) => void;
  /** Words were picked: whatever is picked on the timeline lets go. */
  onPicked?: () => void;
  /** Where measuring the dub's words stands. */
  timing: { status: 'idle' | 'timing' | 'done' | 'failed'; retry: () => void };
  /** The window's keys ask here first (Delete, Esc and the arrows while words are picked). */
  keys: React.RefObject<((e: KeyboardEvent) => boolean) | null>;
}> = ({ lines, voice, language, dubbed, trim, length, leadIn = 0, clock, onSeek, onTogglePlay, onTrim, onNote, onPicked, timing, keys }) => {
  const [pauses, setPauses] = useState(readPauses);
  const [tool, setTool] = useState<'pauses' | 'fillers' | null>(null);
  /** Filler words switched off in the list: they stay. */
  const [leave, setLeave] = useState<ReadonlySet<string>>(() => new Set());
  const [pick, setPick] = useState<Pick | null>(null);
  const [popAt, setPopAt] = useState<{ x: number; y: number; up: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const setPause = (patch: Partial<typeof pauses>) =>
    setPauses((was) => {
      const next = { ...was, ...patch };
      try {
        localStorage.setItem(KEEP_KEY, JSON.stringify(next));
      } catch {
        // Kept for this window only.
      }
      return next;
    });

  const words = useMemo(() => wordsInOrder(lines, voice), [lines, voice]);
  const dubWords = useMemo(() => (dubbed ? wordsInOrder(lines, 'dub') : []), [lines, dubbed]);
  /** The words no pause may run over: with a dub, cutting by the original, the dub's too. */
  const spoken = useMemo(() => (voice === 'original' && dubWords.length > 0 ? [...words, ...dubWords] : words), [voice, words, dubWords]);
  const removedKey = JSON.stringify([trim.start, trim.end, trim.removed ?? []]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const isCut = useMemo(() => cutTest(trim), [removedKey]);

  /* ---------------- what is said now ---------------- */
  const [now, setNow] = useState<Spot | null>(null);
  const nowKey = useRef('');
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    // The last word begun, while it lasts and a little after.
    let lo = 0;
    let hi = words.length - 1;
    let at = -1;
    while (lo <= hi) {
      const n = (lo + hi) >> 1;
      if (words[n].start <= t + 1e-6) {
        at = n;
        lo = n + 1;
      } else hi = n - 1;
    }
    const w = at >= 0 && t < words[at].end + 0.3 ? words[at] : null;
    const key = w ? `${w.line}.${w.word}` : '';
    if (key === nowKey.current) return;
    nowKey.current = key;
    setNow(w ? { line: w.line, word: w.word } : null);
  });
  /** The user scrolled a moment ago: the list stays where they put it. */
  const scrolled = useRef(0);
  const nowLine = now?.line ?? -1;
  useEffect(() => {
    if (nowLine < 0 || pickRef.current || dragging.current || performance.now() - scrolled.current < 4000) return;
    list.current?.querySelector(`[data-script-line="${nowLine}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [nowLine]);

  /* ---------------- pauses and filler ---------------- */
  const marks = useMemo(() => {
    const fps = timecodeFps();
    return pausesOf(spoken, pauses.min, length).map((pause): PauseMark => {
      const span = pauseSpan(pause, pauses.keep, fps);
      const probe = span ?? pause;
      return { pause, span, cut: isCut(probe.start, probe.end) };
    });
  }, [spoken, pauses.min, pauses.keep, length, isCut]);
  /** Each pause after the word of this voice that ends last before it: inside its line, or under it. */
  const placedMarks = useMemo(() => {
    const inside = new Map<number, Record<number, PauseMark>>();
    const under = new Map<number, PauseMark[]>();
    let n = 0;
    let last: PlacedWord | null = null;
    for (const mark of marks) {
      while (n < words.length && words[n].start < mark.pause.end - 1e-6) {
        if (!last || words[n].end >= last.end) last = words[n];
        n++;
      }
      const tail = !last || last.word >= lines[last.line][voice].length - 1;
      if (tail) under.set(last?.line ?? -1, [...(under.get(last?.line ?? -1) ?? []), mark]);
      else inside.set(last!.line, { ...inside.get(last!.line), [last!.word]: mark });
    }
    return { inside, under };
  }, [marks, words, lines, voice]);
  const openPauses = marks.filter((m) => !m.pause.edge && m.span && !m.cut);
  const openSeconds = openPauses.reduce((sum, m) => sum + m.span!.end - m.span!.start, 0);

  const fillers = useMemo(() => (voice === 'original' ? fillersIn(lines, language) : []), [lines, voice, language]);
  const fillerPlan = useMemo(() => {
    const open: { line: number; from: number; to: number }[] = [];
    const perKind = new Map<string, number>();
    let underDub = 0;
    for (const kind of fillers)
      for (const place of kind.places) {
        const a = lines[place.line].original[place.from];
        const b = lines[place.line].original[place.to];
        if (isCut(a.start, b.end)) continue;
        perKind.set(kind.text, (perKind.get(kind.text) ?? 0) + 1);
        if (leave.has(kind.text)) continue;
        // The dub talks there: cutting it would take the dub's words.
        if (dubWords.some((w) => w.start < b.end && w.end > a.start)) underDub++;
        else open.push(place);
      }
    return { open, underDub, perKind };
  }, [fillers, lines, isCut, leave, dubWords]);
  const fillerLetters = useMemo(() => {
    const out = new Map<number, string>();
    if (tool !== 'fillers') return out;
    for (const kind of fillers) {
      if (leave.has(kind.text)) continue;
      for (const { line, from, to } of kind.places) {
        const was = out.get(line) ?? '-'.repeat(lines[line].original.length);
        out.set(line, was.slice(0, from) + 'f'.repeat(to - from + 1) + was.slice(to + 1));
      }
    }
    return out;
  }, [tool, fillers, leave, lines]);

  /* ---------------- cutting ---------------- */
  // What was cut shows in the script, on V1 and in the foot: only a cut that could not be made is told in words.
  const save = (next: VideoTrim | null) => (next ? onTrim(next) : onNote('At least a second of the video has to stay in.'));
  const cutPause = useCallback(
    (mark: PauseMark) => {
      const { trim: at, length: whole, spoken: said, save: keep, onNote: say } = latest.current;
      const span = mark.span ?? { start: mark.pause.start, end: mark.pause.end };
      if (mark.cut) keep(putBackSpans(at, [{ start: mark.pause.start, end: mark.pause.end }], whole, said));
      else if (!mark.span) say('Nothing is left of this pause to cut: make “Leave each side” shorter.');
      else keep(cutSpans(at, [span], whole, said));
    },
    []
  );
  /** What the lines' own buttons work on, read at the click, so a line is not drawn again for it. */
  const latest = useRef({ trim, length, spoken, save, onNote, onSeek });
  latest.current = { trim, length, spoken, save, onNote, onSeek };
  const seekTo = useCallback((t: number) => latest.current.onSeek(t), []);
  const pickRef = useRef<Pick | null>(null);
  pickRef.current = pick;

  const spans = useMemo(() => {
    if (!pick) return [];
    return spansOfWords((w) => inPick(pick, w.line, w.word), words, timecodeFps());
  }, [pick, words]);
  const pickedWords = useMemo(() => (pick ? words.filter((w) => inPick(pick, w.line, w.word)) : []), [pick, words]);
  const allOut = pickedWords.length > 0 && pickedWords.every((w) => isCut(w.start, w.end));
  /** Cutting by the original: the dub's words that would go with it. */
  const dubTaken =
    voice === 'original' && !allOut ? dubWords.filter((w) => spans.some((s) => (w.start + w.end) / 2 > s.start && (w.start + w.end) / 2 < s.end) && !isCut(w.start, w.end)).length : 0;
  const drop = () => {
    setPick(null);
    setPopAt(null);
  };
  const cutPicked = () => {
    if (spans.length === 0) return;
    save(allOut ? putBackSpans(trim, spans, length, spoken) : cutSpans(trim, spans, length, spoken));
    drop();
  };
  const cutAllPauses = () => save(cutSpans(trim, openPauses.map((m) => m.span!), length, spoken));
  const cutFillers = () => {
    const at = new Set(fillerPlan.open.flatMap((p) => Array.from({ length: p.to - p.from + 1 }, (_, i) => `${p.line}.${p.from + i}`)));
    save(cutSpans(trim, spansOfWords((w) => at.has(`${w.line}.${w.word}`), words, timecodeFps()), length, spoken));
  };

  /* ---------------- picking words ---------------- */
  const dragging = useRef<{ from: Spot; moved: boolean; x: number; y: number } | null>(null);
  /** The word under the pointer, or the nearest of its line when it is between two. */
  const wordAt = (x: number, y: number): Spot | null => {
    const el = document.elementFromPoint(x, y);
    if (!el || !list.current?.contains(el)) return null;
    let found = el.closest<HTMLElement>('[data-w]');
    if (!found) {
      const line = el.closest<HTMLElement>('[data-script-words]');
      let nearest = 40;
      for (const w of line?.querySelectorAll<HTMLElement>('[data-w]') ?? [])
        for (const r of w.getClientRects()) {
          const far = Math.max(0, r.left - x, x - r.right) + 4 * Math.max(0, r.top - y, y - r.bottom);
          if (far < nearest) {
            nearest = far;
            found = w;
          }
        }
    }
    if (!found) return null;
    const [line, word] = found.dataset.w!.split('.').map(Number);
    return { line, word };
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const spot = wordAt(e.clientX, e.clientY);
    if (!spot) return drop();
    e.preventDefault();
    root.current?.focus({ preventScroll: true });
    onPicked?.();
    // Shift + click: up to here, from where the pick began.
    const from = e.shiftKey && pick ? pick.from : spot;
    dragging.current = { from, moved: from !== spot, x: e.clientX, y: e.clientY };
    setPopAt(null);
    setPick(ordered({ from, to: spot }));
    list.current?.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const drag = dragging.current;
    if (!drag) return;
    // Held past an edge, the list scrolls that way.
    const box = list.current!.getBoundingClientRect();
    if (e.clientY < box.top + 16) list.current!.scrollTop -= 10;
    else if (e.clientY > box.bottom - 16) list.current!.scrollTop += 10;
    const spot = wordAt(Math.min(box.right - 14, Math.max(box.left + 13, e.clientX)), Math.min(box.bottom - 2, Math.max(box.top + 2, e.clientY)));
    if (!spot) return;
    if (spot.line !== drag.from.line || spot.word !== drag.from.word) drag.moved = true;
    setPick((was) => {
      const next = ordered({ from: drag.from, to: spot });
      return was && was.from.line === next.from.line && was.from.word === next.from.word && was.to.line === next.to.line && was.to.word === next.to.word ? was : next;
    });
  };
  const up = () => {
    const drag = dragging.current;
    dragging.current = null;
    if (!drag || !pickRef.current) return;
    // A plain click goes there too, as in the captions list.
    if (!drag.moved) {
      const w = lines[drag.from.line]?.[voice][drag.from.word];
      if (w) onSeek(w.start);
    }
    placePop();
  };
  /** Under the last picked word. */
  const placePop = () => {
    const at = pickRef.current;
    if (!at) return;
    const el = list.current?.querySelector<HTMLElement>(`[data-w="${at.to.line}.${at.to.word}"]`);
    const boxes = el?.getClientRects();
    if (!boxes?.length) return;
    const r = boxes[boxes.length - 1];
    setPopAt({ x: r.left, y: r.bottom + 6, up: r.top - 6 });
  };
  // Kept on the screen: over the words when there is no room under them.
  useLayoutEffect(() => {
    const el = pop.current;
    if (!el || !popAt) return;
    el.style.left = `${Math.max(6, Math.min(popAt.x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${popAt.y + el.offsetHeight > window.innerHeight - 6 ? Math.max(6, popAt.up - el.offsetHeight) : popAt.y}px`;
  });
  // A press anywhere else lets go of the words.
  useEffect(() => {
    if (!pick) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !list.current?.contains(t)) drop();
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [Boolean(pick)]);
  // The other voice's words are others: nothing stays picked.
  useEffect(drop, [voice, lines]);

  const step = (way: 1 | -1, more: boolean) => {
    if (!pick) return;
    const flat = lines.flatMap((l, line) => l[voice].map((_, word) => ({ line, word })));
    const n = flat.findIndex((s) => s.line === (way > 0 ? pick.to : pick.from).line && s.word === (way > 0 ? pick.to : pick.from).word);
    const next = flat[n + way];
    if (!next) return;
    setPick(more ? (way > 0 ? { from: pick.from, to: next } : { from: next, to: pick.to }) : { from: next, to: next });
    if (!more) onSeek(lines[next.line][voice][next.word].start);
    requestAnimationFrame(() => {
      list.current?.querySelector(`[data-w="${next.line}.${next.word}"]`)?.scrollIntoView({ block: 'nearest' });
      placePop();
    });
  };
  keys.current = (e) => {
    if (!pick || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') cutPicked();
    else if (e.key === 'Escape') drop();
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') step(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey);
    else return false;
    return true;
  };
  useEffect(
    () => () => {
      keys.current = null;
    },
    [keys]
  );

  /* ---------------- the page ---------------- */
  const cutLetters = useMemo(() => {
    const of = (words: ScriptWord[]) => words.map((w) => (isCut(w.start, w.end) ? 'x' : '-')).join('');
    return lines.map((l) => ({ own: of(l[voice]), under: of(l[voice === 'original' ? 'dub' : 'original']) }));
  }, [lines, voice, isCut]);
  const out = removedSeconds(trim);
  const guessed = lines.filter((l) => l[voice].length > 0 && l.guessed[voice]).length;
  const count = (n: number) => <b className="font-mono font-semibold text-[11px] text-slate-400 tabular-nums">{n}</b>;
  const toolButton = (id: 'pauses' | 'fillers', label: string, n: number, hint: string) => (
    <button
      type="button"
      aria-pressed={tool === id}
      onClick={() => setTool((was) => (was === id ? null : id))}
      title={hint}
      className={`h-6 px-2.5 rounded-md text-[11px] flex items-center gap-1.5 cursor-default ${tool === id ? 'bg-slate-700 text-white ring-1 ring-inset ring-slate-500' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
    >
      {label} {count(n)}
    </button>
  );
  const mainButton = 'self-start h-7 px-3 rounded-md text-[11.5px] font-medium flex items-center gap-1.5 bg-indigo-500 text-white hover:bg-indigo-400 disabled:bg-slate-800 disabled:text-slate-500 cursor-default';

  if (words.length === 0 && lines.every((l) => l.original.length === 0 && l.dub.length === 0))
    return <p className="p-4 text-[12px] leading-relaxed text-slate-500">No words yet. Transcribe the video on Source &amp; voice, and what is said shows here to cut by.</p>;
  return (
    <div ref={root} tabIndex={-1} className="flex-1 min-w-0 min-h-0 flex flex-col outline-none" data-own-arrows={pick ? '' : undefined}>
      <div className="shrink-0 flex flex-wrap gap-1.5 px-2.5 py-2 border-b border-black">
        {toolButton('pauses', 'Pauses', openPauses.length, 'Every stretch where nobody speaks, cut with one button')}
        {toolButton('fillers', 'Filler words', fillerPlan.open.length, 'Um, uh and the like in the original voice, cut with one button')}
      </div>
      {tool === 'pauses' && (
        <div className="shrink-0 flex flex-col gap-1 px-2.5 py-2 border-b border-black bg-white/[0.02]">
          <InspectorRange label="Longer than" value={pauses.min} min={0.3} max={3} step={0.1} shown={secondsOf(pauses.min)} def={PAUSE_MIN} onChange={(min) => setPause({ min })} />
          <InspectorRange label="Leave each side" value={pauses.keep} min={0} max={1} step={0.05} shown={`${pauses.keep.toFixed(2)} s`} def={PAUSE_KEEP} onChange={(keep) => setPause({ keep })} />
          <button type="button" disabled={openPauses.length === 0} onClick={cutAllPauses} className={`${mainButton} mt-1`} title="The quiet before the first word and after the last stays: click it in the script to cut it">
            <Scissors className="w-3.5 h-3.5" /> {openPauses.length === 0 ? 'No pauses to cut' : `Cut ${openPauses.length} pause${openPauses.length === 1 ? '' : 's'} · ${secondsOf(openSeconds)}`}
          </button>
        </div>
      )}
      {tool === 'fillers' && (
        <div className="shrink-0 flex flex-col gap-2 px-2.5 py-2 border-b border-black bg-white/[0.02] text-[11.5px] text-slate-400">
          {voice === 'dub' ? (
            <p>The dub does not say them. Switch to Original to cut them by the original voice.</p>
          ) : fillers.length === 0 ? (
            <p>No filler words found in what was said.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filler words to cut">
                {fillers.map((kind) => {
                  const on = !leave.has(kind.text);
                  return (
                    <button
                      key={kind.text}
                      type="button"
                      aria-pressed={on}
                      title={on ? `Leave “${kind.text}” in` : `Cut “${kind.text}” too`}
                      onClick={() =>
                        setLeave((was) => {
                          const next = new Set(was);
                          if (!next.delete(kind.text)) next.add(kind.text);
                          return next;
                        })
                      }
                      className={`h-6 px-2 rounded-md flex items-center gap-1.5 text-[11px] cursor-default ${on ? 'bg-slate-700 text-white' : 'bg-slate-800/60 text-slate-500 line-through hover:text-slate-300'}`}
                    >
                      {kind.text} {count(fillerPlan.perKind.get(kind.text) ?? 0)}
                    </button>
                  );
                })}
              </div>
              {fillerPlan.underDub > 0 && (
                <p className="text-amber-300/90">
                  {fillerPlan.underDub} more {fillerPlan.underDub === 1 ? 'is' : 'are'} said while the dub talks, and {fillerPlan.underDub === 1 ? 'stays' : 'stay'}: cutting there would cut the dub.
                </p>
              )}
              <button type="button" disabled={fillerPlan.open.length === 0} onClick={cutFillers} className={mainButton}>
                <Scissors className="w-3.5 h-3.5" /> {fillerPlan.open.length === 0 ? 'No filler words to cut' : `Cut ${fillerPlan.open.length} filler word${fillerPlan.open.length === 1 ? '' : 's'}`}
              </button>
            </>
          )}
        </div>
      )}
      <div
        ref={list}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          dragging.current = null;
        }}
        onWheel={() => {
          scrolled.current = performance.now();
        }}
        onScroll={() => {
          if (popAt && !dragging.current) placePop();
        }}
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar pt-1 ${guessed > 0 ? 'pb-14' : 'pb-1'}`}
      >
        {placedMarks.under.get(-1)?.map((mark) => <PauseRow key={mark.pause.start} mark={mark} onPause={cutPause} />)}
        {Array.from({ length: Math.ceil(lines.length / GROUP) }, (_, g) => {
          const first = g * GROUP;
          const here = pick !== null && pick.from.line < first + GROUP && pick.to.line >= first;
          const last = first + GROUP - 1;
          const saying = now !== null && groupAt(now.line) === first;
          return (
            <LineGroup
              key={first}
              lines={lines}
              first={first}
              voice={voice}
              cuts={cutLetters}
              fromLine={here ? Math.max(first, pick.from.line) : -1}
              fromWord={here && pick.from.line >= first ? pick.from.word : 0}
              toLine={here ? Math.min(last, pick.to.line) : -1}
              toWord={here ? (pick.to.line <= last ? pick.to.word : lines[last][voice].length - 1) : 0}
              nowLine={saying ? now.line : -1}
              nowWord={saying ? now.word : -1}
              filler={fillerLetters}
              marks={placedMarks}
              onSeek={seekTo}
              onPause={cutPause}
            />
          );
        })}
      </div>
      {/* Over the foot of the words, which scroll clear of it: it goes by itself when the timing is done, and no word moves */}
      {guessed > 0 && (
        <div className="relative h-0 shrink-0 z-10">
        <div role="status" className="absolute inset-x-0 bottom-0 px-3 py-1.5 border-t border-black bg-slate-900 text-[11px] leading-snug text-amber-300/90">
          {voice === 'dub' && timing.status === 'timing'
            ? `Finding where the dub says each word: ${guessed} line${guessed === 1 ? '' : 's'} left. Cuts there may be a little off until then.`
            : `${guessed} line${guessed === 1 ? ' has' : 's have'} no measured word times: a cut there may be a little off.`}
          {voice === 'dub' && timing.status === 'failed' && (
            <button type="button" onClick={timing.retry} className="ml-1.5 underline underline-offset-2 hover:text-amber-200 cursor-default">
              Try again
            </button>
          )}
        </div>
        </div>
      )}
      <div className="@container h-[34px] shrink-0 flex items-center gap-2 pl-3 pr-1.5 border-t border-black text-[11px] text-slate-400 whitespace-nowrap min-w-0">
        <span>
          Cut out <b className="font-mono font-medium text-slate-100 tabular-nums">{out < 60 ? secondsOf(out) : clockOf(out)}</b>
        </span>
        <span title="How long the MP4 is with these cuts">
          MP4 <b className="font-mono font-medium text-slate-100 tabular-nums">{clockOf(keptLength(trim) + leadIn)}</b>
        </span>
        <span className="flex-1" />
        {out > 0 && (
          <button
            type="button"
            onClick={() => save(putAllBack(trim, length))}
            title="Every piece of V1 cut out in between, back in the MP4 (also those cut on the timeline). In and Out stay."
            aria-label="Put all back"
            className="h-6 px-1.5 rounded-md flex items-center gap-1.5 text-slate-300 hover:text-white hover:bg-white/[0.08] cursor-default"
          >
            <Undo2 className="w-3.5 h-3.5 @min-[17rem]:hidden" />
            <span className="hidden @min-[17rem]:inline">Put all back</span>
          </button>
        )}
      </div>
      {pick &&
        popAt &&
        spans.length > 0 &&
        createPortal(
          <div ref={pop} role="toolbar" aria-label="Picked words" className="fixed z-[60] flex flex-col p-1 rounded-[7px] bg-[#2a2c31] text-[11.5px] text-slate-100 shadow-[0_10px_30px_#000b,0_0_0_1px_#fff2]" style={{ left: popAt.x, top: popAt.y }}>
            <div className="flex gap-0.5">
              <button type="button" onClick={cutPicked} className="h-[26px] px-2.5 rounded-[5px] flex items-center gap-1.5 hover:bg-slate-700 cursor-default">
                {allOut ? <Undo2 className="w-3.5 h-3.5" /> : <Scissors className="w-3.5 h-3.5" />}
                {allOut ? 'Put back' : 'Cut out'}
                <kbd className="font-mono text-[10.5px] text-slate-400">Del</kbd>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSeek(spans[0].start);
                  if (!clock.isPlaying) onTogglePlay();
                }}
                title={allOut ? 'Play from here: what is cut out is jumped over' : 'Play from the first picked word'}
                className="h-[26px] px-2.5 rounded-[5px] flex items-center gap-1.5 hover:bg-slate-700 cursor-default"
              >
                <Play className="w-3.5 h-3.5" /> Play
              </button>
            </div>
            {dubTaken > 0 && (
              <p className="px-2.5 pb-1 pt-0.5 text-[11px] text-amber-300">
                Also cuts {dubTaken} word{dubTaken === 1 ? '' : 's'} of the dub said at that time
              </p>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
