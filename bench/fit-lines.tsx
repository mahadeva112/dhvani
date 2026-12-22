// Fit lines bench: the real FitLinesWindow on made-up lines. Open
// bench/fit-lines.html on the "bench" server for canned answers, or with ?live
// on "bench-live" to ask the text model for real. Nothing is voiced.
import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { FitLinesWindow } from '../components/FitLinesWindow';
import { planFit, type FitFix } from '../services/fitLines';
import { askSameMeaningShorter, type SyncPreviewUnit } from '../services/syncService';

const live = new URLSearchParams(location.search).has('live');
/** English, Hindi, seconds the line has, seconds it takes, the canned answer. */
const LINES: [string, string, number, number, string | null, string?][] = [
  ['The old farmer walks the length of his field every morning.', 'बूढ़ा किसान हर सुबह अपने पूरे खेत का चक्कर लगाता है।', 3.6, 4.0, null],
  ['He is not worried about the rain, because he has seen many summers.', 'वह बारिश के बारे में चिंतित नहीं है, क्योंकि उसने बहुत सारी गर्मियाँ देखी हुई हैं।', 4.2, 5.6, 'उसे बारिश की चिंता नहीं है, क्योंकि उसने बहुत गर्मियाँ देखी हैं।', 'He has no worry about the rain, because he has seen many summers.'],
  ['Do you know why the birds come back to this same tree again and again?', 'क्या आप लोग जानते हैं कि ये पक्षी बार-बार इसी एक पेड़ पर वापस लौटकर क्यों आते हैं?', 4.4, 5.75, 'क्या आप जानते हैं ये पक्षी बार-बार इसी पेड़ पर क्यों लौटते हैं?', 'Do you know why these birds return to this very tree again and again?'],
  ['Water. Water is everything.', 'पानी। पानी ही सब कुछ है।', 1.4, 1.75, null],
  ['Yes.', 'हाँ, बिल्कुल।', 0.3, 0.9, null],
];
const units = LINES.map(([sourceText, text, slot, estimate], i) => ({
  index: i, key: `c${i + 1}`, cueIds: [`c${i + 1}`], text, sourceText, speaker: 'Speaker 1', srcStart: i * 6, srcEnd: i * 6 + slot, nextStart: i * 6 + 6,
  slot, spoken: slot, read: estimate, estimate, overflow: estimate - slot, underflow: 0, status: 'long', targetChars: 1,
})) as SyncPreviewUnit[];

const Bench = () => {
  const items = useMemo(() => planFit(units, 0.3), []);
  const [open, setOpen] = useState(true);
  const [out, setOut] = useState<FitFix[] | null>(null);
  return (
    <main className="p-6 text-slate-200 text-[13px] space-y-3">
      <button type="button" className="h-9 px-4 rounded-xl bg-indigo-600" onClick={() => setOpen(true)}>Open</button>
      {out && <pre id="out" className="whitespace-pre-wrap">{JSON.stringify(out.map(({ unit, text, rate }) => ({ key: unit.key, text, rate })), null, 2)}</pre>}
      <FitLinesWindow
        items={open ? items : null}
        totalLines={24}
        allowed={0.3}
        numberOf={(u) => String(u.index + 1)}
        onAsk={async (item, signal) => {
          if (live) return askSameMeaningShorter({ text: item.unit.text, sourceText: item.unit.sourceText, language: 'Hindi', targetChars: item.targetChars }, { signal });
          await new Promise((r) => setTimeout(r, 500 + item.unit.index * 300));
          const [, , , , text, backTranslation] = LINES[item.unit.index];
          return { text, ...(backTranslation && { backTranslation }), ...(!text && { reason: 'none' as const }) };
        }}
        onClose={() => setOpen(false)}
        onOpenLine={() => setOpen(false)}
        onDub={(fixes) => { setOut(fixes); setOpen(false); }}
      />
    </main>
  );
};
createRoot(document.getElementById('root')!).render(<Bench />);
