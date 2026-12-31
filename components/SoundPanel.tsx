import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AudioLines, AudioWaveform, Columns2, Ear, Film, GitMerge, Music, Minimize2, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { StableLabel } from './StableLabel';
import { COMP_START, MAX_OWN_BUSES, isOwnBus } from '../server/lib/soundMix.js';
import type { RoomHeard } from '../services/roomListen';
import { MAX_SPEAKER_DB, MIN_SPEAKER_DB, type SpeakerMonitor } from '../services/speakerLevels';
import type { AudioTrack } from '../services/syncEditModel';
import { lineWritten, type VolumeKey } from '../services/volumeLine';
import { LOUDNESS_OPTIONS, keepExportSettings, readExportSettings, type ExportLoudness } from '../services/exportPresets';
import { loudnessLog } from '../services/soundMonitor';
import { DEFAULT_VIDEO_MIX, flatMaster, type BusId, type SoundSettings, type TrackSound, type VideoMix } from '../services/videoEdit';
import { EqGraph } from './EqGraph';
import { SideMeters, TrackMeter } from './MainMeter';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { RoomCard, type RoomPlace } from './RoomCard';
import { Select } from './Select';
import type { ReviewClock } from './ReviewVideoPanel';
import type { StudioMonitor } from './VideoStudio';

/*
 * Audio › Mix (Mock A, 2026-12-22, docs/video-edit-missing-mocks.html): a
 * track picked at the top, its sound under it; Wide lays the same parts side
 * by side under the picture, with the mixer. Every setting starts off, and
 * each is heard while it plays exactly as the MP4 will have it
 * (server/lib/soundMix.js).
 */

/** What has a strip: a bus, one sound track before its bus, or all of it. */
export type SoundChoice = BusId | `track:${string}` | 'master';
export interface SoundStrip {
  id: SoundChoice;
  label: string;
  hint: string;
  /** Sounds come together here. */
  bus?: boolean;
  color?: string;
}
export const trackOfChoice = (choice: SoundChoice) => (choice.startsWith('track:') ? choice.slice(6) : null);
/** Where a track goes in the mix. */
const busOf = (track: AudioTrack) => (track.bus as BusId | undefined) ?? 'music';
/** Every strip there is, left to right: the dub, the original and each sound track, then the buses, then all of it. */
export const stripsOf = (mix: VideoMix, tracks: AudioTrack[]): SoundStrip[] => [
  { id: 'dub', label: 'Dub', hint: tracks.some((t) => busOf(t) === 'dub') ? 'The dubbed voice, and the tracks sent to it' : 'The dubbed voice', color: '#818cf8' },
  { id: 'original', label: 'Original', hint: "The video's own sound", color: '#8b8e98' },
  ...tracks.map((t): SoundStrip => ({ id: `track:${t.id}`, label: t.name, hint: `${t.name}, before its bus`, color: t.tint ?? t.color })),
  { id: 'music', label: 'Music', hint: 'The bus of music and sounds: every track not sent elsewhere', bus: tracks.length > 0 },
  ...(mix.buses ?? []).map((b): SoundStrip => ({ id: b.id, label: b.name, hint: `${b.name}: the tracks sent to this bus`, bus: true })),
  { id: 'master', label: 'Master', hint: 'All of it together', bus: true },
];

type Comp = NonNullable<TrackSound['comp']>;
export interface SoundProps {
  mix: VideoMix;
  onChange: (mix: VideoMix) => void;
  clock: ReviewClock;
  /** The tracks of music and sounds, each with a strip of its own. */
  tracks: AudioTrack[];
  /** `mix`: changed in the same step. */
  onTracks: (tracks: AudioTrack[], mix?: VideoMix) => void;
  track: SoundChoice;
  onTrack: (track: SoundChoice) => void;
  /** Heard with the sound settings, or as it came. */
  withEffects: boolean;
  onWithEffects: (on: boolean) => void;
  /** Hears the track and says which clean-up suits it; null when it cannot be read. */
  onListen: (track: SoundChoice) => Promise<Partial<TrackSound> | null>;
  /** Hears the original and this one, and says what the place adds. */
  onHearRoom: (track: SoundChoice, place: RoomPlace) => Promise<RoomHeard | null>;
}

const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const off = (v: number, unit: string) => (v ? `${v}${unit}` : 'Off');
const smallButton = 'h-7 px-2.5 rounded-md bg-slate-800 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-default';

const EQ_PRESETS: { id: string; label: string; eq?: number[] }[] = [
  { id: 'flat', label: 'Flat' },
  { id: 'clear', label: 'Clear voice', eq: [-4, -2, 0, 3, 2] },
  { id: 'warm', label: 'Warm voice', eq: [2, 2, 0, -1, -2] },
  { id: 'under', label: 'Music under a voice', eq: [0, -2, -4, -3, 0] },
];

/** The settings of one track, and how to change them; only what is not off is kept. */
type HasSound = Pick<SoundProps, 'mix' | 'onChange' | 'tracks' | 'onTracks'>;
const soundOf = ({ mix, tracks }: Pick<HasSound, 'mix' | 'tracks'>, choice: SoundChoice): TrackSound | undefined => {
  const id = trackOfChoice(choice);
  return id === null ? mix.sound?.[choice as BusId | 'master'] : tracks.find((t) => t.id === id)?.sound;
};
const useTrackSettings = ({ mix, onChange, tracks, onTracks }: HasSound, choice: SoundChoice) => {
  const sound: TrackSound = soundOf({ mix, tracks }, choice) ?? {};
  const id = trackOfChoice(choice);
  const set = (patch: Partial<TrackSound>) => {
    const next = { ...sound, ...patch };
    if (id === null) return onChange({ ...mix, sound: { ...mix.sound, [choice]: next } as SoundSettings });
    // Only what is not off is kept with the track.
    const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== 0));
    onTracks(tracks.map((t) => (t.id === id ? { ...t, sound: Object.keys(kept).length ? kept : undefined } : t)));
  };
  return { sound, set };
};

