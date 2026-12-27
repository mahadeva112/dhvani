import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AudioSegment } from '../../types';
import type { SyncPreviewUnit } from '../../services/syncService';
import { sourceChunksOf, type PauseMeet, type SourceChunk } from '../../services/linePlaces';
import { FIT_TEXT_MIN_WIDTH_PX, FitText } from '../FitText';
import { hueOf, tintOf, withAlpha } from '../lineColors';

/**
 * Review's lanes, a column per line (user's pick, 2026-12-27): each line's
 * wave, its original words and its dub stand on one faint bed of the line's
 * colour, as wide as the original speaks. A dub shorter than that leaves the
 * bed empty at its end, a longer one sticks out of it, so how it fits is seen
 * without reading a number. No borders, no dashes; the number once, the
 * seconds when pointed at or picked.
 */

/** How Review's lanes draw the lines. */
export type LaneView = 'wave' | 'blocks' | 'bars';

/**
 * Each view's rows, in pixels. `source`: the original on top (its wave, or its
 * words in Blocks); `words`: its words under the wave (Bars); `dub`: the dub,
 * each line's clip `clip.top` down in it and `clip.height` tall.
 */
export const LANE_ROWS: Record<LaneView, { source: number; words: number; dub: number; clip: { top: number; height: number } }> = {
  wave: { source: 59, words: 0, dub: 53, clip: { top: 1, height: 48 } },
  blocks: { source: 50, words: 0, dub: 62, clip: { top: 2, height: 56 } },
  bars: { source: 64, words: 40, dub: 64, clip: { top: 2, height: 56 } },
};
/** The original's wave in its row, under the line numbers. In Wave only its upper half, standing on the line the dub hangs from. */
export const WAVE_BOX = { wave: { top: 21, height: 37, up: true }, bars: { top: 18, height: 46, up: false } } as const;

/**
 * Zoomed out past this many pixels a second, no line's words are written (a
 * few would fit, tiny, and most not) and a phrase has one mark for its time,
 * not one a word: the lanes are read by zooming in.
 */
export const WORDS_PX_PER_SECOND = 14;
/** How far a bed reaches past its line's speech on each side, in pixels, where the lines either side leave room. */
const BED_PX = 5;
/** Under this width, in pixels, a column has no room for its number. */
const NUMBER_MIN_PX = 26;
/** Under this width, in pixels, a column's seconds would run into its number: they get a ground of their own. */
const TIME_MIN_PX = 88;

/** The lane's width in pixels, read off a hidden child of it. */
export const useLaneWidth = () => {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const probe = useCallback((el: HTMLSpanElement | null) => {
    observer.current?.disconnect();
    const lane = el?.parentElement;
    if (!lane) return;
    observer.current = new ResizeObserver(() => setWidth(lane.clientWidth));
    observer.current.observe(lane);
    setWidth(lane.clientWidth);
  }, []);
  return [probe, width] as const;
};

/** Which word of the lanes this is, shared by the word and its mark: they light together (ReviewWaveformPlayer). */
export const wordKey = (line: string, lane: 'source' | 'dub', index: number) => `${line}|${lane}|${index}`;
/** A word that lights while it is said or pointed at. */
export const WORD_CLASS =
  'rounded-[3px] transition-colors duration-100 data-[hot]:bg-white/15 data-[hot]:text-white data-[said]:bg-white/15 data-[said]:text-white data-[hot]:shadow-[0_0_0_2px_rgb(255_255_255/0.15)] data-[said]:shadow-[0_0_0_2px_rgb(255_255_255/0.15)]';

/** A word's time, as a small mark on the middle of the lanes (Blocks). `word` ties it to its word. */
export const WordMark: React.FC<{ left: string; width: string; top: number; hue: string; word?: string; from?: number; to?: number }> = ({ left, width, top, hue, word, from, to }) => (
  <span
    aria-hidden="true"
    data-word={word}
    data-from={from}
    data-to={to}
    className="absolute h-1.5 rounded-full opacity-60 pointer-events-none transition-opacity duration-100 data-[hot]:opacity-100 data-[hot]:!bg-white data-[said]:opacity-100 data-[said]:!bg-white"
    style={{ left, top, width: `max(3px, calc(${width} - 1.5px))`, background: tintOf(hue, 0.15) }}
  />
);

