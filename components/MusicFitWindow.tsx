import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Music, Play, Shuffle, Square } from 'lucide-react';
import { parseClock, partClock } from '../services/dubPart';
import { fitBuffer, type MusicFit } from '../services/musicFit';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';

const COLUMNS = 240;
/** 1:03.6: to a tenth, so what it falls short by adds up. */
const lengthOf = (seconds: number) => `${Math.floor(Math.round(seconds * 10) / 600)}:${((Math.round(seconds * 10) % 600) / 10).toFixed(1).padStart(4, '0')}`;
/** The song's loudness across its length, each column at its highest. */
const outlineOf = (buffer: AudioBuffer, from: number, to: number): number[] => {
  const x = buffer.getChannelData(0);
  const a = Math.round(from * buffer.sampleRate);
  const n = Math.max(1, Math.round((to - from) * buffer.sampleRate));
  const out = Array.from({ length: COLUMNS }, (_, c) => {
    let top = 0;
    const end = a + Math.floor(((c + 1) * n) / COLUMNS);
    const step = Math.max(1, Math.floor(n / COLUMNS / 400));
    for (let i = a + Math.floor((c * n) / COLUMNS); i < end; i += step) top = Math.max(top, Math.abs(x[i] ?? 0));
    return top;
  });
  const most = Math.max(...out, 1e-6);
  return out.map((v) => v / most);
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center gap-3">
    <span className="w-[5.5rem] shrink-0 text-[11.5px] text-slate-400 whitespace-nowrap">{label}</span>
    <div className="relative flex-1 h-11 rounded-md bg-[#0c0d0f] overflow-hidden">{children}</div>
  </div>
);
const Wave: React.FC<{ outline: number[]; from?: number; to?: number; className?: string }> = ({ outline, from = 0, to = 1, className = '' }) => {
  const a = Math.floor(from * outline.length);
  const list = outline.slice(a, Math.max(a + 1, Math.ceil(to * outline.length)));
  return (
    <svg viewBox={`0 0 ${list.length} 40`} preserveAspectRatio="none" className={`absolute inset-0 w-full h-full ${className}`} aria-hidden="true">
      <path d={list.map((v, i) => `M${i + 0.5} ${20 - v * 17}V${20 + v * 17}`).join('')} stroke="currentColor" strokeWidth={0.8} />
    </svg>
  );
};

/** What plays round the join `n`: two and a half seconds to it, two and a half on from it. */
const hearJoin = (buffer: AudioBuffer, fit: MusicFit, n: number, rate: number, onEnd: () => void) => {
  const ctx = new AudioContext();
  const before = fit.pieces[n - 1];
  const after = fit.pieces[n];
  const lead = Math.min(2.5, before.to - before.from);
  const on = Math.min(2.5, after.to - after.from);
  const t0 = ctx.currentTime + 0.06;
  const play = (from: number, seconds: number, at: number, fadeIn: number, fadeOut: number) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    const steps = 200;
    const rise = (v: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, v)));
    gain.gain.setValueCurveAtTime(Float32Array.from({ length: steps }, (_, i) => {
      const u = (i / (steps - 1)) * seconds;
      return Math.min(fadeIn > 0 ? rise(u / fadeIn) : 1, fadeOut > 0 ? rise((seconds - u) / fadeOut) : 1);
    }), at, seconds / rate);
    source.connect(gain).connect(ctx.destination);
    source.start(at, from, seconds);
    return source;
  };
  play(before.to - lead, lead, t0, Math.min(0.3, lead / 4), after.cross);
  const last = play(after.from, on, t0 + (lead - after.cross) / rate, after.cross, Math.min(0.3, on / 4));
  let done = false;
  const stop = () => {
    if (done) return;
    done = true;
    void ctx.close().catch(() => undefined);
    onEnd();
  };
  last.onended = stop;
  return stop;
};

/**
 * Fit music to a length (Studio step 4): the song made as long as the video,
 * the stretch to the playhead or a length typed, joined on its beats, with its
 * own beginning and end. The clip on the track becomes the parts it is made
 * of; nothing is stretched and the file stays as it is.
 */
