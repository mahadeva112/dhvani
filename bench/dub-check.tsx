// Check the dub bench: the real DubCheckWindow on a made-up synced dub of six
// lines and two speakers, with a pretend clock for play, to look at it without
// a synced project. Open bench/dub-check.html on the "bench" server. Nothing
// voices and nothing here reaches the app's build.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { DubCheckWindow } from '../components/DubCheckWindow';
import type { AudioSegment } from '../types';
import type { SyncReport, SyncUnitReport } from '../services/syncService';

const LINES: [string, number, number, string, string, Partial<SyncUnitReport>][] = [
  ['Speaker 1', 0.4, 9.2, 'Every morning, before the sun comes up, the old farmer walks the length of his field and listens.', '[calm] हर सुबह, सूरज निकलने से पहले, बूढ़ा किसान अपने खेत के एक छोर से दूसरे छोर तक चलता है और सुनता है।', {}],
  ['Speaker 1', 10.0, 17.4, 'He says the soil tells you when it is thirsty, if you are quiet enough to hear it.', 'वह कहता है कि मिट्टी ख़ुद बता देती है कि उसे कब पानी चाहिए, [short pause] बस आपको इतना शांत रहना होगा कि आप सुन सकें।', { exceeded: true, exceededBy: 0.7, inSync: false }],
  ['Speaker 2', 18.0, 23.1, 'And what does it sound like?', 'और वह आवाज़ कैसी होती है?', {}],
  ['Speaker 1', 24.0, 35.8, 'Like a breath that is held too long. You feel it more than you hear it.', 'जैसे कोई साँस बहुत देर तक रोकी गई हो। [pause] आप उसे सुनते कम हैं, महसूस ज़्यादा करते हैं।', { short: true, shortBy: 1.6, inSync: false }],
  ['Speaker 2', 37.0, 41.2, 'So the knowledge is passed down.', 'तो यह ज्ञान पीढ़ी दर पीढ़ी चलता आया है।', { silent: true, inSync: false, placedStart: null, placedEnd: null }],
  ['Speaker 1', 42.0, 51.0, 'Passed down, yes. But each of us has to learn to listen again, in our own way.', 'हाँ, चलता आया है। लेकिन हम में से हर एक को फिर से, अपने ढंग से, सुनना सीखना पड़ता है।', {}],
];

const segments: AudioSegment[] = LINES.map(([speaker, start, end, en, hi], i) => ({
  id: `c${i + 1}`,
  startTime: start,
  endTime: end,
  duration: end - start,
  speaker,
  textSource: en,
  textTarget: hi,
}));

const report = {
  units: LINES.map(([speaker, start, end, en, hi, extra], i) => ({
    index: i,
    key: `c${i + 1}`,
    cueIds: [`c${i + 1}`],
    speaker,
    text: hi,
    sourceText: en,
    srcStart: start,
    srcEnd: end,
    placedStart: start,
    placedEnd: end - 0.2 + (extra.exceededBy || 0) - (extra.shortBy || 0),
    offset: 0,
    overrun: null,
    inSync: true,
    silent: false,
    exceeded: false,
    exceededBy: 0,
    short: false,
    shortBy: 0,
    speech: end - start,
    targetChars: null,
    suggestion: null,
    pauseTrimmed: 0,
    ...extra,
  })),
  summary: { inSync: 3, lines: 6, exceeded: 1, short: 1, maxError: 0.1, p90Error: 0.05 },
} as unknown as SyncReport;

const Bench = () => {
  const [segs, setSegs] = useState(segments);
  const [open, setOpen] = useState(true);
  const [time, setTime] = useState(12);
  const [playing, setPlaying] = useState(false);
  const [track, setTrack] = useState<'source' | 'synth' | 'both'>('synth');
  const [log, setLog] = useState<string[]>([]);
  const started = useRef({ at: 0, from: 0 });
  const say = (s: string) => setLog((l) => [s, ...l].slice(0, 6));
  useEffect(() => {
    if (!playing) return;
    started.current = { at: performance.now(), from: time };
    const id = setInterval(() => setTime(started.current.from + (performance.now() - started.current.at) / 1000), 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  return (
    <div className="p-6 text-slate-200 text-sm">
      <button className="px-3 py-1.5 rounded border border-slate-700" onClick={() => setOpen(true)}>
        Check
      </button>
      <pre className="mt-3 text-xs text-slate-500">{log.join('\n')}</pre>
      <DubCheckWindow
        open={open}
        onClose={() => setOpen(false)}
        report={report}
        segments={segs}
        sourceLanguage="English"
        targetLanguage="Hindi"
        speakerColorOf={new Map([['Speaker 1', '#a78bfa'], ['Speaker 2', '#2dd4bf']])}
        pendingKeys={segs.filter((s, i) => s.textTarget !== segments[i].textTarget).map((s) => String(s.id))}
        // ?speaker: the second line was given to another speaker after the dub.
        oldVoice={new URLSearchParams(location.search).has('speaker') ? { c2: 'Speaker 1' } : undefined}
        video={null}
        onAddVideo={() => say('add video')}
        currentTime={time}
        isPlaying={playing}
        playbackRate={1}
        trackMode={track}
        onTrackMode={(m) => setTrack(m)}
        onTogglePlay={() => setPlaying((p) => !p)}
        onSeek={(t) => {
          setTime(t);
          started.current = { at: performance.now(), from: t };
          say(`seek ${t.toFixed(1)}`);
        }}
        onPlayLine={(s, e) => {
          setTime(s);
          setPlaying(true);
          say(`play line ${s}–${e}`);
        }}
        onUpdateText={(id, text) => setSegs((all) => all.map((s) => (s.id === id ? { ...s, textTarget: text } : s)))}
        onTakes={(key) => say(`takes ${key}`)}
        onSave={() => {
          setOpen(false);
          say('save the dub');
        }}
      />
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
