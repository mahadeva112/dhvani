// Transcribe-step bench: the real TargetScriptChoice with the small video
// (ReviewVideoDock, compact) beside the transcript, on made-up lines and the
// sample video, to look at Mock C of docs/transcribe-video-mocks.html without
// transcribing anything. Open bench/transcribe-step.html on the "bench"
// server. Nothing here reaches the app's build.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { TargetScriptChoice } from '../components/TargetScriptChoice';
import { ReviewVideoDock } from '../components/review/ReviewVideoDock';
import type { AudioSegment } from '../types';

const LINES: [number, number, string, string][] = [
  [0.0, 3.4, 'Host', 'Welcome back to the show. Today we are talking about water.'],
  [3.6, 7.9, 'Host', 'Our guest has spent ten years working with farmers in the delta.'],
  [8.2, 10.6, 'Guest', 'Thank you, it is great to be here.'],
  [10.9, 15.8, 'Guest', 'When I first went there, nobody was measuring how much rain actually fell.'],
  [16.1, 19.2, 'Guest', 'So we started with a bucket and a notebook.'],
  [19.6, 23.0, 'Host', 'A bucket and a notebook? That sounds almost too simple.'],
  [23.3, 28.9, 'Guest', 'It was simple, and that is why it worked. Every village could do it.'],
  [29.4, 33.0, 'Guest', 'Within a year we had numbers from forty villages.'],
  [33.4, 36.1, 'Host', 'And what did those numbers tell you?'],
  [36.5, 42.2, 'Guest', 'That the rain was not the problem. Where it went after it fell was the problem.'],
  [42.6, 46.0, 'Guest', 'Most of it ran straight into the river.'],
  [46.4, 50.3, 'Host', 'So the fix was keeping it on the land.'],
];
const SEGMENTS: AudioSegment[] = LINES.map(([startTime, endTime, speaker, textSource], i) => ({
  id: i + 1,
  startTime,
  endTime,
  duration: endTime - startTime,
  speaker,
  textSource,
}));
const DURATION = 52;

/** ?novoice: no voice is picked yet. */
const NO_VOICE = new URLSearchParams(location.search).has('novoice');

const Bench: React.FC = () => {
  const [fit, setFit] = useState(true);
  const [time, setTime] = useState(12.4);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [language, setLanguage] = useState('Hindi');
  const startRef = useRef<{ at: number; from: number } | null>(null);
  useEffect(() => {
    if (!playing) return;
    startRef.current = { at: performance.now(), from: time };
    const id = setInterval(() => {
      const s = startRef.current!;
      setTime(Math.min(DURATION, s.from + (performance.now() - s.at) / 1000));
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const seek = (t: number) => {
    setTime(t);
    if (playing) startRef.current = { at: performance.now(), from: t };
  };
  const active = SEGMENTS.find((s) => time >= s.startTime && time < s.endTime);

  return (
    <div className="p-4">
      <TargetScriptChoice
        segments={SEGMENTS}
        spokenLanguage="English"
        targetLanguage={language}
        languages={['Hindi', 'Bengali', 'Tamil']}
        onTargetLanguageChange={setLanguage}
        isTranscribing={false}
        isTranslating={false}
        translationStyleName="Natural, spoken"
        translationSummary="Your gateway — gpt-4.1"
        onOpenPromptModal={() => {}}
        voiceRate={NO_VOICE ? null : ({ syllablesPerSecond: 5.8 } as never)}
        voiceName={NO_VOICE ? '' : 'Aarav'}
        fitToVoice={fit}
        onFitToVoiceChange={setFit}
        onTranslate={async () => {}}
        onUseOwnScript={() => {}}
        onSeek={seek}
        activeSegmentId={active?.id ?? null}
        onApplySegments={() => {}}
        getPlayhead={() => time}
        video={
          <ReviewVideoDock
            compact
            video={{ url: '/samples/dhvani-sample.mp4', name: 'dhvani-sample.mp4' }}
            currentTime={time}
            isPlaying={playing}
            playbackRate={1}
            duration={DURATION}
            lines={SEGMENTS.map((s) => ({ id: String(s.id), start: s.startTime, end: s.endTime, text: s.textSource || '', source: '' }))}
            onSeek={seek}
            onTogglePlay={() => setPlaying((p) => !p)}
            loop={loop}
            onLoopChange={setLoop}
            onReplace={() => {}}
          />
        }
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
