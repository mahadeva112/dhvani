import React, { useEffect, useMemo, useRef, useState } from 'react';
import { nextRun, runAt, type V1Runs } from '../services/v1Runs';
import { Check, Eye, EyeOff, Loader2, PersonStanding, TriangleAlert } from 'lucide-react';
import type { LaneClock } from './SyncEditTimeline';
import { PERSON_SEEN, cutFrameInto, frameAt, loadPersonCutout, maskStoreFor, openHiddenVideo, personShare, readFps } from '../services/personCutout';
import type { TextItem } from '../services/textOverlay';

/*
 * The Person lane in Video edit: between T1 (in front) and T2 (behind the
 * person). It shows where texts are behind the speaker, the cut-out being
 * prepared frame by frame on this computer, and whether a person was there.
 */

/** Stretches where any text is on T2, overlapping ones joined. */
export const behindSpans = (texts: TextItem[]) => joinSpans(texts.filter((t) => t.behind));
/** Stretches in time order, overlapping ones joined. */
export const joinSpans = (list: { start: number; end: number }[]): { start: number; end: number }[] => {
  const spans = list
    .filter((t) => t.end > t.start)
    .map((t) => ({ start: t.start, end: t.end }))
    .sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end + 0.01) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
};

export type SpanCheck =
  | { state: 'checking'; done: number; of: number }
  | { state: 'found' }
  | { state: 'missing'; seconds: number }
  | { state: 'live' }
  | { state: 'failed' };

const spanId = (s: { start: number; end: number }) => `${s.start.toFixed(2)}-${s.end.toFixed(2)}`;

/**
 * Cuts the person out of every frame of each stretch ahead of play, on a
 * video off screen, into the video's kept cuts (maskStoreFor), so playing
 * only draws them: the stretch at the playhead first. Says per stretch
 * whether a person was there; `version` grows as cuts come in.
 */
