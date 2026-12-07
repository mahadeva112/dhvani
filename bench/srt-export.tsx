// Export subtitles bench: the real window (SrtExportModal) on a real Hindi
// dub's aligned words, to look at its layout without a project. Open
// bench/srt-export.html on the "bench" server. No audio or video.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SrtExportModal } from '../components/SrtExportModal';
import type { AudioSegment, SubtitleEdit } from '../types';
import words from '../services/testdata/hindi-dub-words.json';

const W = words as [string, number, number][];
const segments: AudioSegment[] = [];
for (let i = 0; i < W.length; i += 12) {
  const part = W.slice(i, i + 12);
  const text = part.map((w) => w[0]).join(' ');
  segments.push({
    id: `s${i}`,
    startTime: part[0][1],
    endTime: part[part.length - 1][2],
    duration: part[part.length - 1][2] - part[0][1],
    speaker: 'Speaker 1',
    textSource: '',
    textTarget: text,
    words: part.map(([t, start, end]) => ({ text: t, start, end })),
  } as AudioSegment);
}

const Bench = () => {
  // Hand edits kept here, as the project keeps them, so Edit works.
  const [edits, setEdits] = useState<Record<string, SubtitleEdit>>({});
  return (
    <SrtExportModal
      isOpen
      onClose={() => {}}
      segments={segments}
      targetLanguage="Hindi"
      exportChoice={{ track: 'target', timing: 'original' }}
      subtitleEdits={edits}
      onSubtitleEditChange={(key, edit) =>
        setEdits((all) => {
          const next = { ...all };
          if (edit) next[key] = edit;
          else delete next[key];
          return next;
        })
      }
    />
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