/**
 * The lines' beds behind every row of the lanes (`place` lanes), each with its
 * number and, while pointed at or picked, its seconds: the dub's over the
 * original's, and how far it runs past its room. In Blocks the words start at
 * the top, so the number is with them and the seconds stand over the column,
 * on the ruler (`place` ruler).
 */
export const LineColumns: React.FC<{
  units: SyncPreviewUnit[];
  windowStart: number;
  windowSeconds: number;
  look: LaneView;
  place: 'lanes' | 'ruler';
  numbers: boolean;
  currentKey?: string | null;
  selectedKey?: string | null;
}> = React.memo(({ units, windowStart, windowSeconds, look, place, numbers, currentKey, selectedKey }) => {
  const [probe, width] = useLaneWidth();
  const pxPerSecond = windowSeconds > 0 ? width / windowSeconds : 0;
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  const end = windowStart + windowSeconds;
  /** A bed's reach toward the line beside it: half the gap between them at most, so two beds never touch. */
  const reach = (gap: number | undefined) => (gap === undefined ? BED_PX : Math.max(0, Math.min(BED_PX, (gap * pxPerSecond) / 2 - 1)));
  return (
    <>
      <span ref={probe} aria-hidden="true" className="hidden" />
      {units.map((u, i) => {
        if (u.srcEnd < windowStart || u.srcStart > end) return null;
        const wide = (u.srcEnd - u.srcStart) * pxPerSecond;
        const before = reach(i > 0 ? u.srcStart - units[i - 1].srcEnd : undefined);
        const after = reach(i + 1 < units.length ? units[i + 1].srcStart - u.srcEnd : undefined);
        const box: React.CSSProperties = { left: `calc(${pct(u.srcStart)}% - ${before}px)`, width: `calc(${pct(u.srcEnd) - pct(u.srcStart)}% + ${before + after}px)` };
        const hue = hueOf(u.index);
        const over = u.status === 'long' ? u.estimate - u.slot : 0;
        const time = (
          <span
            className={`ml-auto rounded px-1 tabular-nums text-slate-200 transition-opacity duration-100 group-data-[hot]/line:opacity-100 ${u.key === selectedKey ? '' : 'opacity-0'} ${
              place === 'ruler' ? 'bg-slate-900 pl-5' : wide < TIME_MIN_PX ? 'bg-slate-950' : ''
            }`}
          >
            {u.estimate.toFixed(1)} / {(u.srcEnd - u.srcStart).toFixed(1)} s{over > 0 && <span className="text-rose-300"> · +{over.toFixed(1)}</span>}
          </span>
        );
        return (
          <span key={u.key} data-line={u.key} data-from={u.srcStart} data-to={u.srcEnd} className="group/line contents">
            {place === 'lanes' && (
              <>
                <span className="absolute inset-y-[3px] rounded-[10px]" style={{ ...box, background: withAlpha(hue, 0.075) }} />
                {/* The line being heard stands in a white light; one pointed at in half of it. */}
                <span
                  className={`absolute inset-y-[3px] rounded-[10px] bg-white/[0.065] transition-opacity duration-200 ${u.key === currentKey ? '' : 'opacity-0 group-data-[hot]/line:opacity-50'}`}
                  style={box}
                />
              </>
            )}
            {place === 'ruler'
              ? wide >= FIT_TEXT_MIN_WIDTH_PX && (
                  <span className="absolute inset-y-0 z-10 flex items-center font-sans text-[11px] whitespace-nowrap" style={box}>
                    {time}
                  </span>
                )
              : look !== 'blocks' &&
                wide >= NUMBER_MIN_PX && (
                  <span
                    className={`absolute top-[7px] flex items-center gap-2 pl-[7px] pr-1 text-[11px] leading-[14px] whitespace-nowrap group-data-[hot]/line:z-20 ${u.key === selectedKey ? 'z-20' : 'z-10'}`}
                    style={box}
                  >
                    {numbers && (
                      <span className="font-semibold tabular-nums" style={{ color: hue }}>
                        {u.index + 1}
                      </span>
                    )}
                    {time}
                  </span>
                )}
          </span>
        );
      })}
    </>
  );
});
LineColumns.displayName = 'LineColumns';

