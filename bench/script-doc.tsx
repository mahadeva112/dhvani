// The Script view as one document: select, cut, paste, drag and undo across
// lines, with the app's own undo history and keys under it. Open
// bench/script-doc.html on the "bench" server (?lang=Bengali for another
// language); `saved()` in the console gives the lines as the project holds them.
import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import type { AudioSegment } from '../types';
import { ScriptTableView } from '../components/review/ScriptTableView';
import { useReviewUndoKeys, type ReviewUndo } from '../components/review/CueEditBar';
import { recordReviewStep, redoReviewStep, undoReviewStep, type ReviewHistory } from '../services/reviewHistory';

const language = new URLSearchParams(location.search).get('lang') || 'Hindi';
const DUB = [
  'हमें ये समझने की जरूरत है।',
  'शांति न घर में, न सड़क पर मिलती है।',
  'वो केवल हमारे भीतर ही संभव है।',
  'अगर आप ये समझ लें,',
  'तो बाहर की परिस्थिति मधुर बन सकती है।',
  'हमेशा बाहर ही गलत नहीं होता।',
  'नहीं, हमारे घर में सब चिल्ला रहे हैं।',
  'वे बस चिल्ला रहे हैं।',
  'अब ऐसी स्थिति में क्या करें?',
  'ये हमारे भीतर से आते हैं।',
];
// Four minutes, so there are several paragraphs; the last lines are a second speaker's.
const start = Array.from({ length: 40 }, (_, i) => ({
  id: `s${i}`,
  startTime: i * 6,
  endTime: i * 6 + 5,
  duration: 5,
  speaker: i < 34 ? 'Sadhguru' : 'Woman',
  textSource: `Original line ${i + 1}, as it was said.`,
  textTarget: `${i + 1} ${DUB[i % DUB.length]}`,
})) as unknown as AudioSegment[];

const textOf = (s: AudioSegment) => s.textTarget || '';

function Bench() {
  const [state, setState] = useState<{ segments: AudioSegment[]; history: ReviewHistory | null }>({ segments: start, history: null });
  const live = useRef(state.segments);
  live.current = state.segments;
  const [active, setActive] = useState<string | null>(null);
  const step = (move: typeof undoReviewStep | typeof redoReviewStep) => () => setState((s) => (s.history && move(s.history, s.segments)) || s);
  const undo: ReviewUndo = { undoLabel: null, redoLabel: null, baseLabel: null, undo: step(undoReviewStep), redo: step(redoReviewStep), backToBase: () => {} };
  useReviewUndoKeys(true, undo);
  Object.assign(window, { saved: () => live.current.map(textOf), steps: () => state.history?.steps.map((s) => s.label) });
  return (
    <div className="h-screen overflow-auto">
      <ScriptTableView
        segments={state.segments}
        visibleIds={new Set(state.segments.map((s) => String(s.id)))}
        sourceLanguage="English"
        targetLanguage={language}
        getSourceText={(s) => s.textSource || ''}
        getTargetText={textOf}
        onUpdateLines={(lines) => {
          const byId = new Map(lines.map((l) => [String(l.id), l.text]));
          live.current = live.current.map((s) => (byId.has(String(s.id)) ? { ...s, textTarget: byId.get(String(s.id)) } : s));
          const next = live.current;
          setState((s) => recordReviewStep(s.history, s.segments, next));
        }}
        getFit={(_, text) =>
          text.length > 40 ? { tone: 'long', words: 'Too long by 0.8 s' } : text.length > 34 ? { tone: 'tight', words: 'Fits, just' } : text.length < 24 ? { tone: 'short', words: 'Ends 1.2 s early' } : null
        }
        activeSegmentId={active}
        isPlaying={false}
        onSeek={(t) => setActive(String(live.current.find((s) => t >= s.startTime && t < s.endTime)?.id ?? ''))}
        onPlayPassage={() => {}}
        onTogglePlay={() => {}}
        onOpenKeyboard={() => {}}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Bench />);
