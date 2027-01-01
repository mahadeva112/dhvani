// Audio edit bench: the page's panels (AudioEditPanels: the row, the lines, the
// video, the meters) over the real Edit timing, on the made-up dub, to look at
// them without a synced project. ?four: a track for each speaker and one of music;
// ?tracks: added sound tracks, two of them empty, to pick, delete, copy and colour;
// ?long: ten minutes of lines; ?video=path: a video on this server.
// ?bar: the app's bar over it, with projects and an installed update, to see that what hangs from it opens in front.
// Nothing here reaches the app's build.
import React, { useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { moved } from './shifts';
import '../index.css';
import { SyncEditTimeline } from '../components/SyncEditTimeline';
import { TimingLineCard } from '../components/TimingLineCard';
import { TrackStrip } from '../components/TrackStrip';
import { AudioEditHeader, AudioEditLines, AudioEditMeters, AudioEditSplit, AudioEditVideo, useAudioEditFullscreen, useAudioEditPanels, useFillWindow } from '../components/AudioEditPanels';
import { topHeight, type AudioEditLine } from '../services/audioEditPanels';
import { hueOf } from '../components/lineColors';
import { ProHeader } from '../components/ProHeader';
import type { AppUpdateState } from '../components/UpdateControl';
import type { BatchJob } from '../types';
import { createPlayedPlaces, localPlaces, type PlayedPlace } from '../services/playedPlaces';
import type { AudioTrack, SyncEdits } from '../services/syncEditModel';
import { TOTAL, bank, bankWav, makeOriginal, report, speakerLanes } from './fake-dub';

const query = new URLSearchParams(location.search);
const FOUR = query.has('four');
if (FOUR) localStorage.setItem('dhvani.editTiming.speakerTracks', 'by');
const original = makeOriginal();
const TRACKS = query.has('tracks');
const video = query.get('video');
const SOURCE = ['Hello, I am Priya', 'Today we will talk', 'about the voice, and how it carries a feeling from one language into another without losing it', 'A good dub', 'how it is made', 'Let us begin'];

const BAR = query.has('bar');
const projects = BAR
  ? Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, file: new File([], `Project ${i + 1}.mp4`), segments: [], status: 'idle', createdAt: Date.now() - i * 1e6 }) as unknown as BatchJob)
  : [];
if (BAR) {
  const state = { status: 'downloaded', canInstall: true, sideBySide: true, justUpdated: false, currentVersion: '1.0.0', version: '1.0.1', releaseNotes: '', releaseDate: null, percent: 100, transferred: 0, total: 0, error: null } as AppUpdateState;
  const nothing = async () => {};
  window.dhvaniUpdates = { getState: async () => state, check: nothing, download: nothing, install: nothing, showDownload: nothing, onState: () => () => {}, onOpenRequest: () => () => {} };
}

