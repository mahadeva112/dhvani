import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Music, Trash2, X } from 'lucide-react';
import { savedStemCost } from '../../services/backgroundStems';

/** What Simple knows of the background kept under the dub. */
export interface SimpleBackgroundState {
  /** The background's sound (the stems that are not the voice, summed). */
  blob: Blob;
  gainDb: number;
  muted: boolean;
}

export const BACKGROUND_GAIN_MIN = -30;
export const BACKGROUND_GAIN_MAX = 6;

/**
 * Keep background, as ElevenLabs Dubbing keeps a video's music: Off until
 * the user turns it on here, told first what it does and about what it
 * costs (measured on the last run; not known before the first). On, the
 * background's volume, mute, its M&E download and Remove.
 */
export const SimpleBackgroundWindow: React.FC<{
  background: SimpleBackgroundState | null;
  /** Seconds of sound that would be separated. */
  seconds: number;
  credits: { used: number; limit: number } | null;
  onKeep: (signal: AbortSignal) => Promise<{ credits: number | null; format: string }>;
  onChange: (patch: { gainDb?: number; muted?: boolean }) => void;
  onRemove: () => void;
  onDownload: () => void;
  onClose: () => void;
}> = ({ background, seconds, credits, onKeep, onChange, onRemove, onDownload, onClose }) => {
  const [running, setRunning] = useState<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ credits: number | null; format: string } | null>(null);
  const [gainDraft, setGainDraft] = useState<number | null>(null);
  const perMinute = savedStemCost();
  const estimate = perMinute ? Math.round((perMinute * seconds) / 60) : null;
  const left = credits ? Math.max(0, credits.limit - credits.used) : null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (!running) closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [running]);

  const keep = async () => {
    const controller = new AbortController();
    setRunning(controller);
    setError(null);
    try {
      setDone(await onKeep(controller.signal));
    } catch (err) {
      if (!controller.signal.aborted) setError((err as Error)?.message || 'The background could not be separated.');
    } finally {
      setRunning(null);
    }
  };

  const gain = gainDraft ?? background?.gainDb ?? 0;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="simple-background-title" className="w-[28rem] max-w-[calc(100vw-2rem)] rounded-2xl border border-edge bg-slate-900 shadow-2xl p-5 flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-lg bg-slate-950 border border-edge flex items-center justify-center text-slate-300 shrink-0">
            <Music className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 id="simple-background-title" className="text-[15px] font-semibold text-slate-100">
              Background
            </h2>
            <p className="text-[12.5px] text-slate-400 mt-0.5">The video's own music and sounds under the dub, its voices left out.</p>
          </div>
          <button type="button" onClick={onClose} disabled={Boolean(running)} aria-label="Close" className="ml-auto w-7 h-7 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center shrink-0 cursor-default">
            <X className="w-4 h-4" />
          </button>
        </div>

        {background ? (
          <>
            {done && (
              <p className="text-[12px] text-emerald-300">
                Kept under the dub{done.credits !== null ? ` · it took ${done.credits.toLocaleString()} ElevenLabs credits` : ''}
                {done.format && !done.format.startsWith('pcm') ? ` · your plan sent it as MP3 (WAV needs the Pro plan)` : ''}.
              </p>
            )}
            <div>
              <div className="flex items-center justify-between text-[12px] text-slate-400 mb-1">
                <span>Volume</span>
                <span className="font-mono text-slate-200">{gain > 0 ? '+' : ''}{gain.toFixed(1)} dB</span>
              </div>
              <input
                type="range"
                min={BACKGROUND_GAIN_MIN}
                max={BACKGROUND_GAIN_MAX}
                step={0.5}
                value={gain}
                onChange={(e) => setGainDraft(Number(e.target.value))}
                onPointerUp={() => {
                  if (gainDraft !== null) onChange({ gainDb: gainDraft });
                  setGainDraft(null);
                }}
                onKeyUp={() => {
                  if (gainDraft !== null) onChange({ gainDb: gainDraft });
                  setGainDraft(null);
                }}
                onDoubleClick={() => onChange({ gainDb: 0 })}
                className="w-full accent-indigo-500"
                aria-label="Background volume"
                title="Double-click: back to 0 dB"
              />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onChange({ muted: !background.muted })}
                aria-pressed={background.muted}
                className={`h-8 px-3 rounded-lg border text-[12.5px] cursor-default ${background.muted ? 'border-amber-500/50 bg-amber-500/10 text-amber-200' : 'border-edge text-slate-200 hover:bg-slate-800'}`}
              >
                {background.muted ? 'Muted · turn on' : 'Mute'}
              </button>
              <button type="button" onClick={onDownload} className="h-8 px-3 rounded-lg border border-edge text-[12.5px] text-slate-200 hover:bg-slate-800 flex items-center gap-1.5 cursor-default" title="Music & effects: the background alone, as WAV">
                <Download className="w-3.5 h-3.5" /> M&amp;E
              </button>
              <button type="button" onClick={onRemove} className="ml-auto h-8 px-3 rounded-lg text-[12.5px] text-rose-300 hover:bg-rose-500/10 flex items-center gap-1.5 cursor-default" title="Take the background away (Undo brings it back)">
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </button>
            </div>
          </>
        ) : (
          <>
            <ul className="text-[12.5px] text-slate-300 flex flex-col gap-1.5 list-disc pl-5">
              <li>ElevenLabs splits the video's sound into its parts (Stem Separation); Dhvani leaves the voices out and keeps the rest.</li>
              <li>It goes under the dub as its own lane: its volume and mute are yours, nothing is changed in it.</li>
              <li>
                Cost:{' '}
                {estimate !== null ? (
                  <>
                    about <b className="font-semibold text-slate-100">{estimate.toLocaleString()}</b> ElevenLabs credits for {minutes} min (measured last time)
                  </>
                ) : (
                  <>ElevenLabs does not say what this costs. It is measured on this run and shown after.</>
                )}
                {left !== null && <span className="text-slate-400"> · {left.toLocaleString()} left</span>}
              </li>
            </ul>
            {estimate !== null && left !== null && estimate > left && <p className="text-[12px] text-amber-300">That is more than the credits left.</p>}
            {error && <p className="text-[12px] text-rose-300">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              {running ? (
                <>
                  <span className="mr-auto text-[12.5px] text-slate-300 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Separating… a long video takes a while
                  </span>
                  <button type="button" onClick={() => running.abort()} className="h-9 px-3.5 rounded-lg border border-edge text-[12.5px] text-slate-200 hover:bg-slate-800 cursor-default">
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={onClose} className="h-9 px-3.5 rounded-lg text-[12.5px] text-slate-300 hover:bg-slate-800 cursor-default">
                    Leave it out
                  </button>
                  <button type="button" onClick={() => void keep()} className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12.5px] font-semibold cursor-default">
                    Keep background · uses credits
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/** One context for the background's sound: decoding it and playing it under the dub. */
let shared: AudioContext | null = null;
const context = () => (shared ??= new AudioContext());

/** The background's sound decoded, for its lane's wave and for playing; null while it is read or when there is none. */
export const useDecodedBackground = (blob: Blob | null | undefined) => {
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  useEffect(() => {
    setBuffer(null);
    if (!blob) return;
    let live = true;
    void blob
      .arrayBuffer()
      .then((data) => context().decodeAudioData(data))
      .then((decoded) => live && setBuffer(decoded))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [blob]);
  return buffer;
};

/**
 * Plays the background under the dub while the player plays the dub alone
 * (with the original, its own music is already there), following the
 * player's clock: started where the playhead is, at its speed, and started
 * again there when they drift apart by more than 0.12 s (a seek does that
 * too). Its level is the one set; muted, it stays silent.
 */
export const useBackgroundPlayback = (
  buffer: AudioBuffer | null,
  { on, gainDb, isPlaying, playbackRate, getTime }: { on: boolean; gainDb: number; isPlaying: boolean; playbackRate: number; getTime: () => number }
) => {
  const getTimeRef = useRef(getTime);
  getTimeRef.current = getTime;
  const gainRef = useRef<GainNode | null>(null);
  useEffect(() => {
    if (gainRef.current) gainRef.current.gain.value = 10 ** (gainDb / 20);
  }, [gainDb]);
  useEffect(() => {
    if (!buffer || !on || !isPlaying) return;
    const ctx = context();
    void ctx.resume().catch(() => {});
    const gain = ctx.createGain();
    gain.gain.value = 10 ** (gainDb / 20);
    gain.connect(ctx.destination);
    gainRef.current = gain;
    let source: AudioBufferSourceNode | null = null;
    let startedAt = 0;
    let offset = 0;
    const start = () => {
      source?.stop();
      source?.disconnect();
      source = null;
      offset = Math.max(0, getTimeRef.current());
      if (offset >= buffer.duration) return;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      source.connect(gain);
      startedAt = ctx.currentTime;
      source.start(0, offset);
    };
    start();
    const timer = window.setInterval(() => {
      const expected = offset + (ctx.currentTime - startedAt) * playbackRate;
      const now = getTimeRef.current();
      if (!source ? now < buffer.duration : Math.abs(expected - now) > 0.12) start();
    }, 200);
    return () => {
      window.clearInterval(timer);
      source?.stop();
      source?.disconnect();
      gain.disconnect();
      if (gainRef.current === gain) gainRef.current = null;
    };
    // gainDb is followed by its own effect, without starting again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buffer, on, isPlaying, playbackRate]);
};
