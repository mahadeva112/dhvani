import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { CustomScriptAlignModal } from '../components/CustomScriptAlignModal';
import type { AudioSegment } from '../types';

const longList = new URLSearchParams(location.search).has('long');
const segments = Array.from({ length: longList ? 160 : 4 }, (_, index) => {
  const duration = index === 1 ? 0.5 : 3;
  const textSource = index === 1 ? 'unbrokensourcetext'.repeat(20) : 'A source line for the existing video.';
  const textTarget = longList ? 'আগে থেকে থাকা একটি ডাবিং লাইন।' : '';
  return {
    id: index + 1,
    startTime: index * 3,
    endTime: index * 3 + duration,
    duration,
    originalText: textSource,
    targetText: textTarget,
    textSource,
    textTarget,
  } satisfies AudioSegment;
});

function PasteAlignmentFixture() {
  const [open, setOpen] = useState(true);
  const [applied, setApplied] = useState<{ id: string | number; textTarget: string }[]>([]);

  return (
    <>
      <CustomScriptAlignModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onApplyAlignedScript={setApplied}
        segments={segments}
        targetLanguage="Bengali"
      />
      <output id="applied-script" hidden>{JSON.stringify(applied)}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<PasteAlignmentFixture />);