/** The tracks to pick from, and the With effects / Without switch. */
export const SoundPicker: React.FC<Pick<SoundProps, 'track' | 'onTrack' | 'withEffects' | 'onWithEffects' | 'mix' | 'tracks'>> = ({ track, onTrack, withEffects, onWithEffects, mix, tracks }) => (
  <div className="flex flex-col gap-1.5">
    <div role="tablist" aria-label="Track" className="grid grid-cols-4 gap-1">
      {stripsOf(mix, tracks).map((c) => (
        <button
          key={c.id}
          type="button"
          role="tab"
          aria-selected={track === c.id}
          title={c.hint}
          onClick={() => onTrack(c.id)}
          className={`h-7 min-w-0 truncate rounded-md text-[11px] cursor-default ${track === c.id ? 'bg-slate-700 text-white font-semibold' : 'bg-[#0c0d0f] text-slate-400 hover:text-slate-100'}`}
        >
          {c.label}
          {soundOf({ mix, tracks }, c.id) && <span aria-label="has sound settings" className="inline-block w-1 h-1 ml-1 mb-0.5 rounded-full bg-indigo-400" />}
        </button>
      ))}
    </div>
    <HearSwitch withEffects={withEffects} onWithEffects={onWithEffects} />
  </div>
);

const HearSwitch: React.FC<Pick<SoundProps, 'withEffects' | 'onWithEffects'>> = ({ withEffects, onWithEffects }) => (
  <div role="group" aria-label="What plays" className="flex rounded-md bg-[#0c0d0f] p-0.5">
    {([[true, 'With effects', 'What plays is what the MP4 gets'], [false, 'Without', 'Every track as it came, for comparing; the MP4 is not changed']] as const).map(([on, name, tip]) => (
      <button
        key={name}
        type="button"
        aria-pressed={withEffects === on}
        title={tip}
        onClick={() => onWithEffects(on)}
        className={`flex-1 h-6 rounded text-[11px] cursor-default ${withEffects === on ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
      >
        {name}
      </button>
    ))}
  </div>
);

/** The tracks that come together in a bus, a click away. */
const TracksIn: React.FC<{ tracks: AudioTrack[]; onTrack: (choice: SoundChoice) => void }> = ({ tracks, onTrack }) => (
  <>
    {tracks.map((t) => (
      <button key={t.id} type="button" onClick={() => onTrack(`track:${t.id}`)} title={`${t.name}: open its sound`} className="flex w-full items-center gap-2 h-[22px] text-[11px] text-left rounded hover:bg-white/5 cursor-default">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: t.tint ?? t.color }} />
        <span className="flex-1 min-w-0 truncate text-slate-200">{t.name}</span>
        <span className="font-mono text-slate-400 tabular-nums">{db(t.gainDb)}</span>
      </button>
    ))}
  </>
);

const newBusId = () => `bus:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}` as const;
/** The mix with a bus more; its id. Null when there are as many as there can be. */
export const withNewBus = (mix: VideoMix): { mix: VideoMix; id: BusId } | null => {
  const buses = mix.buses ?? [];
  if (buses.length >= MAX_OWN_BUSES) return null;
  const id = newBusId();
  let n = buses.length + 1;
  while (buses.some((b) => b.name === `Bus ${n}`)) n++;
  return { mix: { ...mix, buses: [...buses, { id, name: `Bus ${n}` }] }, id };
};

/** Where a sound track goes: its bus, or a new one. */
const GoesTo: React.FC<HasSound & { of: AudioTrack }> = ({ mix, tracks, onTracks, of }) => (
  <div className="flex items-center gap-2 h-[26px]">
    <span className="ve-small w-[84px] shrink min-w-[52px] text-right text-[11px] text-slate-400">Goes to</span>
    <Select
      size="sm"
      ariaLabel={`Where ${of.name} goes`}
      className="flex-1 min-w-0"
      value={busOf(of)}
      onChange={(to) => {
        const made = to === 'new' ? withNewBus(mix) : null;
        if (to === 'new' && !made) return;
        const bus = made?.id ?? to;
        onTracks(tracks.map((t) => (t.id === of.id ? { ...t, bus: bus === 'music' ? undefined : bus } : t)), made?.mix);
      }}
      options={[
        { value: 'music', label: 'Music' },
        { value: 'dub', label: 'Dub', description: 'With the voice: music dips under it too' },
        ...(mix.buses ?? []).map((b) => ({ value: b.id, label: b.name })),
        ...((mix.buses?.length ?? 0) < MAX_OWN_BUSES ? [{ value: 'new', label: 'A new bus' }] : []),
      ]}
    />
  </div>
);

const LevelCard: React.FC<SoundProps & { track: Exclude<SoundChoice, 'master'> }> = (props) => {
  const { mix, onChange, track, tracks, onTracks, onTrack } = props;
  const { sound, set } = useTrackSettings(props, track);
  const own = tracks.find((t) => t.id === trackOfChoice(track));
  const bus = isOwnBus(track) ? mix.buses?.find((b) => b.id === track) : undefined;
  const music = track === 'music';
  const original = track === 'original';
  const inMp4 = original ? mix.original : music ? mix.tracks && tracks.length > 0 : undefined;
  const drop = () => {
    const { [track as BusId]: _gone, ...rest } = mix.sound ?? {};
    onTrack('music');
    const without = { ...mix, buses: mix.buses?.filter((b) => b.id !== track), sound: rest };
    if (tracks.some((t) => t.bus === track)) onTracks(tracks.map((t) => (t.bus === track ? { ...t, bus: undefined } : t)), without);
    else onChange(without);
  };
  return (
    <InspectorCard
      icon={original ? Film : music || own ? Music : bus ? GitMerge : AudioLines}
      title="Level"
      value={inMp4 === undefined ? undefined : music && !tracks.length ? 'no tracks yet' : inMp4 ? 'in the MP4' : 'not in the MP4'}
      on={inMp4}
      onToggle={inMp4 === undefined ? undefined : (on) => onChange(original ? { ...mix, original: on } : { ...mix, tracks: on })}
      toggleDisabled={music && tracks.length === 0}
    >
      {bus && (
        <label className="flex items-center gap-2 h-[26px]">
          <span className="ve-small w-[84px] shrink min-w-[52px] text-right text-[11px] text-slate-400">Name</span>
          <input
            key={bus.name}
            defaultValue={bus.name}
            maxLength={40}
            onBlur={(e) => {
              const name = e.currentTarget.value.trim();
              if (name && name !== bus.name) onChange({ ...mix, buses: mix.buses?.map((b) => (b.id === bus.id ? { ...b, name } : b)) });
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            className="flex-1 min-w-0 h-[22px] px-1.5 rounded-[2px] border border-black bg-[#0c0d0f] text-[12px] text-slate-100 focus:outline-none focus:border-indigo-400"
          />
        </label>
      )}
      {own ? (
        <InspectorRange label="Gain" value={own.gainDb} min={MIN_SPEAKER_DB} max={MAX_SPEAKER_DB} step={0.5} shown={db(own.gainDb)} onChange={(gainDb) => onTracks(tracks.map((t) => (t.id === own.id ? { ...t, gainDb } : t)))} def={0} />
      ) : original ? (
        <InspectorRange label="Gain" value={mix.originalDb} min={-40} max={0} step={0.5} shown={db(mix.originalDb)} onChange={(originalDb) => onChange({ ...mix, originalDb })} def={DEFAULT_VIDEO_MIX.originalDb} />
      ) : (
        <InspectorRange label="Gain" value={sound.gain ?? 0} min={-40} max={12} step={0.5} shown={db(sound.gain ?? 0)} onChange={(gain) => set({ gain })} def={0} />
      )}
      <InspectorRange label="Left · right" value={sound.pan ?? 0} min={-100} max={100} step={1} shown={sound.pan ? `${sound.pan < 0 ? 'L' : 'R'} ${Math.abs(sound.pan)}` : 'Centre'} onChange={(pan) => set({ pan })} def={0} />
      {own && <GoesTo {...props} of={own} />}
      {(music || bus || track === 'dub') && <TracksIn tracks={tracks.filter((t) => busOf(t) === track)} onTrack={onTrack} />}
      {bus && (
        <button type="button" onClick={drop} title="Its tracks go to Music again" className="self-start h-7 px-2.5 rounded-md text-[11px] text-slate-300 hover:text-white hover:bg-white/5 inline-flex items-center gap-1.5 cursor-default">
          <Trash2 className="w-3 h-3" /> Delete this bus
        </button>
      )}
    </InspectorCard>
  );
};

const DipCard: React.FC<SoundProps & { track: BusId }> = (props) => {
  const { mix, track } = props;
  const { sound, set } = useTrackSettings(props, track);
  const on = sound.duck ?? mix.duck;
  const by = sound.duckDb ?? mix.duckDb;
  return (
    <InspectorCard icon={AudioLines} title="Lower it while the dub speaks" on={on} onToggle={(duck) => set({ duck: duck === mix.duck ? undefined : duck })}>
      <InspectorRange label="Dip by about" value={by} min={-24} max={-3} step={0.5} shown={db(by)} onChange={(duckDb) => set({ duckDb: duckDb === mix.duckDb ? undefined : duckDb })} def={DEFAULT_VIDEO_MIX.duckDb} />
    </InspectorCard>
  );
};

const CleanUpCard: React.FC<SoundProps> = (props) => {
  const { track, onListen } = props;
  const { sound, set } = useTrackSettings(props, track);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // The mix as it is when the listening ends, not when it began.
  const latest = useRef({ sound, set, track });
  latest.current = { sound, set, track };
  useEffect(() => setNote(null), [track]);
  const listen = async () => {
    setListening(true);
    setNote(null);
    const heard = await onListen(track).catch(() => null);
    setListening(false);
    if (latest.current.track !== track) return;
    if (!heard) return setNote('This track could not be read, or is too quiet to tell.');
    latest.current.set({ humHz: undefined, ...heard });
    if (!heard.noise && !heard.hum && !heard.echo && !heard.deEss && !heard.lowCut) setNote('It sounds clean: nothing was turned on.');
  };
  const amount = (key: 'voiceClean' | 'noise' | 'hum' | 'echo' | 'deEss', label: string, title?: string) => (
    <InspectorRange label={label} title={title} value={sound[key] ?? 0} min={0} max={100} step={1} shown={off(sound[key] ?? 0, ' %')} onChange={(v) => set({ [key]: v })} def={0} />
  );
  const used = Boolean(sound.voiceClean || sound.noise || sound.hum || sound.echo || sound.deEss || sound.lowCut || sound.gate);
  // The gate's slider: off at the left end, then louder and louder sounds are closed out.
  const gate = sound.gate ? sound.gate : -81;
  return (
    <InspectorCard icon={AudioWaveform} title="Clean up" onReset={() => set({ voiceClean: 0, noise: 0, hum: 0, humHz: undefined, echo: 0, deEss: 0, lowCut: 0, gate: 0 })} resetDisabled={!used} resetTip="All of Clean up off">
      <div className="flex items-center gap-1.5 pb-1">
        <button type="button" onClick={() => void listen()} disabled={listening} title="Hears this track and sets Clean up to suit it. Change anything after." className={`${smallButton} inline-flex items-center gap-1.5`}>
          <Ear className="w-3.5 h-3.5" /> <StableLabel at={listening ? 1 : 0}>{['Listen and set', 'Listening…']}</StableLabel>
        </button>
        {note && <span role="status" title={note} className="flex-1 min-w-0 line-clamp-2 text-[11px] leading-[13px] text-slate-400">{note}</span>}
      </div>
      {amount('voiceClean', 'Voice only', 'AI on this computer: keeps the voice and takes out the rest, such as a crowd, traffic, a keyboard or music')}
      {amount('noise', 'Noise', 'Steady noise: a fan, hiss, an air conditioner')}
      {amount('hum', 'Hum')}
      {/* Always there, so what is found moves no slider under it */}
        <div className={`flex items-center gap-2 h-[26px] ${sound.hum ? '' : 'opacity-40'}`}>
          <span className="ve-small w-[84px] shrink-0 text-right text-[11px] text-slate-400">Mains</span>
          <div role="group" aria-label="Mains hum" className="flex rounded bg-[#0c0d0f] p-0.5">
            {([undefined, 60] as const).map((hz) => (
              <button key={hz ?? 50} type="button" disabled={!sound.hum} aria-pressed={sound.humHz === hz} onClick={() => set({ humHz: hz })} className={`h-5 px-2 rounded text-[11px] cursor-default ${sound.humHz === hz ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                {hz ?? 50} Hz
              </button>
            ))}
          </div>
        </div>
      {amount('echo', 'Echo')}
      {amount('deEss', 'De-ess')}
      <InspectorRange label="Low cut" value={sound.lowCut ?? 0} min={0} max={300} step={10} shown={off(sound.lowCut ?? 0, ' Hz')} onChange={(v) => set({ lowCut: v && Math.max(20, v) })} def={0} />
      <InspectorRange label="Gate" value={gate} min={-81} max={-10} step={1} shown={sound.gate ? `${sound.gate} dB` : 'Off'} onChange={(v) => set({ gate: v < -80 ? 0 : v })} def={-81} />
    </InspectorCard>
  );
};

