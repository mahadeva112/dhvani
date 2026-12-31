import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Loader2, Play, Plus, Search, Square } from 'lucide-react';
import { StableLabel } from './StableLabel';
import { SOUND_EFFECTS } from '../services/soundEffects';
import { CREDITS_PER_SECOND, SOUND_SECONDS, makeSound, soundEffectFile } from '../services/soundFiles';
import { InspectorCard, InspectorRange } from './InspectorCard';

/** Audio › Sound effects (Mock A, 2026-12-22): ready sounds, and one made from a description. */
export const SoundEffectsPage: React.FC<{
  /** Puts it at the playhead, on the sound effects' track. */
  onAdd: (file: File) => void;
  /** A made sound, kept in the project's bin: it was paid for. */
  onMade: (file: File) => void;
  /** Sounds made for this project. */
  made: { id: string; name: string; file: File }[];
}> = ({ onAdd, onMade, made }) => {
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [seconds, setSeconds] = useState(3);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const task = useRef<AbortController | null>(null);
  const stop = () => {
    const el = player.current;
    player.current = null;
    if (el) {
      el.pause();
      URL.revokeObjectURL(el.src);
    }
    setPlaying(null);
  };
  useEffect(() => () => {
    stop();
    task.current?.abort();
  }, []);
  const play = (id: string, file: File) => {
    const again = playing === id;
    stop();
    if (again) return;
    const el = new Audio(URL.createObjectURL(file));
    player.current = el;
    el.onended = stop;
    setPlaying(id);
    void el.play().catch(stop);
  };
  const make = async () => {
    task.current = new AbortController();
    setMaking(true);
    setError(null);
    try {
      const file = await makeSound(text.trim(), seconds, task.current.signal);
      onMade(file);
      play('new', file);
    } catch (err) {
      if (!task.current?.signal.aborted) setError(err instanceof Error ? err.message : 'The sound could not be made.');
    } finally {
      setMaking(false);
    }
  };
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = SOUND_EFFECTS.filter((s) => !q || `${s.name} ${s.group}`.toLowerCase().includes(q));
    return [...new Set(list.map((s) => s.group))].map((group) => ({ group, items: list.filter((s) => s.group === group) }));
  }, [query]);
  const row = (id: string, name: string, file: () => File) => (
    <div key={id} className="group h-8 flex items-center gap-2 pr-1 rounded-md hover:bg-white/5">
      <button type="button" aria-label={playing === id ? `Stop ${name}` : `Play ${name}`} onClick={() => play(id, file())} className="w-7 h-7 shrink-0 rounded-md text-slate-300 hover:text-white flex items-center justify-center cursor-default">
        {playing === id ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3.5 h-3.5" />}
      </button>
      <span className="flex-1 min-w-0 truncate text-[12px] text-slate-200" title={name}>{name}</span>
      <button type="button" aria-label={`Add ${name} at the playhead`} title="Add at the playhead" onClick={() => onAdd(file())} className="w-7 h-7 shrink-0 rounded-md text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center cursor-default">
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
  const credits = Math.round(seconds * CREDITS_PER_SECOND);
  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 h-8 px-2 rounded-md border border-[#2a2c32]">
        <Search className="w-3.5 h-3.5 text-slate-500" />
        <input aria-label="Find a sound" placeholder="Find a sound" value={query} onChange={(e) => setQuery(e.target.value)} className="flex-1 min-w-0 bg-transparent text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none" />
      </label>
      {!query.trim() && (
        <InspectorCard icon={AudioLines} title="Make a sound" foldable={false}>
          <textarea
            aria-label="Describe the sound"
            placeholder="A soft bell in a stone hall"
            value={text}
            maxLength={450}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            className="w-full resize-none rounded-md border border-[#2a2c32] bg-slate-950 px-2 py-1.5 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
          <InspectorRange label="Length" value={seconds} min={SOUND_SECONDS.min} max={SOUND_SECONDS.max} step={0.5} shown={`${seconds} s`} onChange={setSeconds} def={3} />
          <div className="flex items-center gap-2">
            <button type="button" disabled={making || !text.trim()} onClick={() => void make()} className="h-7 px-2.5 rounded-md bg-indigo-600 text-white text-[12px] hover:bg-indigo-500 disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap cursor-default">
              <StableLabel at={making ? 1 : 0} className="gap-1.5">{['Make it', <React.Fragment key="busy"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Making…</React.Fragment>]}</StableLabel>
            </button>
            {error ? <span role="alert" title={error} className="flex-1 min-w-0 line-clamp-2 text-[11px] leading-[14px] text-rose-300">{error}</span> : <span className="text-[11px] text-slate-500">{seconds} s · about {credits} ElevenLabs credits</span>}
          </div>
        </InspectorCard>
      )}
      {made.length > 0 && !query.trim() && (
        <section>
          <h4 className="px-1 text-[11px] text-slate-500">Made for this project</h4>
          {made.map((m) => row(m.id, m.name, () => m.file))}
        </section>
      )}
      {groups.map(({ group, items }) => (
        <section key={group}>
          <h4 className="px-1 text-[11px] text-slate-500">{group}</h4>
          {items.map((s) => row(s.id, s.name, () => soundEffectFile(s.id)))}
        </section>
      ))}
      {groups.length === 0 && <p className="text-[12px] text-slate-500">No sound is called “{query.trim()}”.</p>}
    </div>
  );
};
