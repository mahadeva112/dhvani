// Video edit bench: the window with the mock video and a stand-in timeline
// that takes dropped files, to look at the Media bin and the Frame dropdown
// without a synced project. Open bench/video-edit.html on the "bench" server.
// Nothing here reaches the app's build: Vite builds index.html only.
import type { VideoLook } from '../services/videoLooks';
import type { ClipKeys, ClipTransform } from '../services/videoEdit';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SyncEditTimeline, type ExtraLane, type LaneClock, type TrackView, type VideoTimelineBridge } from '../components/SyncEditTimeline';
import type { SyncEdits } from '../services/syncEditModel';
import { bank, makeOriginal, report, speakerLanes, TOTAL } from './fake-dub';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { VideoEditWindow } from '../components/VideoEditWindow';
import { PresetShareWindow } from '../components/PresetShareWindow';
import { DEFAULT_CAPTION_STYLE } from '../services/captionStyle';
import { DEFAULT_SRT_OPTIONS, type SrtOptions } from '../services/srtService';
import { DEFAULT_VIDEO_MIX, type MediaItem, type VideoInsert, type VideoTracks, type VideoTrim } from '../services/videoEdit';
import { DEFAULT_FRAME } from '../services/videoFrame';
import type { TextItem } from '../services/textOverlay';
import type { AudioSegment, EditedSubtitle } from '../types';
import { ScriptTableView } from '../components/review/ScriptTableView';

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
const TURBO = new URLSearchParams(location.search).has('turbo');
// ?video=/tmp/screen-text/demo.mp4: another video under the window (the Screen page's test video has English words burned in).
const BENCH_VIDEO = new URLSearchParams(location.search).get('video') || '/docs/mock-assets/review-video-demo.mp4';
const ORIGINAL = REAL ? makeOriginal() : null;

const RealTimeline: React.FC<{ lanes: ExtraLane[]; onDropVideo: (files: File[], time: number, track?: number) => void; tools?: React.ReactNode; transport?: React.ReactNode; trackView?: { value: TrackView; onChange: (view: TrackView) => void }; videoBridge?: VideoTimelineBridge; t: number; onSeek: (t: number) => void; leadIn: number; onLeadInChange: (s: number) => void; playing?: boolean; getLiveTime?: () => number | null }> = ({ lanes, onDropVideo, tools, transport, trackView, videoBridge, t, onSeek, leadIn, onLeadInChange, playing = false, getLiveTime }) => {
  const [edits, setEdits] = useState<SyncEdits | null>(null);
  const [snapOff, setSnapOff] = useState(false);
  const [heights, setHeights] = useState<Record<string, number> | null>(null);
  return (
    <SyncEditTimeline
      bank={bank}
      bankBlob={null}
      baseReport={report}
      edits={edits}
      onChange={(next) => setEdits(next)}
      status={{ state: 'ready' }}
      onRetry={() => {}}
      sourceBuffer={ORIGINAL}
      total={TOTAL}
      targetLanguage="Hindi"
      currentTime={t}
      isPlaying={playing}
      getLiveTime={getLiveTime}
      onSeek={onSeek}
      onPlayFrom={onSeek}
      onClose={() => {}}
      speakerLanes={speakerLanes}
      extraLanes={lanes}
      onDropVideo={onDropVideo}
      extraTools={tools}
      transport={transport}
      trackView={trackView}
      videoBridge={videoBridge}
      syncTools={TURBO}
      snap={!snapOff}
      onSnapChange={(on) => setSnapOff(!on)}
      leadIn={leadIn}
      onLeadInChange={onLeadInChange}
      trackHeights={heights}
      onTrackHeightsChange={setHeights}
      title="Video edit"
    />
  );
};