const Bench = () => {
  const { panels, change } = useAudioEditPanels();
  const ref = useRef<HTMLElement>(null);
  const height = useFillWindow(ref, true) ?? 700;
  const videoFull = useAudioEditFullscreen(true, Boolean(video));
  const clip = (id: string, start: number, to: number) => ({ id, start, from: 0, to, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false });
  const [edits, setEdits] = useState<SyncEdits | null>(
    TRACKS ? { 'audio:a': { audio: { file: 'f', track: 'p' }, parts: [clip('a1', 1, 3), clip('a2', 6, 2)], locked: true }, 'audio:b': { audio: { file: 'f', track: 'p' }, parts: [clip('b1', 10, 3)], locked: true } } : null
  );
  const [added, setAdded] = useState<AudioTrack[]>([
    { id: 'p', name: 'Hindi-pickups', color: '#34d399', gainDb: 0 },
    { id: 'e1', name: 'Track 2', color: '#a3e635', gainDb: 0 },
    { id: 'e2', name: 'Track 3', color: '#fbbf24', gainDb: 0 },
  ]);
  const [locks, setLocks] = useState<string[]>([]);
  const [heights, setHeights] = useState<Record<string, number> | null>(null);
  (window as unknown as { benchTracks: unknown }).benchTracks = { edits, added, heights };
  const [t, setT] = useState(4);
  const [playing, setPlaying] = useState(false);
  const from = useRef({ t: 0, at: 0 });
  const live = () => (playing ? from.current.t + (performance.now() - from.current.at) / 1000 : null);
  // Alt + ← and →: the places listened at, as the app has them.
  const [played] = useState(() => {
    const places = createPlayedPlaces(localPlaces);
    places.open('audio-edit-bench', { now: Date.now(), playing: false, rate: 1, start: 0, end: TOTAL });
    places.arrive(4, { now: Date.now(), playing: false, rate: 1, start: 0, end: TOTAL });
    return places;
  });
  const isOn = useRef(false);
  isOn.current = playing;
  const player = () => ({ now: Date.now(), playing: isOn.current, rate: 1, start: 0, end: TOTAL });
  React.useEffect(() => {
    if (!playing) return played.seen(t, player());
    const timer = window.setInterval(() => played.seen(live() ?? t, player()), 250);
    return () => window.clearInterval(timer);
  });
  const goPlayed = (way: 'back' | 'forward' | number, landing: (place: PlayedPlace) => number) => {
    const stop = way === 'back' ? played.back(player()) : way === 'forward' ? played.forward(player()) : played.pick(way, player());
    if (!stop) return null;
    const at = stop.passing ? stop.t : landing(stop);
    from.current = { t: at, at: performance.now() };
    setT(at);
    setPlaying(stop.playing);
    played.landed(stop, at, { ...player(), playing: stop.playing });
    return stop;
  };
  const seek = (next: number) => {
    played.moved(next, player());
    if (next >= TOTAL) setPlaying(false);
    from.current = { t: next, at: performance.now() };
    setT(next);
  };
  const toggle = () => {
    if (playing) setT(live() ?? t);
    else from.current = { t, at: performance.now() };
    setPlaying(!playing);
  };
  const [picked, setPicked] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ key: string; n: number; play?: boolean } | null>(null);
  const [byLine, setByLine] = useState(false);
  // As in bench/video-edit.tsx: what comes and goes by itself, for bench/no-shift.mjs.
  const [save, setSave] = useState<'saved' | 'saving' | 'error'>('saved');
  const [notice, setNotice] = useState('');
  (window as unknown as { benchShift: unknown }).benchShift = { save: setSave, notice: setNotice, moved };
  const [tracks, setTracks] = useState<number | undefined>(undefined);
  const [levels, setLevels] = useState({ source: { db: 0, muted: true }, synth: { db: 0, muted: false } });
  const [solo, setSolo] = useState<string | null>(null);
  const [monitor, setMonitor] = useState<Record<string, { muted: boolean; solo: boolean }>>({});
  const [speakerDb, setSpeakerDb] = useState<Record<string, number>>({ Priya: 0, Arjun: -2 });
  const lines = useMemo<AudioEditLine[]>(
    () =>
      report.units.map((u) => ({
        key: u.key, number: u.index + 1, hue: byLine ? hueOf(u.index) : null, start: u.placedStart, end: u.placedEnd, srcStart: u.srcStart, srcEnd: u.srcEnd,
        source: SOURCE[u.index % SOURCE.length], dub: u.index % 6 === 2 ? `${u.text}, और वह कैसे एक भाषा का भाव दूसरी भाषा तक बिना खोए पहुँचाती है` : u.text,
        speaker: u.speaker, speakerColor: speakerLanes.colors[u.speaker as 'Priya'],
      })),
    [byLine]
  );
  const clock = { currentTime: t, isPlaying: playing, getLiveTime: live, playbackRate: 1 };
  const peak = (track: 'source' | 'synth') => () => (0.35 + 0.3 * Math.abs(Math.sin(performance.now() / 190 + (track === 'synth' ? 1 : 0)))) * 10 ** (levels[track].db / 20);
  const strip = (track: 'source' | 'synth', name: string) => ({
    key: track, name, db: levels[track].db, min: -40, max: 6, hint: 'How loud you hear it here; no file changes.', muted: levels[track].muted, soloed: solo === track,
    heard: !levels[track].muted && (!solo || solo === track), live: true,
    onDb: (db: number) => setLevels((l) => ({ ...l, [track]: { ...l[track], db } })),
    onMute: () => setLevels((l) => ({ ...l, [track]: { ...l[track], muted: !l[track].muted } })),
    onSolo: () => setSolo(solo === track ? null : track),
    getPeak: peak(track),
  });
  const shown = video && (panels.video || videoFull.asked) ? { url: `/${video}`, name: 'v.mp4' } : null;
  const top = topHeight(height, panels.share, tracks);
  const monitorOf = (name: string, patch: object) => setMonitor((m) => ({ ...m, [name]: { ...(m[name] ?? { muted: false, solo: false }), ...patch } }));
  return (
    <>
    {BAR && <ProHeader activeJob={projects[0]} activeStep={3} onStepChange={() => {}} projects={projects} onSelectProject={() => {}} onOpenQueue={() => {}} onResetSession={() => {}} />}
    <main className={BAR ? 'flex flex-col p-6 bg-[#08090a]' : 'h-screen flex flex-col p-6 pt-[68px] bg-[#08090a]'}>
      <section ref={ref} style={{ height, flex: 'none' }} className="bg-slate-900 border border-black/50 rounded-lg flex flex-col overflow-hidden">
        <AudioEditHeader panels={panels} onChange={change} hasVideo={Boolean(video)} videoOut={false} onAddVideo={() => {}} onVideoBack={() => {}} hasMixer onDone={() => {}} />
        {(panels.lines || shown) && (
          <>
            <div className="flex min-h-[100px]" style={{ height: top }}>
              {panels.lines && <AudioEditLines lines={lines} language="Hindi" pickedKey={picked} time={clock} onGo={(key) => setAsk({ key, n: (ask?.n ?? 0) + 1 })} onPlay={(key) => setAsk({ key, n: (ask?.n ?? 0) + 1, play: true })} />}
              {shown && <AudioEditVideo video={shown} picture={clock} time={clock} lines={lines} height={top} alone={!panels.lines} words={panels.words} onWords={(words) => change({ words })} onOut={() => {}} onReplace={() => {}} onTogglePlay={toggle} stageRef={videoFull.stageRef} full={videoFull.full} onFull={() => void videoFull.toggle()} />}
              {panels.meters && <AudioEditMeters meters={(['source', 'synth'] as const).map((k) => ({ label: k === 'source' ? 'SRC' : 'Dub', name: k, on: playing && strip(k, '').heard, getPeak: peak(k) }))} />}
            </div>
            <AudioEditSplit page={height} top={top} onShare={(share) => change({ share })} />
          </>
        )}
        <SyncEditTimeline
          bank={bank} bankBlob={bankWav} baseReport={report} edits={edits} onChange={(next, _label, tracks) => { setEdits(next); if (tracks) setAdded(tracks); }} status={{ state: save === 'saved' ? 'ready' : save === 'saving' ? 'rendering' : 'error', message: 'The edited dub could not be rendered.', notice }} onRetry={() => setSave('saving')}
          sourceBuffer={original} total={TOTAL} targetLanguage="Hindi" currentTime={t} isPlaying={playing} getLiveTime={live}
          played={{ subscribe: played.subscribe, get: played.get, go: goPlayed }}
          onSeek={seek} onPlayFrom={(at) => { seek(at); setPlaying(true); }} onClose={() => {}} onPickLine={setPicked}
          bareBar pickRequest={ask} onClipsByLine={setByLine} onTracksHeight={setTracks}
          mixer={panels.mixer ? { source: strip('source', 'Original'), synth: strip('synth', 'Hindi dub'), getMain: peak('synth') } : null}
          audio={FOUR ? { tracks: [{ id: 'm', name: 'Music', color: '#34d399', gainDb: -8 }], files: {}, buffers: {}, monitor: { m: monitor.m ?? { muted: false, solo: false } }, onMonitor: (id, patch) => monitorOf(id, patch), onImport: async () => [] } : TRACKS ? { tracks: added, files: { f: { id: 'f', name: 'pickups.wav', duration: original.duration, sampleRate: original.sampleRate, channels: 1 } }, buffers: { f: original }, monitor, onMonitor: monitorOf, onImport: async () => [] } : undefined}
          lockedLanes={TRACKS ? locks : undefined} onLockedLanesChange={TRACKS ? setLocks : undefined} trackHeights={heights} onTrackHeightsChange={setHeights}
          transport={<button type="button" aria-label="Play" onClick={toggle} className="h-7 px-3 text-slate-100">{playing ? 'Pause' : 'Play'}</button>}
          autoFix={<button type="button" className="h-7 px-2 text-xs">Auto-fix 3</button>}
          renderTrackHead={(track, label, dot, badge) => { const s = strip(track, label); return <TrackStrip label={label} dot={dot} badge={badge} level={levels[track]} soloed={s.soloed} heard={s.heard} onLevelChange={(p) => setLevels((l) => ({ ...l, [track]: { ...l[track], ...p } }))} onSolo={s.onSolo} getPeak={s.getPeak} isPlaying={playing} />; }}
          speakerLanes={{ ...speakerLanes, levels: speakerDb, monitor, onLevel: (name, db) => setSpeakerDb((d) => ({ ...d, [name]: db })), onMonitor: monitorOf }}
          lineCard={(slot) => {
            const unit = report.units.find((u) => u.key === slot.pickedKey) ?? report.units.find((u) => u.placedEnd! >= t) ?? null;
            return <TimingLineCard bar wordless={panels.lines} unit={unit} picked={unit?.key === slot.pickedKey} label={slot.label} hue={slot.hue ?? slot.idleHue} fields={unit?.key === slot.pickedKey ? slot.fields : null} source={unit?.sourceText ?? ''} dub={unit?.text ?? ''} currentTime={t} isPlaying={playing} onTakes={() => {}} />;
          }}
        />
        <div className="shrink-0 h-[48px] border-t border-black/50 px-3 flex items-center text-xs text-slate-400">Voice · Sync again · Save the dub</div>
      </section>
    </main>
    </>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
