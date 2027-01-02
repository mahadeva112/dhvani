// Video edit bench: the window with the mock video and a stand-in timeline
// that takes dropped files, to look at the Media bin and the Frame dropdown
// without a synced project. Open bench/video-edit.html on the "bench" server.
// Nothing here reaches the app's build: Vite builds index.html only.
import type { MixerLevels } from '../components/useTrackMixer';
import { mainTransform, normalizeVideoMix, type VideoMix } from '../services/videoEdit';
import type { VideoLook } from '../services/videoLooks';
import type { ClipKeys, ClipTransform } from '../services/videoEdit';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SyncEditTimeline, type ExtraLane, type LaneClock, type TrackView, type VideoTimelineBridge } from '../components/SyncEditTimeline';
import type { AudioFileInfo, AudioTrack, SyncEdits } from '../services/syncEditModel';
import type { SpeakerMonitor } from '../components/SyncEditTimeline';
import { LINES, bank, bankWav, makeOriginal, report, useSpeakerLanes, TOTAL } from './fake-dub';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { useStepHeaderSlot } from '../components/stepHeaderSlot';
import { ExportFrame } from '../components/ExportFrame';
import { setExportNav, showExport, useExportView } from '../components/ExportNav';
import '../index.css';
import { VideoEditWindow } from '../components/VideoEditWindow';
import { PresetShareWindow } from '../components/PresetShareWindow';
import { TrackStrip } from '../components/TrackStrip';
import { ProHeader } from '../components/ProHeader';
import { VideoExportWindow } from '../components/VideoExportWindow';
import { RenderQueueWindow } from '../components/RenderQueueWindow';
import { DEFAULT_CAPTION_STYLE, normalizeCaptionStyle } from '../services/captionStyle';
import { DEFAULT_SRT_OPTIONS, type SrtOptions } from '../services/srtService';
import { DEFAULT_VIDEO_MIX, videoTimelineEnd, type MediaItem, type VideoInsert, type VideoTracks, type VideoTrim } from '../services/videoEdit';
import { DEFAULT_FRAME } from '../services/videoFrame';
import { scriptLinesOf } from '../services/scriptCuts';
import type { TextItem } from '../services/textOverlay';
import type { AudioSegment, BatchJob, EditedSubtitle } from '../types';
import { arrangeV1, type ArrangeHow } from '../services/v1Arrange';
import type { TimeMap, V1Runs } from '../services/v1Runs';
import { V1RunsContext } from '../components/ReviewVideoPanel';
import { aiWork } from '../services/aiWork';
import { moved } from './shifts';

/** The dub and V1 as the app keeps them, so V1's pieces can be cut, moved and trimmed here too. */
type BenchDub = { syncBank: typeof bank; syncBaseReport: typeof report; syncEdits: SyncEdits | null; videoRuns: V1Runs | null };

/** A stand-in for Edit timing: the lanes on a 30 s strip, their heads, the tools and a playhead. */
const StandIn: React.FC<{ lanes: ExtraLane[]; onDropVideo: (files: File[]) => void; tools?: React.ReactNode; transport?: React.ReactNode; t: number; onSeek: (t: number) => void }> = ({ lanes, onDropVideo, tools, transport, t, onSeek }) => {
  const body = useRef<HTMLDivElement>(null);
  const SPAN = 30;
  const clock: LaneClock = {
    pct: (s) => (s / SPAN) * 100,
    windowStart: 0,
    windowSeconds: SPAN,
    ahead: 0,
    onScreen: (a, b) => b >= 0 && a <= SPAN,
    timeAt: (x) => {
      const box = body.current?.getBoundingClientRect();
      return box ? ((x - box.left) / box.width) * SPAN : 0;
    },
  };
  return (
    <div data-bench-timeline="" className="flex flex-col gap-1 text-xs text-slate-300" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onDropVideo([...e.dataTransfer.files]); }}>
      <div className="flex items-center gap-1">{transport}<span className="w-px h-5 bg-slate-700 mx-1" />{tools}</div>
      <div className="flex">
        <div className="w-[190px] shrink-0">
          <div className="h-5" />
          {lanes.map((l) => <div key={l.key} className="px-2 flex items-center gap-1.5 border-b border-slate-800" style={{ height: l.height }}>{l.head}</div>)}
        </div>
        <div ref={body} className="relative flex-1" onPointerDown={(e) => { if (e.target === e.currentTarget) onSeek(clock.timeAt(e.clientX)); }}>
          <div className="h-5 relative text-[10px] text-slate-500">{[0, 5, 10, 15, 20, 25].map((s) => <span key={s} className="absolute" style={{ left: `${clock.pct(s)}%` }}>{s}s</span>)}</div>
          {lanes.map((l) => <div key={l.key} className="relative border-b border-slate-800" style={{ height: l.height }}>{l.render(clock)}</div>)}
          <span className="absolute top-0 bottom-0 w-0.5 bg-red-500 pointer-events-none" style={{ left: `${clock.pct(t)}%` }} />
        </div>
      </div>
    </div>
  );
};

