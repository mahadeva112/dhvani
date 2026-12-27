// Review's lanes in the real player (Wave, Blocks, Bars), on a few made-up
// lines and a made-up voice: a short dub, a long one, one with no pause marks,
// one that reads on through a pause. Lines can be moved, stretched, cut and
// typed in as in Review; nothing is saved. Open bench/review-lanes.html on the
// Vite dev server (launch config "bench").
// Nothing here reaches the app's build: Vite builds index.html only.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ReviewWaveformPlayer } from '../components/ReviewWaveformPlayer';
import { DubEstimateLane, LaneViewSwitch, PauseTicksLane, useLaneView, type PlaceDrag, type StretchDraft } from '../components/SyncPreviewPanel';
import { LineColumns, SourceLineLane } from '../components/review/LineColumns';
import { hueOf } from '../components/lineColors';
import { withCut, withLinePlaces, withLineRate, withLineRates, withPartStart } from '../services/linePlaces';
import type { SyncPreview, SyncPreviewUnit } from '../services/syncService';
import type { AudioSegment } from '../types';

/** Phrases of the original ([from, to, words]), the dub with its pause marks, and the dub's likely seconds. */
const LINES: { src: [number, number, string][]; dub: string; seconds: number }[] = [
  { src: [[1, 3.9, 'This phase of the year,'], [4.4, 7, 'however, offers a tremendous opportunity'], [7.4, 8.8, 'for the inner transformation.']], dub: 'साल के इस दौर में भीतरी रूपांतरण का ज़बरदस्त मौका मिलता है।', seconds: 3.6 },
  { src: [[9.6, 10.22, 'This is why'], [10.76, 13.94, 'Margazhi is a month of intensified sadhana.']], dub: 'इसीलिए [pause 0.5s] मार्गली में लोग और गहराई से साधना करते हैं।', seconds: 3.8 },
  { src: [[14.4, 17.14, 'Rather than slipping into physical lethargy']], dub: 'शरीर में आलस आ जाए,', seconds: 1.4 },
  { src: [[17.85, 19.05, 'or mental dullness,']], dub: 'या मन सुस्त हो जाए,', seconds: 1.3 },
  { src: [[19.75, 22.67, 'one can use this time towards establishing']], dub: 'ऐसा होने के बजाय, भीतर स्थिरता की ओर बढ़ा जा सकता है,', seconds: 4.2 },
  { src: [[23.4, 25.7, 'a certain stability within.']], dub: 'एक ठहराव की ओर।', seconds: 1.6 },
  { src: [[26.1, 28.6, 'If you do the right things'], [29.2, 31.4, 'the right things will happen to you.']], dub: 'अगर आप सही चीज़ें करते हैं, तो आपके साथ भी सही ही होगा।', seconds: 5.1 },
];
const REPEATS = Math.max(1, Number(new URLSearchParams(location.search).get('repeat')) || 4);
const LOOP_SECONDS = 32;
const TOTAL = LOOP_SECONDS * REPEATS;

const makeSegments = (): AudioSegment[] =>
  Array.from({ length: REPEATS }, (_, n) =>
    LINES.map(({ src, dub }, i) => {
      const at = n * LOOP_SECONDS;
      const words = src.flatMap(([from, to, text]) => {
        const list = text.split(' ');
        const letters = list.reduce((sum, w) => sum + w.length + 1, 0);
        let t = from + at;
        return list.map((w) => {
          const long = ((to - from) * (w.length + 1)) / letters;
          const word = { text: w, start: t, end: t + long * 0.92 };
          t += long;
          return word;
        });
      });
      const bare = dub.replace(/\s*\[pause [\d.]+s\]\s*/g, ' ');
      return {
        id: n * LINES.length + i + 1,
        startTime: src[0][0] + at,
        endTime: src[src.length - 1][1] + at,
        speaker: 'Speaker 1',
        textSource: src.map((c) => c[2]).join(' '),
        originalText: src.map((c) => c[2]).join(' '),
        textTarget: bare,
        targetText: bare,
        ...(bare !== dub && { pausedTarget: dub }),
        words,
      } as unknown as AudioSegment;
    })
  ).flat();

