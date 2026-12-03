import React, { useEffect, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, Loader2, PersonStanding, TriangleAlert } from 'lucide-react';
import type { LaneClock } from './SyncEditTimeline';
import { cutPerson, loadPersonCutout, openHiddenVideo, personShare, seekVideo } from '../services/personCutout';
import type { TextItem } from '../services/textOverlay';

/*
 * The Person lane in Video edit: between T1 (in front) and T2 (behind the
 * person). It shows where texts are behind the speaker and whether a person
 * was found there, checked at a few moments of each stretch on this computer.
 */

/** Stretches where any text is on T2, overlapping ones joined. */
export const behindSpans = (texts: TextItem[]): { start: number; end: number }[] => {
  const spans = texts
    .filter((t) => t.behind && t.end > t.start)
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

/** Moments looked at in a stretch: about one a second, 2 to 8 of them. */
const SAMPLES = (span: { start: number; end: number }) => {
  const n = Math.max(2, Math.min(8, Math.round(span.end - span.start)));
  return Array.from({ length: n }, (_, i) => Math.round((span.start + ((i + 0.5) * (span.end - span.start)) / n) * 100) / 100);
};

/** Whether a person was seen at a moment (true or false), by video and moment, kept while the app is open. */
const seen = new Map<string, boolean>();

export type SpanCheck = { state: 'checking'; done: number; of: number } | { state: 'found' } | { state: 'missing'; missing: number; of: number } | { state: 'failed' };

/** Looks for a person at a few moments of each stretch, one stretch after another; `key` is the stretch's start and end. */
export const usePersonCheck = (url: string, spans: { start: number; end: number }[]) => {
  const [checks, setChecks] = useState<Map<string, SpanCheck>>(new Map());
  const spanKey = spans.map((s) => `${s.start.toFixed(2)}-${s.end.toFixed(2)}`).join(',');
  useEffect(() => {
    if (spans.length === 0) {
      setChecks(new Map());
      return;
    }
    let stopped = false;
    let video: HTMLVideoElement | null = null;
    const results = new Map<string, SpanCheck>();
    const publish = () => !stopped && setChecks(new Map(results));
    const key = (s: { start: number; end: number }) => `${s.start.toFixed(2)}-${s.end.toFixed(2)}`;
    const verdict = (times: number[]): SpanCheck => {
      const missing = times.filter((t) => seen.get(`${url}@${t}`) === false).length;
      return missing === 0 ? { state: 'found' } : { state: 'missing', missing, of: times.length };
    };
    // What is already known shows at once.
    for (const s of spans) {
      const times = SAMPLES(s);
      const known = times.filter((t) => seen.has(`${url}@${t}`)).length;
      results.set(key(s), known === times.length ? verdict(times) : { state: 'checking', done: known, of: times.length });
    }
    publish();
    void (async () => {
      try {
        const segmenter = await loadPersonCutout();
        for (const s of spans) {
          const times = SAMPLES(s);
          if (times.every((t) => seen.has(`${url}@${t}`))) continue;
          video ??= await openHiddenVideo(url);
          let done = 0;
          for (const t of times) {
            if (stopped) return;
            const id = `${url}@${t}`;
            if (!seen.has(id)) {
              await seekVideo(video, t);
              if (stopped) return;
              const mask = cutPerson(segmenter, video, video.videoWidth, video.videoHeight);
              seen.set(id, Boolean(mask && personShare(mask) > 0.015));
            }
            done++;
            results.set(key(s), { state: 'checking', done, of: times.length });
            publish();
          }
          results.set(key(s), verdict(times));
          publish();
        }
      } catch {
        for (const s of spans) if (results.get(key(s))?.state === 'checking') results.set(key(s), { state: 'failed' });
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
  return checks;
};

/** The lane's stretches: green where a person was found, amber while looking, rose where none was seen. */
export const PersonLaneBody: React.FC<{ clock: LaneClock; spans: { start: number; end: number }[]; checks: Map<string, SpanCheck>; on: boolean }> = ({ clock, spans, checks, on }) => (
  <div className={`absolute inset-0 ${on ? '' : 'opacity-35'}`}>
    {spans.map((s) => {
      if (!clock.onScreen(s.start, s.end)) return null;
      const check = checks.get(`${s.start.toFixed(2)}-${s.end.toFixed(2)}`) ?? { state: 'checking', done: 0, of: 1 };
      const look =
        check.state === 'found'
          ? { cls: 'border-emerald-400/50 text-emerald-200 bg-[repeating-linear-gradient(135deg,rgba(52,211,153,.2)_0_6px,rgba(52,211,153,.07)_6px_12px)]', icon: <Check className="w-3 h-3 shrink-0" />, text: 'Person cut out', tip: 'A person was found here: texts on T2 go behind them' }
          : check.state === 'checking'
            ? { cls: 'border-amber-400/50 text-amber-200 bg-[repeating-linear-gradient(135deg,rgba(251,191,36,.16)_0_6px,transparent_6px_12px)]', icon: <Loader2 className="w-3 h-3 shrink-0 animate-spin" />, text: `Looking ${check.done}/${check.of}`, tip: 'Looking for the person on this computer' }
            : check.state === 'missing'
              ? { cls: 'border-rose-400/50 text-rose-200 bg-rose-500/10', icon: <TriangleAlert className="w-3 h-3 shrink-0" />, text: `No person at ${check.missing} of ${check.of}`, tip: 'No one was seen at some moments here: the text shows whole there' }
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