const Bench = () => {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [inserts, setInserts] = useState<VideoInsert[]>([]);
  const [frame, setFrame] = useState(DEFAULT_FRAME);
  const [tracks, setTracks] = useState<VideoTracks | null>(null);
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
  const [drops, setDrops] = useState<string[]>([]);
  const [texts, setTexts] = useState<TextItem[]>([]);
  // The Screen page: its saved state, kept here as the app keeps it on the project.
  const [screenText, setScreenText] = useState<unknown>(null);
  const [looks, setLooks] = useState<VideoLook[]>([]);
  const [captionStyle, setCaptionStyle] = useState(DEFAULT_CAPTION_STYLE);
  const [mainMove, setMainMove] = useState<ClipTransform>({ zoom: 1, x: 0, y: 0, rotation: 0 });
  const [mainKeys, setMainKeys] = useState<ClipKeys | null>(null);
  const [captions, setCaptions] = useState<EditedSubtitle[]>([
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
  (window as unknown as { benchState: unknown }).benchState = { setPlaying, setMedia, setMainMove, setTexts, rate, media, inserts, drops, setT, setInserts, looks, mainKeys };
  return (
    <VideoEditWindow
      turbo={TURBO}
      scriptLines={TURBO ? benchSegments.map((seg) => ({ key: String(seg.id), start: seg.startTime, end: seg.endTime, target: seg.targetText ?? '', source: seg.originalText ?? '' })) : undefined}
      scriptProps={
        TURBO
          ? {
              onLineText: (key, text) => setCaptions((was) => was.map((c, i) => (String(i) === key ? { ...c, text } : c))),
              renderScriptView: (layout, _query, fontPx) => (
                <ScriptTableView
                  segments={benchSegments}
                  visibleIds={new Set(benchSegments.map((seg) => String(seg.id)))}
                  sourceLanguage="English"
                  targetLanguage="Hindi"
                  getSourceText={(seg) => seg.originalText ?? ''}
                  getTargetText={(seg) => seg.targetText ?? ''}
                  onUpdateLines={(lines) => setCaptions((was) => was.map((c, i) => ({ ...c, text: lines.find((l) => String(l.id) === String(i))?.text ?? c.text })))}
                  getPacing={() => ({ level: 'natural', cps: 12, endsEarlyBy: null })}
                  activeSegmentId={null}
                  isPlaying={playing}
                  onSeek={setT}
                  onPlayPassage={(start) => setT(start)}
                  onTogglePlay={() => setPlaying((was) => !was)}
                  fontSize={fontPx}
                  narrow={layout === 'panel'}
                />
              ),
            }
          : undefined
      }
      onEditScript={TURBO ? () => {} : undefined}
      renderTurboPanel={TURBO ? (pane) => <div className="rounded-xl border border-edge p-3 text-[12.5px] text-slate-300">{pane === 'voices' ? 'Cast rows go here' : 'Dub & sync goes here'}</div> : undefined}
      video={{ url: BENCH_VIDEO, name: BENCH_VIDEO.split('/').pop() ?? 'video.mp4' }}
      screenText={screenText}
      onScreenTextChange={setScreenText}
      scriptPairs={[
        { line: 1, source: 'Breathe in slowly.', target: 'धीरे-धीरे साँस लें।', start: 1, end: 4 },
        { line: 2, source: 'Chapter 2 - The Pause', target: 'अध्याय 2 - ठहराव', start: 9, end: 12 },
        { line: 3, source: 'Today we will talk about the voice.', target: 'आज हम आवाज़ के बारे में बात करेंगे।', start: 14, end: 17 },
      ]}
      clock={{ currentTime: t, isPlaying: playing, playbackRate: 1, getLiveTime }}
      projectName="Bench"
      targetLanguage="Hindi"
      captions={captions}
      captionsEdited={false}
      onCaptionsChange={setCaptions}
      onCaptionsReset={() => {}}
      captionLimits={{ maxChars: 25, maxLines: 1 }}
      srtOptions={srtOptions}
      onSrtOptionsChange={setSrtOptions}
      captionWords={[]}
      captionStyle={captionStyle}
      onCaptionStyleChange={setCaptionStyle}
      captionSaidWords={[]}
      wordTiming={{ status: 'idle', retry: () => {} }}
      onSeek={setT}
      onTogglePlay={() => setPlaying((p) => !p)}
      total={30}
      playbackRate={rate}
      onPlaybackRateChange={setRate}
      leadIn={leadIn}
      onLeadInChange={(seconds, cut) => {
        setLeadIn(seconds);
        if (cut !== undefined) setTrim(cut);
      }}
      renderTimeline={(lanes, onDropVideo, tools, transport, trackView, videoBridge) => REAL ? (
        <RealTimeline lanes={lanes} onDropVideo={onDropVideo} tools={tools} transport={transport} trackView={trackView} videoBridge={videoBridge} t={t} onSeek={setT} leadIn={leadIn} onLeadInChange={setLeadIn} playing={playing} getLiveTime={getLiveTime} />
      ) : (
        <StandIn lanes={lanes} onDropVideo={(files) => { setDrops((d) => [...d, ...files.map((f) => f.name)]); onDropVideo(files, t); }} tools={tools} transport={transport} t={t} onSeek={setT} />
      )}
      inserts={inserts}
      onInsertsChange={(clips) => setInserts(clips)}
      videoTracks={tracks}
      onVideoTracksChange={setTracks}
      trim={trim}
      onTrimChange={setTrim}
      mix={DEFAULT_VIDEO_MIX}
      onMixChange={() => {}}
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
      onClose={() => {}}
    />
  );
};

createRoot(document.getElementById('root')!).render(
  <>
    <Bench />
    <PresetShareWindow />
  </>
);