/** What the dub does at one of the original's pauses, as its length in Bars says it. */
const SPLIT_NOTE: Record<PauseMeet, string> = {
  cut: 'Sync cuts the dub line here',
  read: "the dub has its mark here but Sync doesn't cut: it reads on",
  none: 'the dub line has no mark for it (edited, or translated before pauses were marked): translate it again to split it here too',
};

/** What a cue says in the original language. */
const sourceTextOf = (seg: AudioSegment) => (seg.textSource ?? seg.originalText ?? seg.text ?? '').trim();
const SPOKEN = /[\p{L}\p{N}]/u;
/** A phrase's words stop this many seconds before the next one starts. */
const WORDS_GAP_SECONDS = 0.12;

type TimedWord = { text: string; from: number; to: number };

/**
 * The original's words on its own clock, plain on their line's column: a
 * phrase per stretch between two of the speaker's pauses (sourceChunksOf),
 * starting where it is said. The pause after it is room for its words, so a
 * short phrase isn't written small. Bars: a row under the wave. Blocks: in the
 * wave's place, with a mark under them for the time each word takes; a word
 * and its mark light together. A line without word timings is one phrase; a
 * cue in no line is grey.
 */
export const SourceLineLane: React.FC<{
  units: SyncPreviewUnit[];
  segments: AudioSegment[];
  windowStart: number;
  windowSeconds: number;
  look: 'blocks' | 'bars';
  /** Line numbers, before each line's words in Blocks (its column has them in the other views). */
  numbers?: boolean;
  /** How long each pause is, and what the dub does there (the Pauses layer). */
  pauses?: boolean;
  currentKey?: string | null;
}> = React.memo(({ units, segments, windowStart, windowSeconds, look, numbers = false, pauses = false, currentKey }) => {
  const [probe, width] = useLaneWidth();
  const pxPerSecond = windowSeconds > 0 ? width / windowSeconds : 0;
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  const readable = pxPerSecond >= WORDS_PX_PER_SECOND;
  const marks = look === 'blocks' && readable;
  // Each line's phrases and words, and the cues no line holds, worked out once per set of lines.
  const lines = useMemo(() => {
    const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
    const held = new Set<string>();
    const drawn = units.map((u) => {
      const cues = u.cueIds.map((id) => byId.get(String(id))).filter((seg): seg is AudioSegment => Boolean(seg));
      cues.forEach((seg) => held.add(String(seg.id)));
      const words: TimedWord[] = cues
        .flatMap((seg) => seg.words || [])
        .filter((w) => SPOKEN.test(String(w.text ?? '')) && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
        .map((w) => ({ text: String(w.text).trim(), from: w.start, to: w.end }))
        .sort((a, b) => a.from - b.from);
      const chunks = sourceChunksOf(u, cues);
      return { key: u.key, index: u.index as number | null, from: Math.min(u.srcStart, chunks[0].from), to: Math.max(u.srcEnd, chunks[chunks.length - 1].to), words, chunks };
    });
    const loose = segments
      .filter((seg) => !held.has(String(seg.id)) && sourceTextOf(seg))
      .map((seg) => ({
        key: `cue-${seg.id}`,
        index: null,
        from: seg.startTime,
        to: seg.endTime,
        words: [] as TimedWord[],
        chunks: [{ from: seg.startTime, to: seg.endTime, text: sourceTextOf(seg) }] as SourceChunk[],
      }));
    return [...drawn, ...loose];
  }, [units, segments, look]);
  const end = windowStart + windowSeconds;
  return (
    <>
      <span ref={probe} aria-hidden="true" className="hidden" />
      {lines
        .filter((l) => l.to >= windowStart && l.from <= end && l.to > l.from)
        .map((l) => {
          const hue = l.index === null ? '#8b8e98' : hueOf(l.index);
          let said = 0;
          return (
            <React.Fragment key={l.key}>
              {l.chunks.map((c, n) => {
                const next = l.chunks[n + 1];
                // The pause is the words' to use, unless its length is written in it.
                const until = next && !pauses ? Math.max(c.to, next.from - WORDS_GAP_SECONDS) : c.to;
                const words = l.words.filter((w) => w.from >= c.from - 1e-6 && w.to <= c.to + 1e-6);
                const first = said;
                said += words.length;
                const number = look === 'blocks' && numbers && l.index !== null && n === 0;
                const from = `calc(${pct(c.from)}% + 3px)`;
                return (
                  <React.Fragment key={n}>
                    {/* Too narrow to read at this zoom: no text, as FitText would hide it anyway */}
                    {readable && (until - c.from) * pxPerSecond >= FIT_TEXT_MIN_WIDTH_PX && (
                      <FitText
                        className={`transition-colors duration-200 ${l.key === currentKey ? 'text-slate-50' : 'text-slate-400'}`}
                        style={{ left: from, width: `calc(${pct(until) - pct(c.from)}% + ${next ? -3 : 1}px)`, top: look === 'blocks' ? 5 : 2, height: look === 'blocks' ? 35 : 37 }}
                        lineHeight={1.32}
                        fitKey={`${c.text}|${number}|${marks}`}
                      >
                        {number && (
                          <span className="mr-1 text-[0.92em] font-semibold tabular-nums" style={{ color: hue }}>
                            {(l.index as number) + 1}
                          </span>
                        )}
                        {marks && words.length
                          ? words.map((w, k) => (
                              <React.Fragment key={k}>
                                {k > 0 && ' '}
                                <span data-word={wordKey(l.key, 'source', first + k)} data-from={w.from} data-to={w.to} className={`${WORD_CLASS} pointer-events-auto`}>
                                  {w.text}
                                </span>
                              </React.Fragment>
                            ))
                          : c.text}
                      </FitText>
                    )}
                    {look === 'blocks' &&
                      (marks && words.length ? (
                        words.map((w, k) => (
                          <WordMark
                            key={k}
                            left={`${pct(w.from)}%`}
                            width={`${pct(w.to) - pct(w.from)}%`}
                            top={42}
                            hue={hue}
                            word={wordKey(l.key, 'source', first + k)}
                            from={w.from}
                            to={w.to}
                          />
                        ))
                      ) : (
                        <WordMark left={`${pct(c.from)}%`} width={`${pct(c.to) - pct(c.from)}%`} top={42} hue={hue} />
                      ))}
                    {pauses && next && look === 'bars' && (
                      <span
                        title={`The original pauses ${(next.from - c.to).toFixed(2)} s here; ${SPLIT_NOTE[c.after?.meet ?? 'cut']}`}
                        className="absolute inset-y-0 flex items-center justify-center pointer-events-auto"
                        style={{ left: `${pct(c.to)}%`, width: `${Math.max(0.1, pct(next.from) - pct(c.to))}%` }}
                      >
                        {(next.from - c.to) * pxPerSecond >= 18 && (
                          <span className={`text-[10px] leading-none tabular-nums ${c.after?.meet === 'cut' || !c.after ? 'text-cyan-300' : 'text-slate-500'}`}>{(next.from - c.to).toFixed(1)}</span>
                        )}
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </React.Fragment>
          );
        })}
    </>
  );
});
SourceLineLane.displayName = 'SourceLineLane';
