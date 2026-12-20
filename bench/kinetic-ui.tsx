// Kinetic UI bench: Video edit's "Kinetic text from speech" and the Inspector's "Word by word" card on made-up Hindi captions,
// with the picture drawn by drawTextItem at a scrubbable time. Nothing here reaches the app's build.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { KineticFromSpeech } from '../components/KineticFromSpeech';
import { WordMotionCard } from '../components/WordMotionCard';
import { drawTextItem, textMotion, type TextItem } from '../services/textOverlay';

const cues = [
  { text: 'क्यों कई क्रिएटर्स अपने', start: 0.2, end: 1.6 },
  { text: 'पागल टेक्स्ट डालते हैं', start: 1.9, end: 3.0 },
  { text: 'अपने वीडियो पर?', start: 3.2, end: 4.2 },
];

const App = () => {
  const [texts, setTexts] = useState<TextItem[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [t, setT] = useState(1.2);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.fillStyle = '#3b3129';
    ctx.fillRect(0, 0, 360, 640);
    for (const item of texts) if (item.start <= t && t < item.end) drawTextItem(ctx, item, 360, 640, textMotion(item, t));
  }, [texts, t]);
  const item = texts.find((x) => x.id === sel) ?? null;
  return (
    <div className="flex gap-4 p-4 text-slate-200">
      <div className="w-[300px] flex flex-col gap-3">
        <KineticFromSpeech cues={cues} words={[]} texts={texts} playhead={t} onChange={setTexts} onSelect={setSel} />
        <div className="flex flex-wrap gap-1">
          {texts.map((x) => (
            <button key={x.id} onClick={() => setSel(x.id)} className="text-[11px] border border-edge rounded px-1">{x.text.replace(/\n/g, ' / ')}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <canvas ref={ref} width={360} height={640} style={{ width: 270 }} />
        <input type="range" min={0} max={5} step={0.05} value={t} onChange={(e) => setT(Number(e.target.value))} aria-label="time" />
        <span>{t.toFixed(2)} s</span>
      </div>
      <div className="w-[340px]">{item && <WordMotionCard item={item} at={t - item.start} onChange={(words) => setTexts(texts.map((x) => (x.id === item.id ? { ...x, words } : x)))} />}</div>
    </div>
  );
};
createRoot(document.getElementById('root')!).render(<App />);
