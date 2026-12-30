import React, { useEffect, useRef, useState } from 'react';
import { Activity, AudioLines, AudioWaveform, Columns2, Ear, Film, Music, Minimize2, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { COMP_START } from '../server/lib/soundMix.js';
import { LOUDNESS_OPTIONS, keepExportSettings, readExportSettings, type ExportLoudness } from '../services/exportPresets';
import { loudnessLog } from '../services/soundMonitor';
import { DEFAULT_VIDEO_MIX, flatMaster, type SoundSettings, type SoundTrack, type TrackSound, type VideoMix } from '../services/videoEdit';
import { EqGraph } from './EqGraph';
import { SideMeters, TrackMeter } from './MainMeter';
import { InspectorCard, InspectorRange } from './InspectorCard';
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

export type SoundChoice = SoundTrack | 'master';
export const SOUND_CHOICES: { id: SoundChoice; label: string; hint: string }[] = [
  { id: 'dub', label: 'Dub', hint: 'The dubbed voice' },
  { id: 'original', label: 'Original', hint: "The video's own sound" },
  { id: 'music', label: 'Music', hint: 'Every track of music and sounds' },
  { id: 'master', label: 'Master', hint: 'All of it together' },
];

type Comp = NonNullable<TrackSound['comp']>;
export interface SoundProps {
  mix: VideoMix;
  onChange: (mix: VideoMix) => void;
  clock: ReviewClock;
  /** The tracks of music and sounds, for the Music track. */
  tracks: { name: string; gainDb: number; color: string }[];
  track: SoundChoice;
  onTrack: (track: SoundChoice) => void;
  /** Heard with the sound settings, or as it came. */
  withEffects: boolean;
  onWithEffects: (on: boolean) => void;
  /** Hears the track and says which clean-up suits it; null when it cannot be read. */
  onListen: (track: SoundTrack) => Promise<Partial<TrackSound> | null>;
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
const useTrackSettings = (mix: VideoMix, onChange: (mix: VideoMix) => void, track: SoundChoice) => {
  const sound: TrackSound = mix.sound?.[track] ?? {};
  const set = (patch: Partial<TrackSound>) => onChange({ ...mix, sound: { ...mix.sound, [track]: { ...sound, ...patch } } as SoundSettings });
  return { sound, set };
};

/** The tracks to pick from, and the With effects / Without switch. */
export const SoundPicker: React.FC<Pick<SoundProps, 'track' | 'onTrack' | 'withEffects' | 'onWithEffects' | 'mix'>> = ({ track, onTrack, withEffects, onWithEffects, mix }) => (
  <div className="flex flex-col gap-1.5">
    <div role="tablist" aria-label="Track" className="grid grid-cols-4 gap-1">
      {SOUND_CHOICES.map((c) => (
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
          {mix.sound?.[c.id] && <span aria-label="has sound settings" className="inline-block w-1 h-1 ml-1 mb-0.5 rounded-full bg-indigo-400" />}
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

const LevelCard: React.FC<SoundProps & { track: SoundTrack }> = ({ mix, onChange, track, tracks }) => {
  const { sound, set } = useTrackSettings(mix, onChange, track);
  const music = track === 'music';
  const original = track === 'original';
  const inMp4 = original ? mix.original : music ? mix.tracks && tracks.length > 0 : undefined;
  return (
    <InspectorCard
      icon={original ? Film : music ? Music : AudioLines}
      title="Level"
      value={inMp4 === undefined ? undefined : music && !tracks.length ? 'no tracks yet' : inMp4 ? 'in the MP4' : 'not in the MP4'}
      on={inMp4}
      onToggle={inMp4 === undefined ? undefined : (on) => onChange(original ? { ...mix, original: on } : { ...mix, tracks: on })}
      toggleDisabled={music && tracks.length === 0}
    >
      {original ? (
        <InspectorRange label="Gain" value={mix.originalDb} min={-40} max={0} step={0.5} shown={db(mix.originalDb)} onChange={(originalDb) => onChange({ ...mix, originalDb })} def={DEFAULT_VIDEO_MIX.originalDb} />
      ) : (
        <InspectorRange label="Gain" value={sound.gain ?? 0} min={-40} max={12} step={0.5} shown={db(sound.gain ?? 0)} onChange={(gain) => set({ gain })} def={0} />
      )}
      <InspectorRange label="Left · right" value={sound.pan ?? 0} min={-100} max={100} step={1} shown={sound.pan ? `${sound.pan < 0 ? 'L' : 'R'} ${Math.abs(sound.pan)}` : 'Centre'} onChange={(pan) => set({ pan })} def={0} />
      {music &&
        tracks.map((t, i) => (
          <div key={`${i}-${t.name}`} className="flex items-center gap-2 h-[22px] text-[11px]" title="A track's own level is set on its lane in the timeline">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
            <span className="flex-1 min-w-0 truncate text-slate-200">{t.name}</span>
            <span className="font-mono text-slate-400 tabular-nums">{db(t.gainDb)}</span>
          </div>
        ))}
    </InspectorCard>
  );
};

const DipCard: React.FC<SoundProps & { track: 'original' | 'music' }> = ({ mix, onChange, track }) => {
  const { sound, set } = useTrackSettings(mix, onChange, track);
  const on = sound.duck ?? mix.duck;
  const by = sound.duckDb ?? mix.duckDb;
  return (
    <InspectorCard icon={AudioLines} title="Lower it while the dub speaks" on={on} onToggle={(duck) => set({ duck: duck === mix.duck ? undefined : duck })}>
      <InspectorRange label="Dip by about" value={by} min={-24} max={-3} step={0.5} shown={db(by)} onChange={(duckDb) => set({ duckDb: duckDb === mix.duckDb ? undefined : duckDb })} def={DEFAULT_VIDEO_MIX.duckDb} />
    </InspectorCard>
  );
};

const CleanUpCard: React.FC<SoundProps & { track: SoundTrack }> = ({ mix, onChange, track, onListen }) => {
  const { sound, set } = useTrackSettings(mix, onChange, track);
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
  const amount = (key: 'noise' | 'hum' | 'echo' | 'deEss', label: string) => (
    <InspectorRange label={label} value={sound[key] ?? 0} min={0} max={100} step={1} shown={off(sound[key] ?? 0, ' %')} onChange={(v) => set({ [key]: v })} def={0} />
  );
  const used = Boolean(sound.noise || sound.hum || sound.echo || sound.deEss || sound.lowCut || sound.gate);
  // The gate's slider: off at the left end, then louder and louder sounds are closed out.
  const gate = sound.gate ? sound.gate : -81;
  return (
    <InspectorCard icon={AudioWaveform} title="Clean up" onReset={() => set({ noise: 0, hum: 0, humHz: undefined, echo: 0, deEss: 0, lowCut: 0, gate: 0 })} resetDisabled={!used} resetTip="All of Clean up off">
      <div className="flex items-center gap-1.5 pb-1">
        <button type="button" onClick={() => void listen()} disabled={listening} title="Hears this track and sets Clean up to suit it. Change anything after." className={`${smallButton} inline-flex items-center gap-1.5`}>
          <Ear className="w-3.5 h-3.5" /> {listening ? 'Listening…' : 'Listen and set'}
        </button>
      </div>
      {note && <p role="status" className="text-[11px] text-slate-400 pb-1">{note}</p>}
      {amount('noise', 'Noise')}
      {amount('hum', 'Hum')}
      {Boolean(sound.hum) && (
        <div className="flex items-center gap-2 h-[26px]">
          <span className="ve-small w-[84px] shrink-0 text-right text-[11px] text-slate-400">Mains</span>
          <div role="group" aria-label="Mains hum" className="flex rounded bg-[#0c0d0f] p-0.5">
            {([undefined, 60] as const).map((hz) => (
              <button key={hz ?? 50} type="button" aria-pressed={sound.humHz === hz} onClick={() => set({ humHz: hz })} className={`h-5 px-2 rounded text-[11px] cursor-default ${sound.humHz === hz ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                {hz ?? 50} Hz
              </button>
            ))}
          </div>
        </div>
      )}
      {amount('echo', 'Echo')}
      {amount('deEss', 'De-ess')}
      <InspectorRange label="Low cut" value={sound.lowCut ?? 0} min={0} max={300} step={10} shown={off(sound.lowCut ?? 0, ' Hz')} onChange={(v) => set({ lowCut: v && Math.max(20, v) })} def={0} />
      <InspectorRange label="Gate" value={gate} min={-81} max={-10} step={1} shown={sound.gate ? `${sound.gate} dB` : 'Off'} onChange={(v) => set({ gate: v < -80 ? 0 : v })} def={-81} />
    </InspectorCard>
  );
};

const EqCard: React.FC<SoundProps & { wide?: boolean }> = ({ mix, onChange, track, wide }) => {
  const { sound, set } = useTrackSettings(mix, onChange, track);
  const same = (eq?: number[]) => (eq ?? []).join() === (sound.eq ?? []).join();
  return (
    <InspectorCard icon={Activity} title="EQ" onReset={() => set({ eq: undefined })} resetDisabled={!sound.eq} resetTip="Flat again" foldable={!wide}>
      <EqGraph value={sound.eq} onChange={(eq) => set({ eq })} label={`${SOUND_CHOICES.find((c) => c.id === track)?.label} EQ`} />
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

const CompressorCard: React.FC<SoundProps & { wide?: boolean }> = ({ mix, onChange, track, wide }) => {
  const { sound, set } = useTrackSettings(mix, onChange, track);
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
          {track !== 'dub' && <DipCard {...props} track={track} />}
        </>
      ),
    },
    { id: 'clean', body: <CleanUpCard {...props} track={track} /> },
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
      <div role="tablist" aria-label="Track" className="flex gap-0.5">
        {SOUND_CHOICES.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={props.track === c.id} title={c.hint} onClick={() => props.onTrack(c.id)} className={`px-2.5 rounded text-[11px] cursor-default ${props.track === c.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
            {c.label}
            {props.mix.sound?.[c.id] && <span aria-label="has sound settings" className="inline-block w-1 h-1 ml-1 mb-0.5 rounded-full bg-indigo-400" />}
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
 * The mixer: a fader per track (its gain, in the MP4 too), a mute and a solo
 * for listening only, and the master's loudness. A name opens that track's sound.
 */
export const SoundMixer: React.FC<
  Pick<SoundProps, 'mix' | 'onChange' | 'track' | 'onTrack'> & {
    monitor?: StudioMonitor;
    /** The music's own mute and solo, for listening. */
    musicListen: 'muted' | 'solo' | null;
    onMusicListen: (listen: 'muted' | 'solo' | null) => void;
  }
> = ({ mix, onChange, track, onTrack, monitor, musicListen, onMusicListen }) => {
  const heard = useLoudness();
  const gainOf = (t: SoundTrack) => (t === 'original' ? mix.originalDb : (mix.sound?.[t]?.gain ?? 0));
  const setGain = (t: SoundTrack, v: number) => {
    if (t === 'original') onChange({ ...mix, originalDb: v });
    else onChange({ ...mix, sound: { ...mix.sound, [t]: { ...mix.sound?.[t], gain: v } } });
  };
  const listen = (t: SoundTrack) => {
    if (t === 'music') {
      return {
        muted: musicListen === 'muted',
        solo: musicListen === 'solo',
        mute: () => onMusicListen(musicListen === 'muted' ? null : 'muted'),
        soloing: () => {
          // One solo at a time.
          if (musicListen !== 'solo') monitor?.hear('both');
          onMusicListen(musicListen === 'solo' ? null : 'solo');
        },
      };
    }
    const side = t === 'dub' ? 'synth' : 'source';
    // The player's Dub mode leaves the original out but plays the music: the original shows as muted, and the dub is soloed only with the music quiet too.
    const leftOut = t === 'original' && monitor?.solo === 'synth';
    const muted = Boolean(monitor?.levels[side].muted) || leftOut;
    const solo = monitor?.solo === side && (t === 'original' || musicListen === 'muted');
    return {
      muted,
      solo,
      mute: () => (leftOut ? monitor?.hear('both') : monitor?.set(side, { muted: !muted })),
      soloing: () => {
        onMusicListen(solo || t === 'original' ? null : 'muted');
        monitor?.hear(solo ? 'both' : side);
      },
    };
  };
  return (
    <div className="vs-mixer">
      {SOUND_CHOICES.map(({ id, label, hint }) => {
        const name = (
          <button type="button" className="vs-name" aria-pressed={track === id} title={`${hint}: open its sound`} onClick={() => onTrack(id)}>
            {label}
          </button>
        );
        if (id === 'master') {
          return (
            <section key={id}>
              {name}
              <SideMeters />
              <output title="Loudness of all that has played so far, LUFS">{lufs(heard.whole)}</output>
              <span className="text-[10px] leading-[21px] text-slate-500">LUFS</span>
            </section>
          );
        }
        const { muted, solo, mute, soloing } = listen(id);
        const left = id === 'original' ? !mix.original : id === 'music' && !mix.tracks;
        return (
          <section key={id}>
            {name}
            <span className="vs-fader">
              <input
                type="range"
                aria-label={`${label} gain`}
                title={left ? `${label} is not in the MP4: turn it on in its Level` : `${label} gain, in the MP4 too · double-click for ${id === 'original' ? '−12' : '0'} dB`}
                disabled={left}
                min={-40}
                max={id === 'original' ? 0 : 12}
                step={0.5}
                value={gainOf(id)}
                onChange={(e) => setGain(id, Number(e.target.value))}
                onDoubleClick={() => setGain(id, id === 'original' ? DEFAULT_VIDEO_MIX.originalDb : 0)}
              />
              <TrackMeter track={id} className="vs-bar" />
            </span>
            <output>{left ? 'Off' : gainOf(id).toFixed(1).replace('-', '−')}</output>
            <div>
              <button type="button" aria-label={`Mute ${label}`} title="Mute, while listening only" aria-pressed={muted} onClick={mute}>
                M
              </button>
              <button type="button" aria-label={`Solo ${label}`} title="Solo, while listening only" aria-pressed={solo} onClick={soloing}>
                S
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
};
