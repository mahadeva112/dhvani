// Learned from your scripts bench: Review's translation panel and the real
// window on a made-up corrected script. It keeps what it learns, so run it
// against a backend with a config folder of its own (DHVANI_CONFIG_DIR), never
// the app's: open bench/learned.html on "bench-live".
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { LearnedWindow } from '../components/LearnedWindow';
import { ReviewTranslationPanel } from '../components/review/ReviewTranslationPanel';
import { BASE_LABELS, startReviewHistory } from '../services/reviewHistory';
import { scriptToTeach } from '../services/learnedLines';
import type { AudioSegment } from '../types';

const LINES: [string, string, string][] = [
  ['This is not a conclusion, this is an observation.', 'यह कोई निष्कर्ष नहीं है, यह एक अवलोकन है।', 'ये कोई नतीजा नहीं है, ये बस देखी हुई बात है।'],
  ['If you come to a conclusion about yourself, you stop growing.', 'यदि आप अपने बारे में निष्कर्ष निकाल लेते हैं, तो आप विकसित होना बंद कर देते हैं।', 'अगर आप अपने बारे में नतीजा निकाल लेते हैं, तो आप बढ़ना बंद कर देते हैं।'],
  ['Every conclusion closes a door.', 'हर निष्कर्ष एक द्वार बंद करता है।', 'हर नतीजा एक दरवाज़ा बंद कर देता है।'],
  ['Just sit quietly.', 'बस चुपचाप बैठिए।', 'बस चुपचाप बैठिए।'],
];
const seg = (i: number, line: string): AudioSegment =>
  ({ id: `c${i}`, textSource: LINES[i][0], textTarget: line, startTime: i * 4, endTime: i * 4 + 3, duration: 3, speaker: 'Sadhguru' }) as unknown as AudioSegment;

const Bench = () => {
  const [panel, setPanel] = useState(true);
  const [open, setOpen] = useState(false);
  const history = startReviewHistory(LINES.map(([, was], i) => seg(i, was)), BASE_LABELS.translation);
  const languages = ['Hindi', 'Bengali', 'Tamil'] as any;
  return (
    <div className="p-6 text-slate-200">
      <button type="button" className="rounded bg-indigo-600 px-3 py-1.5" onClick={() => setPanel(true)}>Open panel</button>
      <ReviewTranslationPanel
        open={panel}
        onClose={() => setPanel(false)}
        scriptIsCustom={false}
        translationStyleName="Sadhguru"
        onChangeStyle={() => {}}
        targetLanguage="Hindi"
        languages={languages}
        onTargetLanguageChange={() => {}}
        hasSegments
        isTranslating={false}
        onRetranslate={() => {}}
        onPasteScript={() => {}}
        onOpenLearned={() => {
          setPanel(false);
          setOpen(true);
        }}
      />
      {open && (
        <LearnedWindow
          onClose={() => setOpen(false)}
          targetLanguage="Hindi"
          languages={languages}
          script={scriptToTeach(LINES.map(([, , now], i) => seg(i, now)), { targetSource: 'translated', reviewHistory: history })}
          projectName="Bench talk"
        />
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