const EqCard: React.FC<SoundProps & { wide?: boolean }> = (props) => {
  const { mix, tracks, track, wide } = props;
  const { sound, set } = useTrackSettings(props, track);
  const same = (eq?: number[]) => (eq ?? []).join() === (sound.eq ?? []).join();
  return (
    <InspectorCard icon={Activity} title="EQ" onReset={() => set({ eq: undefined })} resetDisabled={!sound.eq} resetTip="Flat again" foldable={!wide}>
      <EqGraph value={sound.eq} onChange={(eq) => set({ eq })} label={`${stripsOf(mix, tracks).find((c) => c.id === track)?.label} EQ`} />
      <Select
        size="sm"
        ariaLabel="EQ preset"
        className="w-full mt-1.5"
        value={EQ_PRESETS.find((p) => same(p.eq))?.id ?? ''}
        placeholder="By hand"
        onChange={(id) => set({ eq: EQ_PRESETS.find((p) => p.id === id)?.eq })}
        options={EQ_PRESETS.map(({ id, label }) => ({ value: id, label }))}
      />
    </InspectorCard>
  );
};

const CompressorCard: React.FC<SoundProps & { wide?: boolean }> = (props) => {
  const { track, wide } = props;
  const { sound, set } = useTrackSettings(props, track);
  const comp: Comp = sound.comp ?? COMP_START;
  const put = (patch: Partial<Comp>) => set({ comp: { ...comp, ...patch } });
  return (
    <InspectorCard icon={SlidersHorizontal} title="Compressor" value={comp.threshold ? undefined : 'off'} open={wide || Boolean(sound.comp)} foldable={!wide} onReset={() => set({ comp: undefined })} resetDisabled={!sound.comp} resetTip="Off, as it starts">
      <InspectorRange label="Threshold" value={-comp.threshold} min={0} max={48} step={0.5} shown={off(comp.threshold, ' dB')} onChange={(v) => put({ threshold: v ? -v : 0 })} def={0} />
      <InspectorRange label="Ratio" value={comp.ratio} min={1.5} max={12} step={0.5} shown={`${comp.ratio}∶1`} onChange={(ratio) => put({ ratio })} def={COMP_START.ratio} />
      <InspectorRange label="Attack" value={comp.attack} min={1} max={100} step={1} shown={`${comp.attack} ms`} onChange={(attack) => put({ attack })} def={COMP_START.attack} />
      <InspectorRange label="Release" value={comp.release} min={20} max={1000} step={10} shown={`${comp.release} ms`} onChange={(release) => put({ release })} def={COMP_START.release} />
      <InspectorRange label="Make-up" value={comp.makeup} min={0} max={24} step={0.5} shown={db(comp.makeup)} onChange={(makeup) => put({ makeup })} def={0} />
    </InspectorCard>
  );
};