// ?real: the real Edit timing under the window, on a made-up dub, as the app draws it.
const REAL = new URLSearchParams(location.search).has('real');
// ?real&talk: an hour of lines with a caption each, to see the timeline from afar.
const TALK = new URLSearchParams(location.search).has('talk');
// ?video=/tmp/screen-text/demo.mp4: another video under the window (the Screen page's test video has English words burned in).
const BENCH_VIDEO = new URLSearchParams(location.search).get('video') || '/docs/mock-assets/review-video-demo.mp4';
const ORIGINAL = REAL ? makeOriginal() : null;
/** Half a minute of silence as a real WAV, so an MP4 can be made here too (with BACKEND_PORT on a backend of this checkout). */
const SILENT_DUB = (() => {
  const rate = 8000;
  const wav = new DataView(new ArrayBuffer(44 + rate * 2 * 30));
  const word = (at: number, s: string) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  wav.setUint32(4, wav.byteLength - 8, true);
  word(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  word(36, 'data');
  wav.setUint32(40, wav.byteLength - 44, true);
  return new Blob([wav.buffer], { type: 'audio/wav' });
})();

const RealTimeline: React.FC<{ total: number; steps: number; dub: BenchDub; onDub: (patch: Partial<BenchDub>) => void; lanes: ExtraLane[]; onDropVideo: (files: File[], time: number, track?: number) => void; tools?: React.ReactNode; transport?: React.ReactNode; trackView?: { value: TrackView; onChange: (view: TrackView) => void }; videoBridge?: VideoTimelineBridge; t: number; onSeek: (t: number) => void; leadIn: number; onLeadInChange: (s: number) => void; playing?: boolean; getLiveTime?: () => number | null }> = ({ total, steps, dub, onDub, lanes, onDropVideo, tools, transport, trackView, videoBridge, t, onSeek, leadIn, onLeadInChange, playing = false, getLiveTime }) => {
  const edits = dub.syncEdits;
  const setEdits = (syncEdits: SyncEdits | null) => onDub({ syncEdits });
  const [snapOff, setSnapOff] = useState(false);
  const [locks, setLocks] = useState<string[]>([]);
  const [heights, setHeights] = useState<Record<string, number> | null>(null);
  // Audio tracks (pack 6): files dropped on empty space make a track, decoded here as the app does.
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [files, setFiles] = useState<Record<string, AudioFileInfo>>({});
  const [buffers, setBuffers] = useState<Record<string, AudioBuffer>>({});
  const [monitor, setMonitor] = useState<Record<string, SpeakerMonitor>>({});
  const speakers = useSpeakerLanes();
  (window as unknown as { benchAudio: unknown }).benchAudio = { edits, audioTracks };
  const onImport = async (dropped: File[]) => {
    const ctx = new AudioContext();
    const out: AudioFileInfo[] = [];
    for (const file of dropped) {
      try {
        const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
        const info: AudioFileInfo = { id: `f${Date.now().toString(36)}${out.length}`, name: file.name, duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels };
        setBuffers((b) => ({ ...b, [info.id]: buffer }));
        setFiles((f) => ({ ...f, [info.id]: info }));
        out.push(info);
      } catch {
        // Not audio: left out.
      }
    }
    return out;
  };
  return (
    <SyncEditTimeline
      bank={dub.syncBank}
      bankBlob={bankWav}
      baseReport={dub.syncBaseReport}
      runs={dub.videoRuns}
      edits={edits}
      onChange={(next, _label, tracks) => {
        setEdits(next);
        if (tracks) setAudioTracks(tracks);
      }}
      audio={{ tracks: audioTracks, files, buffers, monitor, onMonitor: (id, patch) => setMonitor((m) => ({ ...m, [id]: { ...m[id], ...patch } as SpeakerMonitor })), onImport }}
      status={{ state: 'ready' }}
      onRetry={() => {}}
      projectHistory={{ entries: Array.from({ length: steps }, (_, i) => ({ label: `Step ${i}`, time: i, scriptOnly: false })), at: steps - 1, labels: { undo: 'A step', redo: null }, goTo: () => {} }}
      sourceBuffer={ORIGINAL}
      total={Math.max(TOTAL, total)}
      targetLanguage="Hindi"
      currentTime={t}
      isPlaying={playing}
      getLiveTime={getLiveTime}
      onSeek={onSeek}
      onPlayFrom={onSeek}
      onClose={() => {}}
      renderTrackHead={(track, label, dot, badge) => <TrackStrip label={label} dot={dot} badge={badge} level={{ db: track === 'source' ? -24.5 : 1, muted: false }} soloed={false} heard onLevelChange={() => {}} onSolo={() => {}} isPlaying={false} />}
      speakerLanes={speakers}
      extraLanes={lanes}
      onDropVideo={onDropVideo}
      extraTools={tools}
      transport={transport}
      trackView={trackView}
      videoBridge={videoBridge}
      snap={!snapOff}
      onSnapChange={(on) => setSnapOff(!on)}
      lockedLanes={locks}
      onLockedLanesChange={setLocks}
      leadIn={leadIn}
      onLeadInChange={onLeadInChange}
      trackHeights={heights}
      onTrackHeightsChange={setHeights}
      title="Video edit"
    />
  );
};

// The Script panel's lines: made-up words, each at a time of its own. ?no-dub: only the original, as in Edit video only. ?long: an hour and a half of them.
const NO_DUB = new URLSearchParams(location.search).has('no-dub');
const LONG = new URLSearchParams(location.search).has('long');
const benchScript = (() => {
  const said: [number, number, string, string, string][] = [
    [0.8, 3, 'Host', 'So, um, how did it all begin?', 'तो यह सब कैसे शुरू हुआ?'],
    [3.6, 7.6, 'Priya', 'It began with, uh, one small recording.', 'एक छोटी सी रिकॉर्डिंग से शुरू हुआ।'],
    [9.2, 12.6, 'Priya', 'My voice, you know, was the only tool I had.', 'मेरे पास बस मेरी आवाज़ थी।'],
    [14.2, 20, 'Priya', 'Every morning, um, I wrote down one new idea and said it aloud.', 'हर सुबह मैं एक नया विचार लिखती और उसे ज़ोर से बोलती थी।'],
    [21.8, 27.4, 'Priya', 'Even a single sentence is, uh, enough to start.', 'शुरू करने के लिए एक वाक्य भी काफ़ी है।'],
  ];
  const all = LONG ? Array.from({ length: 1500 }, (_, i) => said[i % 5].map((v, k) => (k < 2 ? Number(v) / 7 + i * 4 : v)) as (typeof said)[number]) : said;
  const spread = (text: string, a: number, b: number) => {
    const words = text.split(' ');
    const each = (b - a) / words.length;
    return words.map((w, i) => ({ text: w, start: a + i * each, end: a + (i + 0.85) * each }));
  };
  const segments = all.map(([a, b, speaker, source, target], id) => ({ id, startTime: a, endTime: b, duration: b - a, speaker, textSource: source, textTarget: target, words: spread(source, a, b) })) as AudioSegment[];
  const dubWords = new Map(all.map(([a, b, , , target], id) => [String(id), spread(target, a + 0.2, a + (b - a) * 0.7)]));
  return { lines: scriptLinesOf(segments, { dubWords: NO_DUB ? null : dubWords, speakers: true }), language: 'English', dubbed: !NO_DUB };
})();

const Bench = () => {
  const [mix, setMix] = useState<VideoMix>(DEFAULT_VIDEO_MIX);
  const [levels, setLevels] = useState<MixerLevels>({ source: { db: 0, muted: false }, synth: { db: 0, muted: false } });
  const [solo, setSolo] = useState<'source' | 'synth' | 'both'>('both');
  (window as unknown as { benchMix: unknown }).benchMix = mix;
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [lines, setLines] = useState({ current: 'main', list: [{ id: 'main', name: 'Hindi dub' }] });
  const [inserts, setInserts] = useState<VideoInsert[]>([]);
  const [frame, setFrame] = useState(DEFAULT_FRAME);
  const [tracks, setTracks] = useState<VideoTracks | null>(null);
  const [dub, setDub] = useState<BenchDub>({ syncBank: bank, syncBaseReport: report, syncEdits: null, videoRuns: null });
  const away = useRef<NonNullable<BatchJob['subtitleEdits']>[string]['away']>(undefined);
  const onDub = (patch: Partial<BenchDub>) => setDub((d) => ({ ...d, ...patch }));
  const [linked, setLinked] = useState(true);
  const [t, setT] = useState(0);
  const [rate, setRate] = useState(1);
  const [leadIn, setLeadIn] = useState(0);
  const [trim, setTrim] = useState<VideoTrim | null>(null);
  // A playing clock like the app's: the live time from a ref, the shown time a few times a second.
  const [playing, setPlaying] = useState(false);
  const live = useRef<{ from: number; at: number } | null>(null);
  const getLiveTime = useCallback(() => (live.current ? live.current.from + (performance.now() - live.current.at) / 1000 : null), []);
  useEffect(() => {
    if (!playing) return;
    live.current = { from: t, at: performance.now() };
    const timer = setInterval(() => setT(getLiveTime() ?? 0), 250);
    return () => {
      clearInterval(timer);
      setT(getLiveTime() ?? 0);
      live.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  // A seek while playing moves the live clock too, as the app's audio does.
  const seek = useCallback((s: number) => {
    setT(s);
    if (live.current) live.current = { from: s, at: performance.now() };
  }, []);
  // The app's one Export window (components/ExportFrame.tsx); all its pages are in bench/export-window.html.
  const slot = useStepHeaderSlot();
  const opened = useExportView().opened;
  useEffect(() => {
    setExportNav({ title: 'Bench · Hindi', name: 'Bench - Hindi', off: { davinci: 'Not in the bench', srt: 'Not in the bench', audio: 'Not in the bench' } });
    return () => setExportNav(null);
  }, []);
  const [drops, setDrops] = useState<string[]>([]);
  // What comes and goes by itself, set by hand: benchShift.save('saving' | 'error' | 'saved'), .notice('…'), .steps(120), .ai (services/aiWork.ts).
  const [save, setSave] = useState<'saved' | 'saving' | 'error'>('saved');
  const [notice, setNotice] = useState('');
  const [steps, setSteps] = useState(1);
  (window as unknown as { benchShift: unknown }).benchShift = { save: setSave, notice: setNotice, steps: setSteps, ai: aiWork, moved };
  const [texts, setTexts] = useState<TextItem[]>([]);
  // The Screen page: its saved state, kept here as the app keeps it on the project.
  // ?keep: what the Screen page found is kept on this computer, so a reload does not read the video again.
  const KEEP = new URLSearchParams(location.search).has('keep');
  const [screenText, setScreenText] = useState<unknown>(() => (KEEP ? JSON.parse(localStorage.getItem('bench.screenText') ?? 'null') : null));
  useEffect(() => {
    if (KEEP && screenText) localStorage.setItem('bench.screenText', JSON.stringify(screenText));
  }, [KEEP, screenText]);
  const [looks, setLooks] = useState<VideoLook[]>([]);
  const [cutFx, setCutFxList] = useState<import('../services/cutFx').CutFx[]>([]);
  (window as unknown as { benchCutFx: unknown }).benchCutFx = cutFx;
  const [captionStyle, setCaptionStyle] = useState(DEFAULT_CAPTION_STYLE);
  // The format on the video (the Format page, or said in Chat), until it is kept.
  const [videoFormat, setVideoFormat] = useState<BatchJob['videoFormat']>(null);
  const [mainMove, setMainMove] = useState<ClipTransform>({ zoom: 1, x: 0, y: 0, rotation: 0 });
  const [mainKeys, setMainKeys] = useState<ClipKeys | null>(null);
  const [captions, setCaptions] = useState<EditedSubtitle[]>(TALK ? LINES.map(([start, end, , text]) => ({ start, end, text })) : [
    { start: 0.8, end: 3.2, text: 'नमस्ते, मैं प्रिया हूँ' },
    { start: 3.6, end: 6.4, text: 'आज हम बात करेंगे' },
    { start: 9, end: 12, text: 'आवाज़ के बारे में' },
  ]);
  // The bench's script as the app's lines: the captions are the dub, with an original beside each.
  const [srtOptions, setSrtOptions] = useState<SrtOptions>(DEFAULT_SRT_OPTIONS);
  const benchSegments = captions.map((c, i) => ({
    id: i,
    startTime: c.start,
    endTime: c.end,
    originalText: ['Hello, I am Priya', 'Today we will talk', 'about the voice'][i] ?? '',
    targetText: c.text,
  })) as unknown as AudioSegment[];
  (window as unknown as { benchState: unknown }).benchState = { frame, setFrame, setPlaying, setTrim, trim, setMedia, setMainMove, setTexts, rate, media, inserts, drops, setT, setInserts, looks, setLooks, setCaptions, mainKeys, screenText, texts, tracks, captions, captionStyle, dub };
  /** App.tsx handleArrangeV1, on the bench's own state. */
  const project = { id: 'bench', language: 'Bengali', videoFormat, captionStyle, ...dub, videoTrim: trim, videoInserts: inserts, videoTracks: tracks, videoTexts: texts, videoLooks: looks, videoTransform: { ...mainMove, keys: mainKeys }, subtitleEdits: { 'target:synced': { cues: captions, basis: '', ...(away.current && { away: away.current }) } } } as unknown as BatchJob;
  const onArrangeV1 = (map: TimeMap, how: ArrangeHow) => {
    const out = arrangeV1(project, map, how) as Partial<BatchJob>;
    if (!('videoRuns' in out)) return;
    onDub({ videoRuns: out.videoRuns ?? null, syncBank: (out.syncBank ?? dub.syncBank) as typeof bank, syncBaseReport: (out.syncBaseReport ?? dub.syncBaseReport) as typeof report, syncEdits: out.syncEdits ?? null });
    setTrim(out.videoTrim ?? null);
    if (out.videoTransform) setMainMove(mainTransform(out.videoTransform));
    if (out.videoInserts) setInserts(out.videoInserts);
    if (out.videoTexts) setTexts(out.videoTexts);
    if (out.videoLooks) setLooks(out.videoLooks);
    const cues = out.subtitleEdits?.['target:synced'];
    if (cues) {
      setCaptions(cues.cues);
      away.current = cues.away;
    }
  };
  /** App.tsx handleWholeEdit, the same way. */
  const onWhole = (change: (job: BatchJob) => { updates: Partial<BatchJob> }, label: string, cues?: EditedSubtitle[]) => {
    const { updates: out } = change(project);
    (window as unknown as { benchSteps: string[] }).benchSteps = [...((window as unknown as { benchSteps?: string[] }).benchSteps ?? []), label];
    onDub({
      ...('videoRuns' in out && { videoRuns: out.videoRuns ?? null }),
      ...(out.syncBank && { syncBank: out.syncBank as typeof bank }),
      ...(out.syncBaseReport && { syncBaseReport: out.syncBaseReport as typeof report }),
      ...('syncEdits' in out && { syncEdits: out.syncEdits ?? null }),
    });
    if ('videoTrim' in out) setTrim(out.videoTrim ?? null);
    if (out.videoInserts) setInserts(out.videoInserts);
    if (out.videoTexts) setTexts(out.videoTexts);
    if (out.videoLooks) setLooks(out.videoLooks);
    if ('captionStyle' in out) setCaptionStyle(normalizeCaptionStyle(out.captionStyle));
    if ('videoFormat' in out) setVideoFormat(out.videoFormat ?? null);
    const list = cues ?? out.subtitleEdits?.['target:synced']?.cues;
    if (list) setCaptions(list);
  };
  return (
    <V1RunsContext.Provider value={dub.videoRuns}>
    <VideoEditWindow
      cutFx={cutFx}
      onCutFxChange={setCutFxList}
      runs={dub.videoRuns}
      onArrangeV1={onArrangeV1}
      whole={{ project, apply: onWhole }}
      captionsLinked={linked}
      onCaptionsLinkedChange={setLinked}
      video={{ url: BENCH_VIDEO, name: BENCH_VIDEO.split('/').pop() ?? 'video.mp4' }}
      projectId="bench"
      videoFile={() => fetch(BENCH_VIDEO).then((r) => r.blob()).then((b) => new File([b], BENCH_VIDEO.split('/').pop() ?? 'video.mp4', { type: 'video/mp4', lastModified: 1 }))}
      screenText={screenText}
      onScreenTextChange={setScreenText}
      scriptPairs={[
        { line: 1, source: 'Breathe in slowly.', target: 'धीरे-धीरे साँस लें।', start: 1, end: 4 },
        { line: 2, source: 'Chapter 2 - The Pause', target: 'अध्याय 2 - ठहराव', start: 9, end: 12 },
        { line: 3, source: 'Today we will talk about the voice.', target: 'आज हम आवाज़ के बारे में बात करेंगे।', start: 14, end: 17 },
      ]}
      script={benchScript}
      clock={{ currentTime: t, isPlaying: playing, playbackRate: 1, getLiveTime }}
      projectName="Bench"
      saveState={save}
      saveMessage="The edited dub could not be rendered."
      onRetrySave={() => setSave('saving')}
      saveNotice={notice}
      aiProject={project as unknown as BatchJob}
      targetLanguage="Hindi"
      captions={captions}
      captionsEdited={false}
      onCaptionsChange={setCaptions}
      onCaptionsWithDub={setCaptions}
      onCaptionsReset={() => {}}
      captionLimits={{ maxChars: 25, maxLines: 1 }}
      srtOptions={srtOptions}
      onSrtOptionsChange={setSrtOptions}
      captionWords={[]}
      captionStyle={captionStyle}
      onCaptionStyleChange={setCaptionStyle}
      captionSaidWords={[]}
      wordTiming={{ status: 'idle', retry: () => {} }}
      onSeek={seek}
      onTogglePlay={() => setPlaying((p) => !p)}
      total={videoTimelineEnd(inserts, Math.max(30, ...texts.map((x) => x.end)))}
      playbackRate={rate}
      onPlaybackRateChange={setRate}
      timelines={{
        ...lines,
        onSwitch: (current) => setLines((l) => ({ ...l, current })),
        onAdd: (copy) => setLines((l) => ({ current: `t${l.list.length}`, list: [...l.list, { id: `t${l.list.length}`, name: copy ? 'Copy' : 'Timeline 2' }] })),
        onRename: (name) => setLines((l) => ({ ...l, list: l.list.map((t) => (t.id === l.current ? { ...t, name } : t)) })),
        onRemove: () => setLines((l) => ({ current: l.list[0].id, list: l.list.filter((t) => t.id !== l.current) })),
        onBringIn: (name, clips) => {
          setLines((l) => ({ current: `t${l.list.length}`, list: [...l.list, { id: `t${l.list.length}`, name }] }));
          setInserts(clips);
        },
      }}
      leadIn={leadIn}
      onLeadInChange={(seconds, cut) => {
        setLeadIn(seconds);
        if (cut !== undefined) setTrim(cut);
      }}
      renderTimeline={(lanes, onDropVideo, tools, transport, trackView, videoBridge) => REAL ? (
        <RealTimeline steps={steps} total={videoTimelineEnd(inserts, Math.max(0, ...texts.map((x) => x.end)))} dub={dub} onDub={onDub} lanes={lanes} onDropVideo={onDropVideo} tools={tools} transport={transport} trackView={trackView} videoBridge={videoBridge} t={t} onSeek={seek} leadIn={leadIn} onLeadInChange={setLeadIn} playing={playing} getLiveTime={getLiveTime} />
      ) : (
        <StandIn lanes={lanes} onDropVideo={(files) => { setDrops((d) => [...d, ...files.map((f) => f.name)]); onDropVideo(files, t); }} tools={tools} transport={transport} t={t} onSeek={seek} />
      )}
      inserts={inserts}
      onInsertsChange={(clips) => setInserts(clips)}
      videoTracks={tracks}
      onVideoTracksChange={setTracks}
      trim={trim}
      onTrimChange={setTrim}
      renderExport={(info) => (
        <>
          {slot && createPortal(<button type="button" data-export-button onClick={() => showExport('video')} className="order-last h-[30px] px-3 rounded-[7px] bg-indigo-500 text-[12.5px] font-semibold text-white">Export</button>, slot)}
          <ExportFrame />
          {opened.includes('video') && (
            <VideoExportWindow
              queueInfo={{ jobId: 'bench', project: 'Bench · Hindi' }}
              onClose={() => {}}
              videoUrl={BENCH_VIDEO}
              loadVideo={async () => (await fetch(BENCH_VIDEO)).blob()}
              videoName="review-video-demo.mp4"
              insertLimit={info.insertLimit}
              dub={SILENT_DUB}
              texts={texts}
              audioReady
              captions={info.captions}
              words={[]}
              style={captionStyle}
              trim={info.trim}
              length={info.length}
              videoSize={info.videoSize}
              defaultName="Bench - Hindi"
              mix={mix}
              onError={(err) => console.error(err)}
            />
          )}
          {opened.includes('queue') && <RenderQueueWindow onRenderAll={() => {}} onStop={() => {}} onError={(err) => console.error(err)} />}
        </>
      )}
      mix={mix}
      onMixChange={(next) => setMix(normalizeVideoMix(next))}
      audioTracks={[{ name: 'Soft pad.wav', gainDb: -6, color: '#84cc16' }]}
      monitor={{ levels, set: (track, patch) => setLevels((was) => ({ ...was, [track]: { ...was[track], ...patch } })), solo, hear: setSolo }}
      onListenTrack={async () => ({ noise: 35, hum: 20, echo: 0, deEss: 30, lowCut: 80 })}
      texts={texts}
      looks={looks}
      onLooksChange={setLooks}
      mainTransform={mainMove}
      mainKeys={mainKeys}
      onMainTransformChange={(move, keys) => {
        setMainMove(move);
        setMainKeys(keys);
      }}
      onTextsChange={setTexts}
      frame={frame}
      onFrameChange={setFrame}
      media={media}
      onMediaChange={setMedia}
    />
    </V1RunsContext.Provider>
  );
};

/**
 * ?header: the app's own bar over the window, on a made-up project, to see that its two sides keep off the steps.
 * ?header=busy, extra, low, setup, changed or error shows it in that state; &step=1 to 3 as another step has it.
 */
const BenchHeader = () => {
  const params = new URLSearchParams(location.search);
  const state = params.get('header');
  const job = {
    id: 'bench',
    file: new File([], 'Why do we suffer so much.mp4', { type: 'video/mp4' }),
    segments: Array.from({ length: 42 }, () => ({})),
    status: state === 'error' ? 'ERROR' : 'COMPLETED',
    syncedAudioUrl: 'blob:bench',
    syncReport: { lines: [] },
    createdAt: 1,
  } as unknown as BatchJob;
  return (
    <ProHeader
      activeJob={job}
      projects={[job]}
      activeStep={Number(params.get('step')) || 4}
      onStepChange={() => {}}
      openUpTo={4}
      sourceLanguage="English"
      targetLanguage="Hindi"
      mediaDuration={254}
      activity={state === 'busy' ? { label: 'Dubbing', detail: 'Line 12 of 42', fraction: 0.3 } : null}
      syncPendingCount={state === 'changed' ? 2 : 0}
      quota={{ used: state === 'extra' ? 6_300_000 : state === 'low' ? 6_000_000 : 400_000, limit: 6_300_000, extraCredit: state === 'extra' } as never}
      elevenLabsReady={state !== 'setup'}
      translationReady
      onOpenQueue={() => {}}
      onResetSession={() => document.body.setAttribute('data-new-dub', '1')}
    />
  );
};

createRoot(document.getElementById('root')!).render(
  <>
    {/* The app's bar, as Video edit finds it: its height, and the place for the step's buttons */}
    {new URLSearchParams(location.search).has('header') ? (
      <BenchHeader />
    ) : (
      <header id="app-header" className="relative z-[46] h-11 px-4 flex items-center gap-1 bg-[#0d0f14] border-b border-edge text-slate-300 text-[13px]">
        <span className="flex-1">The app's bar</span>
        <div id="step-header-slot" className="contents" />
      </header>
    )}
    <Bench />
    <PresetShareWindow />
  </>
);
