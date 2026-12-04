import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, Pause, Play, Volume2 } from 'lucide-react';
import type { SimplePlayer } from './SimpleMode';
import { useLiveTime } from '../useLiveTime';

/** One speaker on the Voices card. */
export interface SimpleSpeaker {
  name: string;
  color: string;
  cues: number;
  seconds: number;
  /** The voice they are dubbed with now (their own, or the main voice). */
  voiceName: string;
  /** Their first line in the original, to hear who they are. */
  firstLine: { start: number; end: number; text: string } | null;
}

const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/**
 * Simple Mode's Voices card, shown on the Dubbing page when several people
 * speak: one row per speaker with their first line of the original to hear,
 * and the voice they get, which can be heard reading their part. The dub
 * waits for "Dub with these voices"; the script is made meanwhile.
 */
export const SimpleVoicesCard: React.FC<{
  speakers: SimpleSpeaker[];
  player: SimplePlayer;
  renderVoicePicker: (speaker: string, anchor: HTMLElement, close: () => void) => React.ReactNode;
  renderVoiceTry: (speaker: string) => React.ReactNode;
  /** Gives speakers who have no voice of their own different ones; called once. */
  onAutoCast?: () => void;
  /** Set when the user already said these voices are right (the dub waits for the script only). */
  confirmed: boolean;
  onConfirm: () => void;
}> = ({ speakers, player, renderVoicePicker, renderVoiceTry, onAutoCast, confirmed, onConfirm }) => {
  const [pick, setPick] = useState<{ speaker: string; anchor: HTMLElement } | null>(null);
  const [hearing, setHearing] = useState<string | null>(null);
  const now = useLiveTime(player.currentTime, player.isPlaying, player.getLiveTime, 0.05);

  // Once, as soon as it can (the voice list is loaded): speakers who share the main voice get voices of their own.
  const autoCast = useRef(onAutoCast);
  autoCast.current = onAutoCast;
  const autoDone = useRef(false);
  const canAuto = Boolean(onAutoCast);
  useEffect(() => {
    if (!canAuto || autoDone.current) return;
    autoDone.current = true;
    autoCast.current?.();
  }, [canAuto]);

  // Hearing a speaker's first line: the original from its start, paused at its end.
  const heard = speakers.find((s) => s.name === hearing)?.firstLine ?? null;
  useEffect(() => {
    if (!hearing) return;
    if (!player.isPlaying) {
      if (heard && (now >= heard.end - 0.05 || now < heard.start - 0.3)) setHearing(null);
      return;
    }
    if (heard && now >= heard.end) {
      player.onTogglePlay();
      setHearing(null);
    }
  }, [now, hearing, heard, player]);

  const hear = (s: SimpleSpeaker) => {
    if (!s.firstLine) return;
    if (hearing === s.name && player.isPlaying) {
      player.onTogglePlay();
      setHearing(null);
      return;
    }
    setHearing(s.name);
    player.onTrackModeChange('source', { seek: s.firstLine.start, play: true });
  };

  return (
    <section aria-label="Voices" className="bg-slate-900/90 border border-indigo-500/50 rounded-2xl ring-4 ring-indigo-500/10">
      <div className="px-4 pt-3.5 pb-2.5">
        <div className="text-[14px] font-semibold text-slate-100">Who sounds like whom?</div>
        <p className="text-[12px] text-slate-400 mt-0.5">
          Hear each speaker, then pick their voice. Each starts with a different voice; nothing is guessed from how they sound.
        </p>
      </div>

      {speakers.map((s) => {
        const playing = hearing === s.name && player.isPlaying;
        const open = pick?.speaker === s.name;
        return (
          <div key={s.name} className="grid grid-cols-[9rem_minmax(0,1fr)_21rem] gap-3 items-center px-4 py-2.5 border-t border-edge">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: s.color }} />
              <span className="min-w-0">
                <span className="block text-[13px] text-slate-100 truncate">{s.name}</span>
                <span className="block text-[11px] text-slate-500">
                  {s.cues} {s.cues === 1 ? 'line' : 'lines'} · {minutes(s.seconds)}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => hear(s)}
                disabled={!s.firstLine}
                aria-label={playing ? `Stop ${s.name}` : `Hear ${s.name} in the original`}
                title={playing ? 'Stop' : 'Hear their first line in the original'}
                className="w-7 h-7 rounded-full border flex items-center justify-center shrink-0 cursor-default disabled:opacity-40"
                style={playing ? { borderColor: s.color, color: s.color } : undefined}
              >
                {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 ml-px text-slate-300" />}
              </button>
              <span className="min-w-0">
                <span className="block text-[10.5px] text-slate-500">{playing ? 'Their first line · playing' : 'Their first line'}</span>
                <span className={`block text-[12px] truncate ${playing ? 'text-slate-100' : 'text-slate-400'}`}>
                  {s.firstLine ? `“${s.firstLine.text}”` : '—'}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => setPick(open ? null : { speaker: s.name, anchor: e.currentTarget })}
                aria-haspopup="dialog"
                aria-expanded={open}
                title={`Pick a voice for ${s.name}`}
                className={`h-8 w-[12rem] px-2.5 rounded-lg border bg-slate-950 text-[12.5px] text-slate-100 flex items-center gap-2 cursor-default ${
                  open ? 'border-indigo-500' : 'border-edge hover:border-slate-600'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">{s.voiceName}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 ml-auto shrink-0" />
              </button>
              <span className="flex items-center">{renderVoiceTry(s.name)}</span>
            </div>
          </div>
        );
      })}
      {pick && renderVoicePicker(pick.speaker, pick.anchor, () => setPick(null))}

      <div className="flex items-center gap-3 px-4 py-3 border-t border-edge bg-slate-950/40 rounded-b-2xl">
        <span className="text-[11.5px] text-slate-500">{confirmed ? 'The dub starts when the script is ready.' : 'Two people the same? Give them the same voice.'}</span>
        <span className="ml-auto" />
        <button
          type="button"
          onClick={onConfirm}
          disabled={confirmed}
          className="h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-400 text-white text-[13px] font-semibold flex items-center gap-1.5 cursor-default"
        >
          {confirmed ? 'Voices set' : 'Dub with these voices'} {!confirmed && <ArrowRight className="w-3.5 h-3.5" />}
        </button>
      </div>
    </section>
  );
};
