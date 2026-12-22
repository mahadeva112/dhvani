import React, { useEffect, useRef, useState } from 'react';
import { Mic as MicIcon } from 'lucide-react';
import micWorkletUrl from '../services/micWorklet.ts?worker&url';
import { openMic, type Mic, type Take } from '../services/voiceOver';
import { setMonitorHush } from '../services/soundMonitor';
import { floatWav } from '../services/backgroundStems';
import type { ReviewClock } from './ReviewVideoPanel';
import { Select } from './Select';
import { InspectorToggle } from './InspectorCard';

/*
 * Record a voice-over (Mock A, 2026-12-22, docs/video-edit-missing-mocks.html):
 * a bar under the picture. Record counts 3, 2, 1, plays from the playhead and
 * records; the words to say are over the picture. Stop puts it on a track of
 * its own, and Keep, Record again, Discard or Change voice settles it.
 */

const plain = 'h-7 px-2.5 rounded-md text-[12px] whitespace-nowrap cursor-default disabled:opacity-40';
const second = `${plain} border border-[#2a2c32] text-slate-200 hover:bg-white/5`;

export const VoiceOverBar: React.FC<{
  clock: ReviewClock;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  /** The words at each time: the captions. */
  lines: { start: number; end: number; text: string }[];
  /** Puts a take on its track; the clip's key, or null when it could not. */
  onPlace: (file: File, at: number) => Promise<string | null>;
  onDrop: (key: string) => void;
  onChangeVoice?: (file: File, onDone: (file: File) => void) => void;
  onClose: () => void;
}> = ({ clock, onSeek, onTogglePlay, lines, onPlace, onDrop, onChangeVoice, onClose }) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState('');
  const [quiet, setQuiet] = useState(true);
  const [state, setState] = useState<'opening' | 'ready' | 'counting' | 'recording' | 'placing' | 'done'>('opening');
  const [count, setCount] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ key: string; file: File; start: number; seconds: number } | null>(null);
  const [words, setWords] = useState<{ now: string; next: string }>({ now: '', next: '' });
  const mic = useRef<Mic | null>(null);
  const meter = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const live = useRef({ clock, onTogglePlay, lines, state });
  live.current = { clock, onTogglePlay, lines, state };

  useEffect(() => {
    let gone = false;
    setState('opening');
    openMic(device || undefined, micWorkletUrl)
      .then(async (opened) => {
        if (gone) return opened.close();
        mic.current = opened;
        setError(null);
        setState('ready');
        setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications'));
      })
      .catch((err) => {
        if (gone) return;
        setError(err?.name === 'NotAllowedError' ? 'The microphone is not allowed. Allow it in Windows or macOS privacy settings, then open this again.' : err?.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not be opened.');
      });
    return () => {
      gone = true;
      mic.current?.close();
      mic.current = null;
    };
  }, [device]);
  useEffect(() => () => setMonitorHush(false), []);

  // The meter, the words and the clock, frame by frame.
  const played = useRef(false);
  const stopRef = useRef<() => void>(() => {});
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (meter.current) meter.current.style.width = `${Math.min(100, Math.max(0, 100 + 1.8 * 20 * Math.log10(Math.max(1e-5, mic.current?.level() ?? 0))))}%`;
      const now = live.current;
      const t = now.clock.getLiveTime?.() ?? now.clock.currentTime;
      if (now.state === 'recording') {
        if (now.clock.isPlaying) {
          // Not before it moves: the first frames can still be loading.
          if (t > from.current + 0.05) {
            mic.current?.mark(t);
            played.current = true;
          }
        } else if (played.current) stopRef.current();
      }
      if (now.state === 'recording' || now.state === 'counting') {
        const n = now.lines.findIndex((l) => l.end > t);
        const said = n < 0 ? { now: '', next: '' } : { now: now.lines[n].text, next: now.lines[n + 1]?.text ?? '' };
        setWords((was) => (was.now === said.now && was.next === said.next ? was : said));
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const record = () => {
    if (!mic.current) return;
    if (clock.isPlaying) onTogglePlay();
    from.current = clock.currentTime;
    played.current = false;
    setCount(3);
    setState('counting');
  };
  useEffect(() => {
    if (state !== 'counting') return;
    const timer = window.setTimeout(() => {
      if (count > 1) return setCount(count - 1);
      setMonitorHush(quiet);
      mic.current?.start();
      setState('recording');
      live.current.onTogglePlay();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [state, count]);

  const place = async (file: File, start: number, seconds: number) => {
    const key = await onPlace(file, start);
    if (!key) {
      setError('The recording could not be put on the timeline.');
      setState('ready');
      return;
    }
    setPlaced({ key, file, start, seconds });
    setState('done');
  };
  const stop = () => {
    if (live.current.state !== 'recording') return;
    live.current.state = 'placing';
    setState('placing');
    if (live.current.clock.isPlaying) live.current.onTogglePlay();
    setMonitorHush(false);
    const take: Take | null = mic.current?.stop(from.current) ?? null;
    if (!take || take.samples.length < take.sampleRate / 10) {
      setError('Nothing was recorded.');
      setState('ready');
      return;
    }
    setError(null);
    const file = new File([floatWav([take.samples], take.sampleRate)], 'Voice-over.wav', { type: 'audio/wav' });
    void place(file, take.start, take.samples.length / take.sampleRate);
    onSeek(from.current);
  };
  stopRef.current = stop;
  const drop = () => {
    if (placed) onDrop(placed.key);
    setPlaced(null);
    setState(mic.current ? 'ready' : 'opening');
  };
  const running = state === 'recording' || state === 'counting';

  return (
    <div className="order-3 shrink-0 relative" onDoubleClick={(e) => e.stopPropagation()}>
      {running && (
        <div aria-live="polite" className="absolute inset-x-0 bottom-full pointer-events-none flex flex-col items-center gap-2 px-6 pb-3">
          {state === 'counting' && <span className="text-[64px] leading-none font-semibold text-white tabular-nums drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">{count}</span>}
          {words.now && (
            <span className="max-w-full rounded-md bg-black/75 px-3 py-1.5 text-center">
              <span className="block text-[18px] leading-snug text-white">{words.now}</span>
              {words.next && <span className="block text-[12px] text-slate-400 truncate">{words.next}</span>}
            </span>
          )}
        </div>
      )}
      <div role="group" aria-label="Record a voice-over" className="h-10 flex items-center gap-2 px-3 bg-slate-950 border-t border-black text-[12px] text-slate-300 overflow-x-auto [scrollbar-width:none]">
        {state === 'done' && placed ? (
          <>
            <MicIcon className="w-3.5 h-3.5 shrink-0" />
            <b className="font-semibold text-slate-100 whitespace-nowrap">Voice-over</b>
            <span className="tabular-nums text-slate-500">{placed.seconds.toFixed(1)} s</span>
            <span className="flex-1" />
            <button type="button" className={`${plain} text-slate-300 hover:bg-white/5`} onClick={() => { drop(); }}>Discard</button>
            <button type="button" className={second} onClick={() => { drop(); onSeek(from.current); }}>Record again</button>
            {onChangeVoice && (
              <button
                type="button"
                className={second}
                title="Say it in another voice (uses ElevenLabs credits)"
                onClick={() => onChangeVoice(placed.file, (file) => {
                  onDrop(placed.key);
                  void place(file, placed.start, placed.seconds);
                })}
              >
                Change voice…
              </button>
            )}
            <button type="button" className={`${plain} bg-indigo-600 text-white hover:bg-indigo-500`} onClick={onClose}>Keep</button>
          </>
        ) : (
          <>
            <Select
              size="sm"
              ariaLabel="Microphone"
              className="w-[190px] shrink-0"
              value={device}
              onChange={(v) => setDevice(v)}
              disabled={running}
              options={[{ value: '', label: 'Default microphone' }, ...devices.map((d, n) => ({ value: d.deviceId, label: d.label || `Microphone ${n + 1}` }))]}
            />
            <span className="w-24 h-1.5 shrink-0 rounded-full bg-slate-800 overflow-hidden" title="Microphone level">
              <span ref={meter} className="block h-full w-0 bg-emerald-400" />
            </span>
            <span className="flex items-center gap-1.5 shrink-0" title="You hear nothing of the video while recording, so the microphone does not pick it up">
              <span className="whitespace-nowrap">Mute the rest</span>
              <InspectorToggle label="Mute the rest" on={quiet} onChange={setQuiet} disabled={running} />
            </span>
            {error && <span role="alert" className="text-rose-300 truncate">{error}</span>}
            <span className="flex-1" />
            {running ? (
              <button type="button" className={`${plain} bg-rose-600 text-white hover:bg-rose-500`} onClick={state === 'recording' ? stop : () => setState('ready')}>
                {state === 'recording' ? 'Stop' : 'Cancel'}
              </button>
            ) : (
              <>
                <button type="button" className={`${plain} text-slate-300 hover:bg-white/5`} onClick={onClose}>Close</button>
                <button type="button" className={`${plain} bg-rose-600 text-white hover:bg-rose-500`} disabled={state !== 'ready'} onClick={record}>
                  {state === 'placing' ? 'Placing…' : 'Record'}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