export const MusicFitWindow: React.FC<{
  name: string;
  buffer: AudioBuffer;
  /** The song used: from where the clip starts in its file to the file's end. */
  range: { from: number; to: number };
  rate: number;
  /** The lengths it could have: the first is taken to start with. */
  lengths: { id: string; label: string; seconds: number }[];
  onUse: (fit: MusicFit) => void;
  onClose: () => void;
}> = ({ name, buffer, range, rate, lengths, onUse, onClose }) => {
  const [choice, setChoice] = useState(lengths[0]?.id ?? 'own');
  const [typed, setTyped] = useState(() => partClock(lengths[0]?.seconds ?? 30));
  const [take, setTake] = useState(0);
  const [made, setMade] = useState<{ fit: MusicFit | null; key: string } | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const own = parseClock(typed);
  const seconds = choice === 'own' ? own : (lengths.find((l) => l.id === choice)?.seconds ?? null);
  const whole = (range.to - range.from) / rate;
  const key = `${seconds}:${take}`;
  const outline = useMemo(() => outlineOf(buffer, range.from, range.to), [buffer, range.from, range.to]);
  useEffect(() => {
    let gone = false;
    stop.current?.();
    if (seconds === null || !(seconds > 0)) {
      setMade({ fit: null, key });
      return;
    }
    const wait = window.setTimeout(() => {
      void fitBuffer(buffer, range, seconds * rate, take)
        .catch(() => null)
        .then((fit) => !gone && setMade({ fit, key }));
    }, choice === 'own' ? 350 : 0);
    return () => {
      gone = true;
      window.clearTimeout(wait);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, buffer]);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const working = made?.key !== key;
  const fit = working ? null : made?.fit ?? null;
  const joins = fit ? fit.pieces.length - 1 : 0;
  const at = (n: number) => fit!.pieces.slice(0, n).reduce((sum, p) => sum + p.to - p.from - p.cross, 0) / fit!.seconds;
  const share = (t: number) => (t - range.from) / (range.to - range.from);
  const short = fit && seconds !== null ? seconds - fit.seconds / rate : 0;
  const listen = (n: number) => {
    if (playing !== null) {
      stop.current?.();
      if (playing === n) return;
    }
    setPlaying(n);
    stop.current = hearJoin(buffer, fit!, n, rate, () => setPlaying((was) => (was === n ? null : was)));
  };
  const says = working
    ? 'Listening to the song…'
    : fit
      ? `${lengthOf(fit.seconds / rate)} · ${joins === 1 ? 'one join' : `${joins} joins`}${short > 0.15 ? ` · ends ${short.toFixed(1)} s before` : ''}${fit.loose ? ' · no steady beat, so the join is long and soft' : fit.alike < 0.6 ? ' · the music changes at a join: listen to it' : ''}`
      : seconds === null
        ? 'Type a length as minutes:seconds, for example 1:30.'
        : Math.abs(seconds - whole) < 0.05
          ? 'It is that long already.'
          : 'Too short for its beginning and its end. Trim the clip and fade it out instead.';
  return (
    <ToolWindow
      icon={Music}
      tone="emerald"
      title="Fit music to a length"
      subtitle={`${name} · ${partClock(whole)}`}
      widthClassName="max-w-[38rem]"
      bodyClassName="px-5 py-4"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={toolSecondaryButton} disabled={!fit} onClick={() => setTake((n) => n + 1)} title="The next best way: joined somewhere else">
            <Shuffle className="w-3.5 h-3.5" /> Another version
          </button>
          <span className="flex-1" />
          <button type="button" className={toolPrimaryButton} disabled={!fit} onClick={() => fit && onUse(fit)}>
            Use it
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="How long" className="flex flex-wrap items-center gap-1.5">
          {lengths.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={choice === l.id}
              onClick={() => {
                setChoice(l.id);
                setTake(0);
              }}
              className={`h-8 px-3 rounded-lg border text-[12.5px] whitespace-nowrap cursor-default ${choice === l.id ? 'border-indigo-400 bg-indigo-500/15 text-white' : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:text-white'}`}
            >
              {l.label} <span className="font-mono text-slate-400">{partClock(l.seconds)}</span>
            </button>
          ))}
          <label className={`h-8 pl-3 pr-1 rounded-lg border inline-flex items-center gap-2 text-[12.5px] ${choice === 'own' ? 'border-indigo-400 bg-indigo-500/15 text-white' : 'border-slate-700 bg-slate-950/60 text-slate-300'}`}>
            Length
            <input
              value={typed}
              aria-label="Length, minutes and seconds"
              onFocus={(e) => {
                setChoice('own');
                e.currentTarget.select();
              }}
              onChange={(e) => {
                setTyped(e.target.value);
                setChoice('own');
                setTake(0);
              }}
              onKeyDown={(e) => e.stopPropagation()}
              className="w-16 h-6 px-1.5 rounded bg-slate-950 border border-slate-700 font-mono text-[12px] text-slate-100 focus:outline-none focus:border-indigo-400"
            />
          </label>
        </div>
        <div className="flex flex-col gap-2">
          <Row label="The song">
            <Wave outline={outline} className="text-slate-600" />
            {fit?.pieces.map((p, n) => (
              <span key={n} className="absolute inset-y-0 overflow-hidden bg-emerald-500/20" style={{ left: `${share(p.from) * 100}%`, width: `${(share(p.to) - share(p.from)) * 100}%` }}>
                <Wave outline={outline} from={share(p.from)} to={share(p.to)} className="text-emerald-300" />
              </span>
            ))}
          </Row>
          <Row label="As it will play">
            {fit?.pieces.map((p, n) => (
              <span key={n} className="absolute inset-y-0 bg-emerald-500/20" style={{ left: `${at(n) * 100}%`, width: `${((p.to - p.from - p.cross) / fit.seconds) * 100}%` }}>
                <Wave outline={outline} from={share(p.from + p.cross)} to={share(p.to)} className="text-emerald-300" />
              </span>
            ))}
            {fit?.pieces.slice(1).map((_, k) => (
              <button
                key={k}
                type="button"
                onClick={() => listen(k + 1)}
                aria-label={playing === k + 1 ? 'Stop' : `Hear join ${k + 1}`}
                title={playing === k + 1 ? 'Stop' : `Hear join ${k + 1}, a few seconds before it and after`}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full grid place-items-center bg-white text-slate-900 shadow cursor-default hover:bg-indigo-100"
                style={{ left: `${at(k + 1) * 100}%` }}
              >
                {playing === k + 1 ? <Square className="w-3 h-3" /> : <Play className="w-3.5 h-3.5" />}
              </button>
            ))}
          </Row>
        </div>
        <p role="status" className="text-[12.5px] text-slate-300 min-h-[1.2em]">{says}</p>
      </div>
    </ToolWindow>
  );
};