/* ---------- the master ---------- */

/** The loudness heard, read five times a second. */
const useLoudness = () => {
  const read = () => ({ whole: loudnessLog.integrated, now: loudnessLog.now, peak: loudnessLog.peak, buses: loudnessLog.buses });
  const [heard, setHeard] = useState(read);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeard((was) => {
        const next = read();
        return next.whole === was.whole && next.now === was.now && next.peak === was.peak && next.buses === was.buses ? was : next;
      });
    }, 200);
    return () => window.clearInterval(timer);
  }, []);
  return heard;
};
const lufs = (v: number) => (Number.isFinite(v) ? v.toFixed(1).replace('-', '−') : '−∞');
/** −48 to 0 on a bar. */
const share = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, ((v + 48) / 48) * 100)) : 0);
const TARGET: Record<ExportLoudness, number | null> = { off: null, youtube: -14, broadcast: -23 };

const LoudnessCard: React.FC<{ wide?: boolean }> = ({ wide }) => {
  const heard = useLoudness();
  const [target, setTarget] = useState<ExportLoudness>(() => readExportSettings().loudness);
  const line = TARGET[target];
  return (
    <InspectorCard icon={Activity} title="Loudness" value="LUFS" foldable={!wide} onReset={() => loudnessLog.reset()} resetTip="Measure again from here">
      <div className="grid grid-cols-3 gap-1.5 text-center pt-1">
        {(
          [
            ['Whole', lufs(heard.whole), 'Of all that has played so far; a part played again is measured again'],
            ['Last 3 s', lufs(heard.now), 'The last three seconds'],
            ['Peak dB', lufs(heard.peak > 0 ? 20 * Math.log10(heard.peak) : -Infinity), 'The highest sample so far'],
          ] as const
        ).map(([name, value, tip]) => (
          <div key={name} title={tip}>
            <b className={`block font-mono text-[13px] tabular-nums ${name === 'Peak dB' && heard.peak >= 0.999 ? 'text-rose-400' : 'text-slate-100'}`}>{value}</b>
            <span className="ve-small text-[10px] text-slate-500">{name}</span>
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="relative h-2 my-2 rounded-full bg-[#0c0d0f] overflow-hidden">
        <span className="absolute inset-y-0 left-0 bg-emerald-600" style={{ width: `${share(heard.now)}%` }} />
        {line !== null && <span className="absolute inset-y-0 w-0.5 bg-white" style={{ left: `${share(line)}%` }} />}
      </div>
      <Select
        size="sm"
        ariaLabel="Loudness of the MP4"
        title="What the MP4 is brought to when it is made. The same setting as Export's."
        className="w-full"
        value={target}
        onChange={(v) => {
          setTarget(v as ExportLoudness);
          keepExportSettings({ ...readExportSettings(), loudness: v as ExportLoudness });
        }}
        options={LOUDNESS_OPTIONS.map(({ value, label, hint }) => ({ value, label, description: hint }))}
      />
    </InspectorCard>
  );
};

const useMaster = ({ mix, onChange }: SoundProps) => ({
  master: { ...flatMaster, ...mix.master },
  setMaster: (patch: Partial<NonNullable<VideoMix['master']>>) => onChange({ ...mix, master: { ...flatMaster, ...mix.master, ...patch } }),
});

const LimiterCard: React.FC<SoundProps & { wide?: boolean }> = (props) => {
  const { master, setMaster } = useMaster(props);
  const bands = props.mix.master?.bands ?? [0, 0, 0];
  const ceiling = master.ceilingDb ?? 0;
  return (
    <InspectorCard icon={SlidersHorizontal} title="Limiter and bands" open={props.wide || Boolean(ceiling) || bands.some(Boolean)} foldable={!props.wide}>
      <InspectorRange label="Limiter" value={-ceiling} min={0} max={18} step={0.5} shown={off(ceiling, ' dB')} onChange={(v) => setMaster({ ceilingDb: v ? -v : 0 })} def={0} />
      {['Below 200 Hz', '200–4000 Hz', 'Above 4 kHz'].map((label, i) => (
        <InspectorRange key={label} label={label} value={-(bands[i] ?? 0)} min={0} max={48} step={1} shown={off(bands[i] ?? 0, ' dB')} onChange={(v) => setMaster({ bands: [0, 1, 2].map((n) => (n === i ? (v ? -v : 0) : (bands[n] ?? 0))) })} def={0} />
      ))}
    </InspectorCard>
  );
};

const OutputCards: React.FC<SoundProps & { wide?: boolean }> = (props) => {
  const { mix, onChange, clock, wide } = props;
  const { master, setMaster } = useMaster(props);
  const [armed, setArmed] = useState(false);
  const points = mix.master?.automation ?? [];
  const layout = mix.master?.layout;
  const writeGain = (v: number) => {
    const t = Math.round((clock.getLiveTime?.() ?? clock.currentTime) * 10) / 10;
    const next = points.filter((p) => Math.abs(p.t - t) > 0.05);
    if (next.length < 48) setMaster({ automation: [...next, { t, v }].sort((a, b) => a.t - b.t) });
  };
  const gain = (key: 'startDb' | 'endDb' | 'bed', label: string) => <InspectorRange label={label} value={master[key]} min={-60} max={12} step={0.5} shown={db(master[key])} onChange={(v) => setMaster({ [key]: v })} def={0} />;
  const send = (key: 'rearDb' | 'heightDb', label: string, def: number) => {
    const value = master[key] ?? def;
    return <InspectorRange label={label} value={value} min={-60} max={0} step={1} shown={value === -60 ? 'Off' : `${value} dB`} onChange={(v) => setMaster({ [key]: v })} def={def} />;
  };
  const pan = (key: 'voicePan' | 'bedPan', label: string) => {
    const value = master[key] ?? 0;
    return <InspectorRange label={label} value={value} min={-100} max={100} step={1} shown={value === 0 ? 'Centre' : `${value < 0 ? 'L' : 'R'} ${Math.abs(value)}`} onChange={(v) => setMaster({ [key]: v })} def={0} />;
  };
  return (
    <>
      <InspectorCard icon={SlidersHorizontal} title="Gain" open={wide || Boolean(master.startDb || master.endDb || master.bed)}>
        {gain('startDb', 'Start')}
        {gain('endDb', 'End')}
        {gain('bed', 'Music, original')}
      </InspectorCard>
      <InspectorCard icon={Activity} title="Gain automation" value={`${points.length} / 48`} open={points.length > 0}>
        <div className="flex gap-1.5">
          <button type="button" aria-pressed={armed} onClick={() => setArmed((v) => !v)} className={armed ? `${smallButton} !bg-rose-500/25 !text-rose-100` : smallButton}>
            {armed ? 'Stop writing' : 'Write gain'}
          </button>
          <button type="button" disabled={points.length === 0} onClick={() => setMaster({ automation: [] })} className="h-7 px-2.5 rounded-md text-[11px] text-slate-300 hover:bg-white/5 disabled:opacity-40 cursor-default">
            Clear
          </button>
        </div>
        {armed && (
          <label className="flex flex-col gap-1 text-[11px] text-slate-400">
            Play, and move this as the gain should go
            <input className="w-full h-[14px]" type="range" defaultValue="0" min="-60" max="12" step=".5" aria-label="Gain to write" onChange={(e) => writeGain(Number(e.target.value))} />
          </label>
        )}
      </InspectorCard>
      <InspectorCard icon={Columns2} title="Output layout" value={layout === 'stereo' ? 'Stereo' : (layout ?? 'As mixed')} open={Boolean(layout)}>
        <Select
          size="sm"
          value={layout ?? ''}
          onChange={(v) => setMaster({ layout: v === '5.1' || v === '7.1.4' || v === 'stereo' ? v : undefined })}
          ariaLabel="Output layout"
          className="w-full"
          options={[
            { value: '', label: 'Original mix layout' },
            { value: 'stereo', label: 'Stereo balance' },
            { value: '5.1', label: '5.1 surround' },
            { value: '7.1.4', label: '7.1.4 PCM · ProRes MOV' },
          ]}
        />
        {layout === 'stereo' && (
          <>
            {pan('voicePan', 'Dub')}
            {pan('bedPan', 'Music, original')}
          </>
        )}
        {(layout === '5.1' || layout === '7.1.4') && (
          <>
            {send('rearDb', 'Surround', -12)}
            {layout === '7.1.4' && send('heightDb', 'Height', -18)}
            <p className="text-[11px] text-slate-500" title={`Music and the original in front, with copies sent to the surrounds. The LFE is silent.${layout === '7.1.4' ? ' 12 PCM channels at 48 kHz, with no Atmos object data.' : ''}`}>
              The dub is in the centre. It plays here in stereo.
            </p>
          </>
        )}
      </InspectorCard>
      <button
        type="button"
        disabled={!mix.master && !mix.sound}
        onClick={() => onChange({ ...mix, master: undefined, sound: undefined })}
        title="Every sound setting of every track, and the master, back to none"
        className="self-start h-7 px-2.5 rounded-md text-[11px] text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-default"
      >
        <RotateCcw className="w-3 h-3" /> Reset all sound settings
      </button>
    </>
  );
};

const MatchCard: React.FC<SoundProps> = (props) => {
  const { mix, track, onHearRoom } = props;
  const { sound, set } = useTrackSettings(props, track);
  return <RoomCard of={track} room={sound.room} onChange={(room) => set({ room })} onHear={(place) => onHearRoom(track, place)} originalOn={mix.original} />;
};

/** The parts of the picked track, in columns for Wide or one after the other. */
const partsOf = (props: SoundProps, wide: boolean): { id: string; body: React.ReactNode }[] => {
  const { track } = props;
  if (track === 'master') {
    return [
      { id: 'loudness', body: <LoudnessCard wide={wide} /> },
      { id: 'eq', body: <EqCard {...props} wide={wide} /> },
      { id: 'comp', body: <CompressorCard {...props} wide={wide} /> },
      { id: 'limiter', body: <LimiterCard {...props} wide={wide} /> },
      { id: 'out', body: <OutputCards {...props} wide={wide} /> },
    ];
  }
  return [
    {
      id: 'level',
      body: (
        <>
          <LevelCard {...props} track={track} />
          {(track === 'original' || track === 'music' || isOwnBus(track)) && <DipCard {...props} track={track as BusId} />}
          {track !== 'original' && track !== 'music' && <MatchCard {...props} />}
        </>
      ),
    },
    { id: 'clean', body: <CleanUpCard {...props} /> },
    { id: 'eq', body: <EqCard {...props} wide={wide} /> },
    { id: 'comp', body: <CompressorCard {...props} wide={wide} /> },
  ];
};

/** Audio › Mix in the panel at the left. */
export const SoundPanel: React.FC<SoundProps> = (props) => (
  <div className="flex flex-col gap-2 [&>*]:shrink-0">
    <SoundPicker {...props} />
    {partsOf(props, false).map(({ id, body }) => (
      <React.Fragment key={`${props.track}-${id}`}>{body}</React.Fragment>
    ))}
  </div>
);

/** Audio › Mix as a page of its own (2026-12-30): the picked track's parts side by side, over the sound's tracks and the mixer. */
export const SoundPage: React.FC<SoundProps & { pages: { id: string; label: string }[]; page: string; onPage: (id: string) => void; onClose: () => void }> = ({ pages, page, onPage, onClose, ...props }) => (
  <section aria-label="Sound" className="vs-sound flex-1 min-w-0 flex flex-col bg-slate-900 border-r border-black">
    <div className="vphead h-7 shrink-0 flex items-center gap-3 pl-2.5 pr-1 bg-slate-950/60 border-b border-black min-w-0">
      <div role="tablist" aria-label="Audio" className="flex gap-0.5">
        {pages.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={p.id === page} onClick={() => onPage(p.id)} className={`px-2 rounded text-[11px] cursor-default ${p.id === page ? 'text-white font-semibold' : 'text-slate-400 hover:text-slate-100'}`}>
            {p.label}
          </button>
        ))}
      </div>
      <span className="flex-1" />
      <div role="tablist" aria-label="Track" className="flex gap-0.5 min-w-0 overflow-x-auto custom-scrollbar">
        {stripsOf(props.mix, props.tracks).map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={props.track === c.id} title={c.hint} onClick={() => props.onTrack(c.id)} className={`px-2.5 shrink-0 max-w-[112px] truncate rounded text-[11px] cursor-default ${props.track === c.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
            {c.label}
            {soundOf(props, c.id) && <span aria-label="has sound settings" className="inline-block w-1 h-1 ml-1 mb-0.5 rounded-full bg-indigo-400" />}
          </button>
        ))}
      </div>
      <div className="w-[168px] shrink-0">
        <HearSwitch withEffects={props.withEffects} onWithEffects={props.onWithEffects} />
      </div>
      <button type="button" onClick={onClose} title="Back to the narrow panel beside the picture" aria-label="Back to the narrow panel" className="w-6 rounded grid place-items-center text-slate-400 hover:text-white cursor-default">
        <Minimize2 className="w-3.5 h-3.5" />
      </button>
    </div>
    <div className="flex-1 min-h-0 flex overflow-x-auto overflow-y-hidden custom-scrollbar">
      {[...partsOf(props, true), ...(props.track === 'master' ? [] : [{ id: 'loudness', body: <LoudnessCard wide /> }])].map(({ id, body }) => (
        <div key={`${props.track}-${id}`} className={`${id === 'eq' ? 'flex-[1.4]' : 'flex-1'} min-w-[224px] p-1.5 flex flex-col gap-2 [&>*]:shrink-0 border-r border-black last:border-r-0 overflow-y-auto custom-scrollbar`}>
          {body}
        </div>
      ))}
    </div>
  </section>
);

/**
 * A strip's fader. With W on, moving it while it plays draws the volume line
 * (as a mixing desk's automation): what is held stays held, and what was
 * drawn there before goes. Its own gain stays.
 */
const Fader: React.FC<{
  label: string;
  title: string;
  value: number;
  min: number;
  max: number;
  def: number;
  disabled?: boolean;
  onChange: (v: number) => void;
  /** W is on and it plays: the line there is, and what to do with the new one. */
  writing?: { clock: ReviewClock; line: VolumeKey[] | undefined; onLine: (line: VolumeKey[] | undefined) => void } | null;
}> = ({ label, title, value, min, max, def, disabled, onChange, writing }) => {
  const [ride, setRide] = useState<number | null>(null);
  const held = useRef<{ keys: VolumeKey[]; now: number; timer: number } | null>(null);
  const latest = useRef({ writing, value });
  latest.current = { writing, value };
  const stop = () => {
    const h = held.current;
    if (!h) return;
    held.current = null;
    window.clearInterval(h.timer);
    setRide(null);
    const { writing: w } = latest.current;
    if (w && h.keys.length > 1) w.onLine(lineWritten(w.line, h.keys));
  };
  useEffect(() => () => window.clearInterval(held.current?.timer), []);
  const start = () => {
    if (!writing || held.current) return;
    const put = () => {
      const { writing: w, value: base } = latest.current;
      const h = held.current;
      if (!h || !w) return stop();
      const t = Math.round((w.clock.getLiveTime?.() ?? w.clock.currentTime) * 100) / 100;
      const last = h.keys[h.keys.length - 1];
      if (!last || t - last.t > 0.03) h.keys.push({ t, db: h.now - base });
    };
    held.current = { keys: [], now: value, timer: window.setInterval(put, 80) };
    setRide(value);
    put();
  };
  return (
    <input
      type="range"
      aria-label={`${label} gain`}
      title={writing ? 'Moving it while it plays draws the volume line' : title}
      disabled={disabled}
      min={min}
      max={max}
      step={0.5}
      value={ride ?? value}
      onPointerDown={start}
      onPointerUp={stop}
      onLostPointerCapture={stop}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (!held.current) return onChange(v);
        held.current.now = v;
        setRide(v);
      }}
      onDoubleClick={() => !writing && onChange(def)}
    />
  );
};

/** What a bus of music or sounds is, for listening only. */
export type BusListen = Partial<Record<BusId, 'muted' | 'solo'>>;

/**
 * The mixer: a fader per strip (its gain, in the MP4 too), a mute and a solo
 * for listening only, W to draw its volume line by hand while it plays, and
 * the master's loudness. A name opens that strip's sound.
 */
export const SoundMixer: React.FC<
  Pick<SoundProps, 'mix' | 'onChange' | 'track' | 'onTrack' | 'tracks' | 'onTracks' | 'clock'> & {
    monitor?: StudioMonitor;
    /** The buses' own mute and solo, for listening. */
    busListen: BusListen;
    onBusListen: (listen: BusListen) => void;
    /** Each sound track's, the timeline's own. */
    trackMonitor?: Record<string, SpeakerMonitor>;
    onTrackMonitor?: (id: string, patch: Partial<SpeakerMonitor>) => void;
  }
> = ({ mix, onChange, track, onTrack, tracks, onTracks, clock, monitor, busListen, onBusListen, trackMonitor, onTrackMonitor }) => {
  const heard = useLoudness();
  const strips = useMemo(() => stripsOf(mix, tracks), [mix, tracks]);
  const [writes, setWrites] = useState<SoundChoice[]>([]);
  const setSound = (id: BusId, patch: Partial<TrackSound>) => onChange({ ...mix, sound: { ...mix.sound, [id]: { ...mix.sound?.[id], ...patch } } });
  const setTrack = (id: string, patch: Partial<AudioTrack>) => onTracks(tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const beds: BusId[] = ['music', ...(mix.buses ?? []).map((b) => b.id)];
  const listen = (id: SoundChoice) => {
    const own = trackOfChoice(id);
    if (own !== null) {
      const now = trackMonitor?.[own] ?? { muted: false, solo: false };
      return { muted: now.muted, solo: now.solo, mute: () => onTrackMonitor?.(own, { muted: !now.muted }), soloing: () => onTrackMonitor?.(own, { solo: !now.solo }) };
    }
    if (id !== 'dub' && id !== 'original') {
      const bus = id as BusId;
      const now = busListen[bus];
      const { [bus]: _was, ...others } = busListen;
      return {
        muted: now === 'muted',
        solo: now === 'solo',
        mute: () => onBusListen(now === 'muted' ? others : { ...others, [bus]: 'muted' }),
        soloing: () => {
          // One solo at a time.
          if (now !== 'solo') monitor?.hear('both');
          onBusListen({ ...(Object.fromEntries(Object.entries(others).filter(([, v]) => v !== 'solo')) as BusListen), ...(now !== 'solo' && { [bus]: 'solo' }) });
        },
      };
    }
    const side = id === 'dub' ? 'synth' : 'source';
    // The player's Dub mode leaves the original out but plays the music: the original shows as muted, and the dub is soloed only with the music quiet too.
    const leftOut = id === 'original' && monitor?.solo === 'synth';
    const muted = Boolean(monitor?.levels[side].muted) || leftOut;
    const solo = monitor?.solo === side && (id === 'original' || beds.every((b) => busListen[b] === 'muted'));
    return {
      muted,
      solo,
      mute: () => (leftOut ? monitor?.hear('both') : monitor?.set(side, { muted: !muted })),
      soloing: () => {
        onBusListen(solo || id === 'original' ? {} : (Object.fromEntries(beds.map((b) => [b, 'muted'])) as BusListen));
        monitor?.hear(solo ? 'both' : side);
      },
    };
  };
  return (
    <div className="vs-mixer" data-strips={strips.length}>
      {strips.map(({ id, label, hint, bus, color }, n) => {
        const name = (
          <button type="button" className="vs-name" aria-pressed={track === id} title={`${hint}. Open its sound`} onClick={() => onTrack(id)}>
            <span>{label}</span>
          </button>
        );
        const frame = { 'data-bus': bus || undefined, 'data-first-bus': (bus && !strips[n - 1]?.bus) || undefined, style: { '--strip': color ?? '#a5adf5' } as React.CSSProperties };
        if (id === 'master') {
          return (
            <section key={id} {...frame}>
              {name}
              <SideMeters />
              <output title="Loudness of all that has played so far, LUFS">{lufs(heard.whole)}</output>
              <span className="text-[10px] leading-[21px] text-slate-500">LUFS</span>
            </section>
          );
        }
        const { muted, solo, mute, soloing } = listen(id);
        const own = tracks.find((t) => t.id === trackOfChoice(id));
        const original = id === 'original';
        const left = original ? !mix.original : (id === 'music' || own) && !mix.tracks;
        const gain = own ? own.gainDb : original ? mix.originalDb : (mix.sound?.[id as BusId]?.gain ?? 0);
        const def = original ? DEFAULT_VIDEO_MIX.originalDb : 0;
        const line = own ? own.line : mix.sound?.[id as BusId]?.line;
        const armed = writes.includes(id);
        return (
          <section key={id} {...frame}>
            {name}
            <span className="vs-fader">
              <Fader
                label={label}
                title={left ? `${original ? label : 'Music'} is not in the MP4: turn it on in its Level` : `${label} gain, in the MP4 too · double-click for ${original ? '−12' : '0'} dB`}
                disabled={left}
                min={own ? MIN_SPEAKER_DB : -40}
                max={original ? 0 : 12}
                value={gain}
                def={def}
                onChange={(v) => (own ? setTrack(own.id, { gainDb: v }) : original ? onChange({ ...mix, originalDb: v }) : setSound(id as BusId, { gain: v }))}
                writing={armed && clock.isPlaying ? { clock, line, onLine: (next) => (own ? setTrack(own.id, { line: next }) : setSound(id as BusId, { line: next })) } : null}
              />
              <TrackMeter track={own ? own.id : id} className="vs-bar" />
            </span>
            <output title={line ? 'Its gain; its volume line is on top of it' : undefined}>
              {left ? 'Off' : gain.toFixed(1).replace('-', '−')}
              {line && !left ? ' ~' : ''}
            </output>
            <div>
              <button type="button" aria-label={`Mute ${label}`} title="Mute, while listening only" aria-pressed={muted} onClick={mute}>
                M
              </button>
              <button type="button" aria-label={`Solo ${label}`} title="Solo, while listening only" aria-pressed={solo} onClick={soloing}>
                S
              </button>
              <button type="button" data-write="" aria-label={`Write the volume line of ${label}`} title="Write: with this on, moving the fader while it plays draws its volume line" aria-pressed={armed} onClick={() => setWrites((was) => (armed ? was.filter((w) => w !== id) : [...was, id]))}>
                W
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
};