export const usePersonPrepare = (url: string, spans: { start: number; end: number }[], playhead: number, runs: V1Runs | null = null) => {
  const [checks, setChecks] = useState<Map<string, SpanCheck>>(new Map());
  const [version, setVersion] = useState(0);
  const from = useRef(playhead);
  from.current = playhead;
  const spanKey = spans.map(spanId).join(',') + (runs ? JSON.stringify(runs) : '');
  useEffect(() => {
    if (spans.length === 0) {
      setChecks(new Map());
      return;
    }
    let stopped = false;
    let video: HTMLVideoElement | null = null;
    const results = new Map<string, SpanCheck>();
    const publish = () => {
      if (stopped) return;
      setChecks(new Map(results));
      setVersion((v) => v + 1);
    };
    for (const s of spans) results.set(spanId(s), { state: 'checking', done: 0, of: 1 });
    publish();
    void (async () => {
      try {
        const segmenter = await loadPersonCutout();
        video = await openHiddenVideo(url);
        const fps = maskStoreFor(url)?.fps ?? (await readFps(video));
        if (stopped) return;
        const store = maskStoreFor(url, fps)!;
        // The stretch under or after the playhead first, then the ones before it.
        const at = from.current;
        const order = [...spans].sort((a, b) => Number(a.end <= at) - Number(b.end <= at) || a.start - b.start);
        let budget = store.cap - 60;
        for (const s of order) {
          // The video's own frames under it: with V1 in pieces, those of the piece it starts on (the rest is cut while it plays).
          const run = runs ? runAt(runs, s.start) ?? nextRun(runs, s.start) : null;
          const from = run ? run.from + Math.max(0, s.start - run.at) : s.start;
          const to = run ? Math.min(run.to, run.from + s.end - run.at) : s.end;
          const first = frameAt(from, fps);
          const last = Math.max(first, frameAt(to - 1e-4, fps));
          const of = last - first + 1;
          if (of + 1 > budget) {
            // Too long to keep ready: cut while it plays.
            results.set(spanId(s), { state: 'live' });
            publish();
            continue;
          }
          budget -= of + 1;
          let missing = 0;
          for (let n = first; n <= last; n++) {
            if (stopped) return;
            const mask = await cutFrameInto(store, segmenter, video, n);
            if (!mask || personShare(mask) < PERSON_SEEN) missing++;
            const done = n - first + 1;
            if (done % 8 === 0 || done === of) {
              results.set(spanId(s), { state: 'checking', done, of });
              publish();
            }
          }
          results.set(spanId(s), missing === 0 ? { state: 'found' } : { state: 'missing', seconds: Math.round((missing / fps) * 10) / 10 });
          publish();
        }
      } catch {
        for (const s of spans) if (results.get(spanId(s))?.state === 'checking') results.set(spanId(s), { state: 'failed' });
        publish();
      }
    })();
    return () => {
      stopped = true;
      if (video) {
        video.removeAttribute('src');
        video.load();
      }
    };
    // spanKey stands for the spans.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, spanKey]);
  return { checks, version };
};

/** The lane's stretches: green where a person was found, amber while looking, rose where none was seen. */
export const PersonLaneBody: React.FC<{ clock: LaneClock; spans: { start: number; end: number }[]; checks: Map<string, SpanCheck>; on: boolean }> = ({ clock, spans, checks, on }) => (
  <div className={`absolute inset-0 ${on ? '' : 'opacity-35'}`}>
    {spans.map((s) => {
      if (!clock.onScreen(s.start, s.end)) return null;
      const check: SpanCheck = checks.get(spanId(s)) ?? [...checks].find(([id]) => { const [a, b] = id.split('-').map(Number); return a <= s.start + 0.01 && b >= s.end - 0.01; })?.[1] ?? { state: 'checking', done: 0, of: 1 };
      const look =
        check.state === 'found'
          ? { cls: 'border-emerald-400/50 text-emerald-200 bg-[repeating-linear-gradient(135deg,rgba(52,211,153,.2)_0_6px,rgba(52,211,153,.07)_6px_12px)]', icon: <Check className="w-3 h-3 shrink-0" />, text: 'Person cut out', tip: 'Every frame here is cut and ready: texts on T2 go behind the person' }
          : check.state === 'checking'
            ? { cls: 'border-amber-400/50 text-amber-200 bg-[repeating-linear-gradient(135deg,rgba(251,191,36,.16)_0_6px,transparent_6px_12px)]', icon: <Loader2 className="w-3 h-3 shrink-0 animate-spin" />, text: `Preparing ${Math.round((check.done / Math.max(1, check.of)) * 100)} %`, tip: 'Cutting the person out of every frame here, on this computer, so it plays smoothly' }
            : check.state === 'missing'
              ? { cls: 'border-rose-400/50 text-rose-200 bg-rose-500/10', icon: <TriangleAlert className="w-3 h-3 shrink-0" />, text: `No person for ${check.seconds} s`, tip: 'No one was seen in some frames here: the text shows whole there' }
              : check.state === 'live'
                ? { cls: 'border-sky-400/50 text-sky-200 bg-sky-500/10', icon: <PersonStanding className="w-3 h-3 shrink-0" />, text: 'Cut while playing', tip: 'Too long to keep ready: the person is cut as it plays, which can be less smooth. The MP4 cuts every frame.' }
                : { cls: 'border-slate-500/50 text-slate-300 bg-slate-500/10', icon: <TriangleAlert className="w-3 h-3 shrink-0" />, text: 'Could not look', tip: 'The person could not be looked for on this computer' };
      return (
        <div
          key={`${s.start}-${s.end}`}
          title={look.tip}
          className={`absolute top-1 bottom-1 rounded-[4px] border px-1.5 text-[10.5px] leading-[18px] flex items-center gap-1 overflow-hidden whitespace-nowrap ${look.cls}`}
          style={{ left: `${clock.pct(s.start)}%`, width: `${((s.end - s.start) / clock.windowSeconds) * 100}%` }}
        >
          {look.icon}
          <span className="truncate">{look.text}</span>
        </div>
      );
    })}
  </div>
);

/** The lane's name, with the eye that turns the cut off to compare. */
export const PersonLaneHead: React.FC<{ on: boolean; onToggle: () => void }> = ({ on, onToggle }) => (
  <>
    <PersonStanding className={`w-3.5 h-3.5 shrink-0 ${on ? 'text-emerald-300' : 'text-slate-500'}`} />
    <span className="truncate flex-1">Person</span>
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      data-on={!on || undefined}
      aria-label={on ? 'Turn the cut-out off: texts on T2 show in front' : 'Turn the cut-out on: texts on T2 go behind the person'}
      title={on ? 'Turn the cut-out off to compare (the MP4 always cuts)' : 'Turn the cut-out back on'}
      className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
    >
      {on ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
    </button>
  </>
);

export const useBehindSpans = (texts: TextItem[]) => {
  const key = texts.map((t) => (t.behind ? `${t.start}-${t.end}` : '')).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => behindSpans(texts), [key]);
};
