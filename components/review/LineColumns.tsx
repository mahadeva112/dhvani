import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AudioSegment } from '../../types';
import type { SyncPreviewUnit } from '../../services/syncService';
import { sourceChunksOf, type SourceChunk } from '../../services/linePlaces';
import { FIT_TEXT_MIN_WIDTH_PX, FitText } from '../FitText';
import { hueOf, withAlpha } from '../lineColors';

/**
 * Review's lanes, a column per line (user's pick, 2026-12-27): each line's
 * wave, its original words and its dub stand on one faint bed of the line's
 * colour, as wide as the original speaks. A dub shorter than that leaves the
 * bed empty at its end, a longer one sticks out of it, so how it fits is seen
 * without reading a number. No borders, no dashes; the number once, the
 * seconds when pointed at or picked. One view (Bars) since 2026-12-27: Wave
 * and Blocks showed less of the same and were taken out.
 */

/**
 * The rows, in pixels. `wave`: the original's wave under the line numbers,
 * drawn in `waveBox`; `words`: its words; `dub`: the dub, each line's clip
 * `clip.top` down in it and `clip.height` tall.
 */
export const LANE_ROWS = { wave: 64, waveBox: { top: 18, height: 46 }, words: 40, dub: 64, clip: { top: 2, height: 56 } } as const;

/**
 * Zoomed out past this many pixels a second, no line's words are written (a
 * few would fit, tiny, and most not): the lanes are read by zooming in.
 */
export const WORDS_PX_PER_SECOND = 14;
/** How far a bed reaches past its line's speech on each side, in pixels, where the lines either side leave room. */
const BED_PX = 5;
/** About how wide a digit of a column's number is, and what stands either side of it, in pixels. */
const DIGIT_PX = 7;
const NUMBER_PAD_PX = 12;
/** A column's seconds need about this much beside its number, in pixels: with less they get a ground of their own. */
const TIME_PX = 72;

/** Each cue's number in Review's list. */
export const cueNumbersOf = (segments: AudioSegment[] | undefined) => new Map(segments?.map((seg, i) => [String(seg.id), i + 1]));
/** A line's cues as the list numbers them: its first and, when it joins several, its last. */
export const cueRange = (unit: Pick<SyncPreviewUnit, 'cueIds'>, numbers: Map<string, number>): [string, string?] | null => {
  const own = unit.cueIds.flatMap((id) => numbers.get(String(id)) ?? []);
  if (!own.length) return null;
  const [first, last] = [Math.min(...own), Math.max(...own)];
  return first === last ? [String(first)] : [String(first), String(last)];
};

/** The lane's width in pixels, read off a hidden child of it. */
export const useLaneWidth = () => {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const laneRef = useRef<HTMLElement | null>(null);
  const probe = useCallback((el: HTMLSpanElement | null) => {
    observer.current?.disconnect();
    const lane = (laneRef.current = el?.parentElement ?? null);
    if (!lane) return;
    observer.current = new ResizeObserver(() => setWidth(lane.clientWidth));
    observer.current.observe(lane);
    setWidth(lane.clientWidth);
  }, []);
  // Near the track's ends the lane is drawn narrower or wider as it scrolls. The observer tells it
  // a frame late, and for that frame the words were laid out, and sized, for the width before.
  useLayoutEffect(() => {
    if (laneRef.current) setWidth(laneRef.current.clientWidth);
  });
  return [probe, width] as const;
};

/**
 * The lines' beds behind every row of the lanes, each with its cue's number in
 * the list above (129, or 129–130 where Sync joins two) and, while pointed at
 * or picked, its seconds: the dub's over the original's, and how far it runs
 * past its room.
 */
