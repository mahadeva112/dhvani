// Animation builder bench: the Inspector's Animation tab on one text beside its picture (?), every ready animation
// made of layers as film strips (?strips=in|out|loop&from=0&n=20&script=bn), or captions playing one (?caption=id).
// Nothing here reaches the app's build.
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { TextPanel } from '../components/TextPanel';
import { drawTextItem, newTextItem, textMotion, withMotion, type TextItem } from '../services/textOverlay';
import { captionAnimAt, DEFAULT_CAPTION_STYLE, drawCaption, withCaptionMotion } from '../services/captionStyle';
import { PRESETS } from '../services/motion/play';
import { buildTimes } from '../services/motion/build';

const q = new URLSearchParams(location.search);
const WORDS: Record<string, string> = { en: 'Inner peace', bn: 'অন্তরের শান্তি', hi: 'भीतर की शान्ति' };
const text = (script = 'en'): TextItem => ({ ...newTextItem(0, 10, 'bench'), text: WORDS[script], size: 16, x: 0.5, y: 0.5, start: 0, end: 5, animIn: 'none', animOut: 'none', effect: 'plain', color: '#ffffff' });

const Draw: React.FC<{ w: number; h: number; paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void }> = ({ w, h, paint }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.fillStyle = '#23252b';
    ctx.fillRect(0, 0, w * 2, h * 2);
    paint(ctx, w * 2, h * 2);
  });
  return <canvas ref={ref} width={w * 2} height={h * 2} style={{ width: w, height: h }} />;
};

const Strips = () => {
  const part = q.get('strips') as 'in' | 'out' | 'loop';
  const script = q.get('script') ?? 'en';
  const list = PRESETS.filter((p) => p.build?.[part]).slice(Number(q.get('from') ?? 0), Number(q.get('from') ?? 0) + Number(q.get('n') ?? 18));
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2 text-slate-300">
      {list.map((p) => {
        const item = withMotion(text(script), p.id);
        const t = buildTimes(item.build!, 5000, { letters: 12, words: 2, lines: 1 });
        const [a, b] = part === 'in' ? [0, t.inEnd] : part === 'out' ? [t.outStart, 5000] : [t.inEnd, t.inEnd + t.loopMs];
        return (
          <div key={p.id} className="flex items-center gap-1">
            <span className="w-[110px] shrink-0 text-[10px] leading-tight">{p.name}</span>
            {[0.08, 0.25, 0.45, 0.65, 0.95].map((s) => (
              <Draw key={s} w={106} h={60} paint={(ctx, w, h) => void drawTextItem(ctx, item, w, h, textMotion(item, (a + (b - a) * s) / 1000))} />
            ))}
          </div>
        );
      })}
    </div>
  );
};

const Captions = () => {
  const style = (q.get('caption') ?? '').split(',').reduce((s, id) => withCaptionMotion(s, id), { ...DEFAULT_CAPTION_STYLE, size: 9 });
  const cue = { start: 0, end: 4, text: WORDS[q.get('script') ?? 'en'] + ' ' + WORDS[q.get('script') ?? 'en'] };
  return (
    <div className="grid grid-cols-4 gap-1 p-2">
      {[0.05, 0.15, 0.3, 0.45, 0.6, 0.9, 1.4, 2, 3, 3.4, 3.7, 3.95].map((t) => (
        <Draw key={t} w={240} h={135} paint={(ctx, w, h) => void drawCaption(ctx, cue.text, style, w, h, -1, undefined, captionAnimAt(style, [cue], cue, t))} />
      ))}
    </div>
  );
};

const Builder = () => {
  const [texts, setTexts] = useState<TextItem[]>(() => [q.get('preset') ? withMotion(text(q.get('script') ?? 'en'), q.get('preset')!) : text(q.get('script') ?? 'en')]);
  const [t, setT] = useState(0.4);
  (window as unknown as { benchTexts: TextItem[] }).benchTexts = texts;
  return (
    <div className="flex gap-3 p-3 text-slate-200">
      <div className="flex flex-col gap-2">
        <Draw w={560} h={315} paint={(ctx, w, h) => void drawTextItem(ctx, texts[0], w, h, textMotion(texts[0], t))} />
        <input type="range" min={0} max={4.99} step={0.01} value={t} onChange={(e) => setT(Number(e.target.value))} aria-label="time" />
        <span>{t.toFixed(2)} s</span>
      </div>
      <div className="ve-pro w-[330px] h-[860px] flex flex-col bg-[#101113]">
        <TextPanel texts={texts} selectedId="bench" onSelect={() => {}} onChange={setTexts} playhead={t} total={10} onSeek={setT} part="editor" section="animation" />
      </div>
    </div>
  );
};
createRoot(document.getElementById('root')!).render(q.get('strips') ? <Strips /> : q.has('caption') ? <Captions /> : <Builder />);