const makePreview = (segments: AudioSegment[]): SyncPreview => {
  const units = segments.map((seg, i): SyncPreviewUnit => {
    const { seconds } = LINES[i % LINES.length];
    const next = segments[i + 1]?.startTime ?? null;
    const text = String(seg.textTarget);
    const slot = (next ?? seg.endTime + 1) - seg.startTime - 0.1;
    const estimate = (seconds * text.length) / LINES[i % LINES.length].dub.replace(/\s*\[pause [\d.]+s\]\s*/g, ' ').length;
    const spoken = seg.endTime - seg.startTime;
    const overflow = Math.max(0, estimate - slot);
    return {
      index: i,
      key: String(seg.id),
      cueIds: [seg.id],
      text,
      sourceText: String(seg.textSource),
      speaker: seg.speaker,
      srcStart: seg.startTime,
      srcEnd: seg.endTime,
      nextStart: next,
      slot,
      spoken,
      read: estimate,
      estimate,
      overflow,
      underflow: estimate < spoken * 0.7 ? spoken - estimate : 0,
      status: overflow > 0.3 ? 'long' : estimate > slot * 0.92 ? 'tight' : estimate < spoken * 0.7 ? 'short' : 'fits',
      targetChars: text.length,
    };
  });
  return { precision: 'phrase', charsPerSecond: 14, placedShare: 1, units, summary: { lines: units.length, fits: 0, tight: 0, long: 0, short: 0, maxOverflow: 0 } };
};

/** A made-up voice: a few swells to each word, quiet between. */
const makeVoice = (segments: AudioSegment[]) => {
  const rate = 16000;
  const buffer = new AudioBuffer({ numberOfChannels: 1, length: TOTAL * rate, sampleRate: rate });
  const data = buffer.getChannelData(0);
  let seed = 9;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const seg of segments)
    for (const w of seg.words ?? []) {
      const beats = Math.max(1, Math.round((w.end - w.start) / 0.18));
      const long = (w.end - w.start) / beats;
      for (let b = 0; b < beats; b++) {
        const loud = (b ? 0.3 : 0.5) + random() * 0.4;
        const from = Math.floor((w.start + b * long) * rate);
        const count = Math.floor(long * rate);
        for (let i = 0; i < count; i++) data[from + i] = loud * Math.sin((Math.PI * i) / count) ** 0.8 * (random() * 2 - 1);
      }
    }
  return buffer;
};

