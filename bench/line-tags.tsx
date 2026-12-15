// Line tags bench: Review's open-line tag editor (LineTagEditor) on one made-up
// line, to look at it without a project. Open bench/line-tags.html on the
// "bench" server. Nothing voices or hears.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { LineTagEditor } from '../components/review/LineTagEditor';
import { TagsWindowBody } from '../components/review/PaceTags';
import { measureLines } from '../services/linePace';
import type { VoiceExpression } from '../services/elevenLabsService';
import type { AudioSegment } from '../types';

const LINE = 'वे एक विचार थे, इस बात का विचार कि इंसान क्या बन सकता है।';
const SEGMENT = {
  id: 2, startTime: 10, endTime: 13, duration: 3,
  textSource: 'He was an idea, an idea of what a man could be.',
  textTarget: LINE,
  pausedTarget: 'वे एक विचार थे, [pause 0.6s] इस बात का विचार कि इंसान क्या बन सकता है।',
  words: ['He', 'was', 'an', 'idea,', 'an', 'idea', 'of', 'what', 'a', 'man', 'could', 'be.'].map((text, i) => ({ text, start: 10 + i * 0.22 + (i >= 4 ? 0.6 : 0), end: 10.18 + i * 0.22 + (i >= 4 ? 0.6 : 0) })),
} as unknown as AudioSegment;
const HEARD = '[explaining] वे एक विचार थे, इस बात का विचार कि इंसान क्या [falling pitch] बन सकता है।';

const Bench = () => {
  const [mine, setMine] = useState<string | null>(null);
  const [expression, setExpression] = useState<VoiceExpression>('neutral');
  const [heard, setHeard] = useState<string | null>(null);
  const [hearing, setHearing] = useState(false);
  const [tagsOff, setTagsOff] = useState(false);
  return (
    <div className="min-h-screen bg-[#06080d] p-6">
      <div className="max-w-3xl rounded-lg border border-edge bg-panel p-3 text-slate-100">
        <div className="text-[13.5px]">{LINE}</div>
        <LineTagEditor
          segment={SEGMENT}
          text={LINE}
          entry={mine ? { text: mine, mine: true } : expression === 'natural' && heard ? { text: heard } : null}
          heard={heard}
          listening={false}
          takesTags
          onChange={setMine}
          onReset={() => setMine(null)}
          onHear={() => {
            setHearing(true);
            setTimeout(() => (setHeard(HEARD), setHearing(false)), 600);
          }}
          hearing={hearing}
          onPlayOriginal={() => {}}
          expression={expression}
          onExpressionChange={setExpression}
          tagsOff={tagsOff}
        />
      </div>
      <div className="mt-4 w-[28rem] rounded-lg border border-edge bg-panel">
        <TagsWindowBody
          pace={{ on: true, voiced: true, lines: measureLines([SEGMENT]), onSwitch: () => {}, onEdit: () => {} }}
          segments={[SEGMENT]}
          deliveryOf={() => mine ?? (expression === 'natural' ? heard : null)}
          natural={expression === 'natural'}
          tagsOff={tagsOff}
          onTagsOff={setTagsOff}
          openId={null}
          onPick={() => {}}
        />
      </div>
      <pre id="out" className="mt-4 text-[11px] text-slate-400">{mine ?? '(no own tags)'}</pre>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