export const LineColumns: React.FC<{
  units: SyncPreviewUnit[];
  segments: AudioSegment[];
  windowStart: number;
  windowSeconds: number;
  numbers: boolean;
  currentKey?: string | null;
  selectedKey?: string | null;
}> = React.memo(({ units, segments, windowStart, windowSeconds, numbers, currentKey, selectedKey }) => {
  const cueNumbers = useMemo(() => cueNumbersOf(segments), [segments]);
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
        // Both its cues' numbers where they fit, else the first; none in a sliver.
        const range = cueRange(u, cueNumbers);
        const label = [range?.join('–'), range?.[0]].find((text) => text && wide >= text.length * DIGIT_PX + NUMBER_PAD_PX);
        const time = (
          <span
            className={`ml-auto rounded px-1 tabular-nums text-slate-200 transition-opacity duration-100 group-data-[hot]/line:opacity-100 ${u.key === selectedKey ? '' : 'opacity-0'} ${
              wide < (numbers && label ? label.length * DIGIT_PX : 0) + TIME_PX ? 'bg-slate-950' : ''
            }`}
          >
            {u.estimate.toFixed(1)} / {(u.srcEnd - u.srcStart).toFixed(1)} s{over > 0 && <span className="text-rose-300"> · +{over.toFixed(1)}</span>}
          </span>
        );
        return (
          <span key={u.key} data-line={u.key} data-from={u.srcStart} data-to={u.srcEnd} className="group/line contents">
            <span className="absolute inset-y-[3px] rounded-[10px]" style={{ ...box, background: withAlpha(hue, 0.075) }} />
            {/* The line being heard stands in a white light; one pointed at in half of it. */}
            <span
              className={`absolute inset-y-[3px] rounded-[10px] bg-white/[0.065] transition-opacity duration-200 ${u.key === currentKey ? '' : 'opacity-0 group-data-[hot]/line:opacity-50'}`}
              style={box}
            />
            {wide >= 2 * NUMBER_PAD_PX && (
              <span
                className={`absolute top-[7px] flex items-center gap-2 pl-[7px] pr-1 text-[11px] leading-[14px] whitespace-nowrap group-data-[hot]/line:z-20 ${u.key === selectedKey ? 'z-20' : 'z-10'}`}
                style={box}
              >
                {numbers && label && (
                  <span className="font-semibold tabular-nums" style={{ color: hue }}>
                    {label}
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

/** What a cue says in the original language. */
const sourceTextOf = (seg: AudioSegment) => (seg.textSource ?? seg.originalText ?? seg.text ?? '').trim();
/** A line's cues, and what the speaker says in it, a phrase per stretch between two of their pauses. */
const phrasesOf = (units: SyncPreviewUnit[], segments: AudioSegment[]) => {
  const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
  return units.map((u) => ({ unit: u, chunks: sourceChunksOf(u, u.cueIds.map((id) => byId.get(String(id))).filter((seg): seg is AudioSegment => Boolean(seg))) }));
};

/** Under this many pixels a silence has no room for its seconds; under the next, none for the lines either side of them. */
const SILENCE_MIN_PX = 28;
const SILENCE_LINES_PX = 42;
/**
 * How long the original speaker stops, written in the silence itself: on the
 * middle of the wave, where nothing is drawn, a thin line either side when
 * there is room (the Pauses layer).
 */
export const SourcePauses: React.FC<{ units: SyncPreviewUnit[]; segments: AudioSegment[]; windowStart: number; windowSeconds: number }> = React.memo(({ units, segments, windowStart, windowSeconds }) => {
  const [probe, width] = useLaneWidth();
  const pxPerSecond = windowSeconds > 0 ? width / windowSeconds : 0;
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  const end = windowStart + windowSeconds;
  const silences = useMemo(
    () => phrasesOf(units, segments).flatMap(({ unit, chunks }) => chunks.slice(1).map((c, i) => ({ id: `${unit.key}-${i}`, from: chunks[i].to, to: c.from }))),
    [units, segments]
  );
  const { top, height } = LANE_ROWS.waveBox;
  return (
    <>
      <span ref={probe} aria-hidden="true" className="hidden" />
      {silences
        .filter((s) => s.to >= windowStart && s.from <= end && (s.to - s.from) * pxPerSecond >= SILENCE_MIN_PX)
        .map((s) => {
          const lines = (s.to - s.from) * pxPerSecond >= SILENCE_LINES_PX && <span className="flex-1 h-px bg-slate-400/40" />;
          return (
            <span
              key={s.id}
              className="absolute flex items-center justify-center gap-[5px] px-1 -translate-y-1/2 text-[11px] leading-[14px] tabular-nums text-slate-400"
              style={{ left: `${pct(s.from)}%`, width: `${pct(s.to) - pct(s.from)}%`, top: top + height / 2 }}
            >
              {lines}
              {(s.to - s.from).toFixed(1)}
              {lines}
            </span>
          );
        })}
    </>
  );
});
SourcePauses.displayName = 'SourcePauses';

/** A phrase's words stop this many seconds before the next one starts. */
const WORDS_GAP_SECONDS = 0.12;

/**
 * The original's words on its own clock, under its wave, plain on their
 * line's column: a phrase per stretch between two of the speaker's pauses
 * (sourceChunksOf), starting where it is said. The pause after it is room for
 * its words, so a short phrase isn't written small. A line without word
 * timings is one phrase; a cue in no line is grey.
 */
export const SourceLineLane: React.FC<{
  units: SyncPreviewUnit[];
  segments: AudioSegment[];
  windowStart: number;
  windowSeconds: number;
  currentKey?: string | null;
}> = React.memo(({ units, segments, windowStart, windowSeconds, currentKey }) => {
  const [probe, width] = useLaneWidth();
  const pxPerSecond = windowSeconds > 0 ? width / windowSeconds : 0;
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  const readable = pxPerSecond >= WORDS_PX_PER_SECOND;
  // Each line's phrases, and the cues no line holds, worked out once per set of lines.
  const lines = useMemo(() => {
    const held = new Set<string>();
    const drawn = phrasesOf(units, segments).map(({ unit: u, chunks }) => {
      u.cueIds.forEach((id) => held.add(String(id)));
      return { key: u.key, index: u.index as number | null, from: Math.min(u.srcStart, chunks[0].from), to: Math.max(u.srcEnd, chunks[chunks.length - 1].to), chunks };
    });
    const loose = segments
      .filter((seg) => !held.has(String(seg.id)) && sourceTextOf(seg))
      .map((seg) => ({
        key: `cue-${seg.id}`,
        index: null,
        from: seg.startTime,
        to: seg.endTime,
        chunks: [{ from: seg.startTime, to: seg.endTime, text: sourceTextOf(seg) }] as SourceChunk[],
      }));
    return [...drawn, ...loose];
  }, [units, segments]);
  const end = windowStart + windowSeconds;
  return (
    <>
      <span ref={probe} aria-hidden="true" className="hidden" />
      {lines
        .filter((l) => l.to >= windowStart && l.from <= end && l.to > l.from)
        .map((l) => {
          const hue = l.index === null ? '#8b8e98' : hueOf(l.index);
          return (
            <React.Fragment key={l.key}>
              {l.chunks.map((c, n) => {
                const next = l.chunks[n + 1];
                // The pause is the words' to use.
                const until = next ? Math.max(c.to, next.from - WORDS_GAP_SECONDS) : c.to;
                return (
                  <React.Fragment key={n}>
                    {/* Too narrow to read at this zoom: no text, as FitText would hide it anyway */}
                    {readable && (until - c.from) * pxPerSecond >= FIT_TEXT_MIN_WIDTH_PX && (
                      <FitText
                        className={`transition-colors duration-200 ${l.key === currentKey ? 'text-slate-50' : 'text-slate-400'}`}
                        style={{ left: `calc(${pct(c.from)}% + 3px)`, width: `calc(${pct(until) - pct(c.from)}% + ${next ? -3 : 1}px)`, top: 2, height: 37 }}
                        lineHeight={1.32}
                        fitKey={c.text}
                      >
                        {c.text}
                      </FitText>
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