function Bench() {
  const [segments, setSegments] = useState(makeSegments);
  const voice = useMemo(() => makeVoice(makeSegments()), []);
  const [view, setView] = useLaneView();
  const [picked, setPicked] = useState<string | null>(null);
  const [placeDrag, setPlaceDrag] = useState<PlaceDrag | null>(null);
  const [stretchDraft, setStretchDraft] = useState<StretchDraft | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(11.5);
  const clock = useRef({ at: 11.5, since: 0 });
  const live = useCallback(() => (playing ? clock.current.at + (performance.now() - clock.current.since) / 1000 : clock.current.at), [playing]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => (live() >= TOTAL ? setPlaying(false) : setTime(live())), 250);
    return () => window.clearInterval(timer);
  }, [playing, live]);
  const seek = (t: number) => {
    clock.current = { at: t, since: performance.now() };
    setTime(t);
  };
  const preview = useMemo(() => {
    const draft = placeDrag ?? (stretchDraft?.start !== undefined ? { key: stretchDraft.key, part: 0, start: stretchDraft.start ?? null } : null);
    return withLinePlaces(withLineRates(makePreview(segments), segments, stretchDraft), segments, draft, null) as SyncPreview;
  }, [segments, placeDrag, stretchDraft]);
  const { units } = preview;
  const spans = useMemo(() => units.map((u) => ({ from: u.srcStart, to: u.srcEnd, color: hueOf(u.index) })), [units]);
  const heardAt = (t: number) => units.find((u) => t >= u.srcStart && t < Math.max(u.nextStart ?? -Infinity, u.srcEnd))?.key ?? null;
  /** The lanes' clock counts whole tenths (lineLitAt in ExpressDubWizard). */
  const litAt = (t: number) => heardAt(t + 0.099);
  const heard = heardAt(time);
  useEffect(() => setPicked(heard), [heard]);
  const place = (unit: SyncPreviewUnit, change: (was: any) => any) =>
    setSegments((was) =>
      was.map((seg) => {
        if (String(seg.id) !== unit.key) return seg;
        const { dubPlace, ...rest } = seg;
        const next = change(dubPlace ?? null);
        return (next ? { ...rest, dubPlace: next } : rest) as AudioSegment;
      })
    );
  const snaps = useMemo(() => segments.flatMap((seg) => (seg.words ?? []).map((w) => w.start)), [segments]);
  return (
    <div className="p-4 text-slate-100">
      <ReviewWaveformPlayer
        audioBuffer={voice}
        segments={segments}
        currentTime={time}
        getLiveTime={live}
        duration={TOTAL}
        isPlaying={playing}
        onTogglePlay={() => {
          clock.current = { at: live(), since: performance.now() };
          setPlaying((on) => !on);
        }}
        onSeek={seek}
        fastLabel="Too long"
        lineSpans={spans}
        laneView={view}
        laneSwitch={<LaneViewSwitch view={view} onChange={setView} />}
        columns={({ start, span, time: t, layers, place: where }) => (
          <LineColumns units={units} windowStart={start} windowSeconds={span} look={view} place={where} numbers={layers.numbers} currentKey={litAt(t)} selectedKey={picked} />
        )}
        pausesRow={({ start, span }) => <PauseTicksLane units={units} segments={segments} windowStart={start} windowSeconds={span} />}
        sourceLane={
          view === 'blocks'
            ? ({ start, span, time: t, layers }) => (
                <SourceLineLane units={units} segments={segments} windowStart={start} windowSeconds={span} look="blocks" numbers={layers.numbers} currentKey={litAt(t)} />
              )
            : undefined
        }
        sourceRow={
          view === 'bars'
            ? ({ start, span, time: t, layers }) => (
                <SourceLineLane units={units} segments={segments} windowStart={start} windowSeconds={span} look="bars" pauses={layers.pauses} currentKey={litAt(t)} />
              )
            : undefined
        }
        belowWave={({ start, span, time: t, layers }) => (
          <DubEstimateLane
            units={units}
            windowStart={start}
            windowSeconds={span}
            selectedKey={picked}
            currentKey={litAt(t)}
            onSelect={(u) => {
              setPicked(u.key);
              seek(u.srcStart);
            }}
            look={view}
            onPlace={(u, letters, at) => place(u, (was) => withPartStart(was, u, letters, at))}
            onCut={(u, letters, on) => place(u, (was) => withCut(was, u, letters, on))}
            onEditLine={(u, text) => setSegments((was) => was.map((seg) => (String(seg.id) === u.key ? { ...seg, textTarget: text, targetText: text } : seg)))}
            placeDrag={placeDrag}
            setPlaceDrag={setPlaceDrag}
            snapTimes={snaps}
            onStretch={(u, rate, at) =>
              place(u, (was) => {
                const rated = withLineRate(was, u, rate);
                return at === undefined ? rated : withPartStart(rated, u, 0, at);
              })
            }
            stretchDraft={stretchDraft}
            setStretchDraft={setStretchDraft}
            layers={layers}
            rateMarks="drag"
            segments={segments}
            onMarkPauses={(u) => console.log('Mark pauses', u.key)}
          />
        )}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Bench />);
