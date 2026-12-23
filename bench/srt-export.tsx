// Export subtitles bench: the real window (SrtExportModal) on a real Hindi
// dub's aligned words, to look at its layout without a project. Open
// bench/srt-export.html on the "bench" server. As it opens in a project:
//   ?nav            with Export's other tabs and the archive row
//   ?video=/tmp/a.mp4   on a video of yours, its sound too
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { SrtExportModal } from '../components/SrtExportModal';
import { ExportFrame } from '../components/ExportFrame';
import { setExportNav, showExport } from '../components/ExportNav';
import { setArchiveProject } from '../services/archive';
import type { ReviewVideo } from '../components/ReviewVideoPanel';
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

const query = new URLSearchParams(location.search);
const videoUrl = query.get('video');
if (query.has('nav')) {
  setExportNav({ title: 'Bench · Hindi', off: { queue: 'Nothing is in the queue' }, go: (kind) => console.log('go', kind) });
  setArchiveProject('bench', null, 1, () => {});
}

const Bench = () => {
  const [sound, setSound] = useState<Blob | null>(null);
  useEffect(() => {
    if (videoUrl) void fetch(videoUrl).then((r) => r.blob()).then(setSound);
  }, []);
  // Hand edits kept here, as the project keeps them, so Edit works.
  const [edits, setEdits] = useState<Record<string, SubtitleEdit>>({});
  return (
    <>
    <ExportFrame />
    <SrtExportModal
      isOpen
      segments={segments}
      targetLanguage="Hindi"
      exportChoice={{ track: 'target', timing: 'original' }}
      audio={{ original: sound }}
      video={videoUrl ? { url: videoUrl, name: videoUrl } as ReviewVideo : null}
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
    </>
  );
};

showExport('srt');
createRoot(document.getElementById('root')!).render(<Bench />);
