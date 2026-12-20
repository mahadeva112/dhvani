// Speaker change bench: Review's notice for dubbed lines given to another
// speaker (SpeakerChangeNotice), and the "Old voice" mark on a line's speaker
// chip, on made-up lines, to look at without a project. Open
// bench/speaker-change.html on the "bench" server. Nothing voices.
import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SpeakerChangeNotice, OldVoiceMark } from '../components/SpeakerChangeNotice';
import { SpeakerPicker } from '../components/SpeakerPanel';
import { speakerChangedLines } from '../services/speakerChange';
import { creditsFor } from '../services/autoRetake';

const COLORS: Record<string, string> = { 'Speaker 1': '#4f9cf0', 'Speaker 2': '#e0679b', 'Speaker 3': '#e0a83a' };
const LINES = [
  { id: 1, speaker: 'Speaker 1', text: 'आज आम कितने के हैं?' },
  { id: 2, speaker: 'Speaker 2', text: 'यहाँ से मत लो, ये हमेशा महंगे होते हैं।' },
  { id: 3, speaker: 'Speaker 1', text: 'एक बार पूछ तो लूँ।' },
  { id: 4, speaker: 'Speaker 2', text: 'अस्सी रुपये किलो, साहब। सीधे खेत से।' },
  { id: 5, speaker: 'Speaker 2', text: 'देखा? मैंने कहा था।' },
  { id: 6, speaker: 'Speaker 2', text: 'आपके लिए सत्तर। आख़िरी दाम।' },
];
// As dubbed: every line voiced as the speaker it had then.
const BANK = { lines: LINES.map((l) => ({ key: String(l.id), speaker: l.speaker })) };
const REPORT = { units: LINES.map((l) => ({ key: String(l.id), cueIds: [l.id], text: l.text })) };

const Bench = () => {
  const [segments, setSegments] = useState(() => LINES.map((l) => ({ ...l, speaker: l.id === 4 || l.id === 6 ? 'Speaker 3' : l.speaker })));
  const [voiced, setVoiced] = useState<string[]>([]);
  const [running, setRunning] = useState<{ done: number; of: number } | null>(null);
  const bank = useMemo(() => ({ lines: BANK.lines.map((l) => (voiced.includes(l.key) ? { ...l, speaker: segments.find((s) => String(s.id) === l.key)!.speaker } : l)) }), [voiced, segments]);
  const changes = speakerChangedLines(segments, bank, REPORT);
  const byCue = new Map(changes.map((c) => [c.key, c]));
  const speakers = [...new Set(segments.map((s) => s.speaker))].map((name) => ({ name, color: COLORS[name] ?? '#888', count: 0, seconds: 0 }));
  const retake = changes.filter((c) => c.to !== null);
  const credits = retake.reduce((sum, c) => sum + creditsFor(REPORT.units.find((u) => u.key === c.key)!.text), 0);
  const noVoice = [...new Set(retake.map((c) => c.to as string))].filter((name) => !voiceOf[name]);
  const run = () => {
    const keys = retake.map((c) => c.key);
    keys.forEach((key, i) =>
      setTimeout(() => {
        setRunning(i + 1 < keys.length ? { done: i + 1, of: keys.length } : null);
        setVoiced((v) => [...v, key]);
      }, 700 * (i + 1))
    );
    setRunning({ done: 0, of: keys.length });
  };
  return (
    <div className="min-h-screen bg-[#06080d] p-6 flex flex-col gap-3 max-w-4xl text-slate-200">
      <p className="text-[12px] text-slate-500">Lines 4 and 6 were given to Speaker 3 after the dub. Pick a voice, then Retake.</p>
      <SpeakerChangeNotice
        retakeLines={retake.map((c) => Number(c.key))}
        noVoice={noVoice}
        syncLines={changes.filter((c) => c.to === null).map((c) => Number(c.key))}
        credits={credits}
        running={running}
        onRetake={run}
        onStop={() => setRunning(null)}
        onPickVoice={(speaker) => {
          voiceOf[speaker] = 'kabir';
          setSegments((s) => [...s]);
        }}
      />
      <div className="rounded-xl border border-edge divide-y divide-slate-800">
        {segments.map((seg) => (
          <div key={seg.id} className="flex items-center gap-3 px-3 h-11">
            <span className="w-5 text-slate-500 font-mono text-[12px]">{seg.id}</span>
            <span className="inline-flex items-center w-44">
              <SpeakerPicker
                value={seg.speaker}
                speakers={speakers}
                onChange={(speaker) => setSegments((all) => all.map((s) => (s.id === seg.id ? { ...s, speaker } : s)))}
                newSpeaker={`Speaker ${speakers.length + 1}`}
                chip
              />
              {byCue.has(String(seg.id)) && <OldVoiceMark from={byCue.get(String(seg.id))!.from} />}
            </span>
            <span className="text-[14px]">{seg.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const voiceOf: Record<string, string> = { 'Speaker 1': 'aarav', 'Speaker 2': 'meera' };

createRoot(document.getElementById('root')!).render(<Bench />);
