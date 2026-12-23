// The Export window with all seven of its pages (components/ExportFrame.tsx) on
// made-up data: open bench/export-window.html on the "bench" server.
//   ?tab=davinci    opens on that page     ?alone    the render queue with no dub on screen
//   ?queue          puts four videos in the queue (kept on this computer: ?empty takes them out)
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ExportFrame } from '../components/ExportFrame';
import { setExportNav, showExport, useExportView, type ExportKind } from '../components/ExportNav';
import { VideoExportWindow } from '../components/VideoExportWindow';
import { DavinciExportWindow } from '../components/DavinciExportWindow';
import { SrtExportModal } from '../components/SrtExportModal';
import { SyncSettingsPanel, defaultSyncOptions } from '../components/SyncPanel';
import { CutListWindow, ProjectSaveWindow } from '../components/ExportExtras';
import { RenderQueueWindow } from '../components/RenderQueueWindow';
import { addToQueue, queueItems, removeFromQueue, setQueueRunning, updateQueueItem } from '../services/renderQueue';
import { DEFAULT_SETTINGS } from '../services/exportPresets';
import { DEFAULT_CAPTION_STYLE } from '../services/captionStyle';
import { DEFAULT_VIDEO_MIX } from '../services/videoEdit';
import { setArchiveProject } from '../services/archive';
import type { AudioSegment } from '../types';

const query = new URLSearchParams(location.search);
const VIDEO = '/docs/mock-assets/review-video-demo.mp4';
const SAID = ['नमस्ते, मैं प्रिया हूँ', 'आज हम बात करेंगे', 'आवाज़ के बारे में', 'जो हम रोज़ सुनते हैं', 'लेकिन समझते नहीं', 'एक अच्छी डबिंग', 'कैसे बनती है', 'यह सिर्फ़ शब्द बदलना नहीं है', 'यह भाव को बचाना है', 'चलिए शुरू करते हैं'];
const lines = SAID.map((text, i) => ({ text, start: 0.6 + i * 2.9, end: 0.6 + i * 2.9 + 2.3, speaker: i === 3 || i === 4 ? 'Arjun' : 'Priya' }));
const segments = lines.map((l, i) => ({ id: `s${i}`, startTime: l.start, endTime: l.end, duration: l.end - l.start, speaker: l.speaker, textSource: '', textTarget: l.text })) as unknown as AudioSegment[];
const units = lines.map((l, i) => ({
  index: i, key: `s${i}`, cueIds: [`s${i}`], speaker: l.speaker, text: l.text, sourceText: '', srcStart: l.start, srcEnd: l.end,
  placedStart: l.start + (i === 6 ? 0.42 : 0), placedEnd: l.end, offset: i === 6 ? 0.42 : 0.02, overrun: null, inSync: i !== 6, silent: false,
  exceeded: i === 7, exceededBy: i === 7 ? 0.31 : 0, short: i === 4, shortBy: i === 4 ? 0.6 : 0, speech: 2.2, targetChars: null,
}));
const report = { language: 'hi', duration: 29.5, tolerance: 0.3, summary: { lines: 10 }, units, join: {}, precision: 'balanced' } as never;
const wav = new Blob([new Uint8Array(44)], { type: 'audio/wav' });
const wait = (ms = 900) => new Promise<void>((done) => setTimeout(done, ms));

if (query.has('empty')) queueItems().slice().forEach((i) => removeFromQueue(i.id));
if (query.has('queue') && queueItems().length === 0) {
  const add = (project: string, presetName: string) => addToQueue({ jobId: 'bench', project, presetName, settings: DEFAULT_SETTINGS, autoDialogue: true, name: project.replace(' · ', ' - '), folder: 'D:\\Dubs\\Videos' });
  const [a, b, , d] = [add('Priya podcast · Tamil', 'YouTube 1080p'), add('Morning talk · Tamil', 'WhatsApp'), add('Guest interview · Telugu', 'YouTube 1080p'), add('Evening session · Bengali', 'Master ProRes')];
  updateQueueItem(a.id, { state: 'done', path: 'D:\\Dubs\\Videos\\Priya podcast - Tamil.mp4', bytes: 58.4e6 });
  updateQueueItem(d.id, { state: 'failed', error: 'The disk is full' });
  updateQueueItem(b.id, { state: 'waiting' });
}

const Bench = () => {
  const view = useExportView();
  const on = (kind: ExportKind) => view.opened.includes(kind);
  const [edits, setEdits] = useState({});
  const [heard, setHeard] = useState<'heard' | 'full'>('heard');
  useEffect(() => {
    if (query.has('alone')) return showExport('queue');
    setExportNav({ title: 'Priya podcast · Hindi', off: query.has('nosub') ? { srt: 'The dub has no lines to subtitle' } : {}, go: showExport });
    showExport((query.get('tab') as ExportKind) || 'video');
  }, []);
  return (
    <>
      <div className="fixed inset-0 flex flex-col bg-[#0c0d0e]">
        <header className="h-11 px-3 flex items-center bg-slate-900 text-slate-200 text-[13px]">
          Export window bench
          <button type="button" data-export-button onClick={() => showExport('video')} className="ml-auto h-[30px] px-3 rounded-[7px] bg-indigo-500 text-white font-semibold">Export</button>
        </header>
        <img src="/docs/mock-assets/review-video-demo.webp" alt="" className="flex-1 min-h-0 object-contain p-6" />
      </div>
      <ExportFrame />
      {on('video') && (
        <VideoExportWindow
          queueInfo={{ jobId: 'bench', project: 'Priya podcast · Hindi' }}
          onClose={() => {}}
          loadVideo={async () => (await fetch(VIDEO)).blob()}
          videoName="review-video-demo.mp4"
          videoUrl={VIDEO}
          insertLimit={30}
          dub={wav}
          audioReady
          captions={[{ start: 1, end: 3, text: SAID[0] } as never]}
          words={[]}
          style={DEFAULT_CAPTION_STYLE}
          trim={null}
          length={29.5}
          videoSize={{ width: 1920, height: 1080 }}
          defaultName="Priya podcast - Hindi"
          mix={DEFAULT_VIDEO_MIX}
          trackCount={1}
          onError={(err) => console.error(err)}
        />
      )}
      <DavinciExportWindow
        open={on('davinci')}
        title="Priya podcast"
        fileStem="Priya podcast"
        report={report}
        dub={wav}
        stems={[{ speaker: 'Priya', blob: wav }, { speaker: 'Arjun', blob: wav }]}
        buildSrt={() => ''}
        subtitleLanguage="Hindi"
        reviewVideoName="review-video-demo.mp4"
        source={new File([wav], 'original.wav', { type: 'audio/wav' })}
        onOpenLine={(key) => console.log('open', key)}
        onError={(err) => console.error(err)}
      />
      <SrtExportModal
        isOpen={on('srt')}
        segments={segments}
        syncedSegments={segments}
        targetLanguage="Hindi"
        exportChoice={{ track: 'target', timing: 'synced' }}
        audio={{ original: null, synced: VIDEO }}
        video={{ url: VIDEO, name: VIDEO } as never}
        subtitleEdits={edits}
        onSubtitleEditChange={(key, edit) => setEdits((all) => ({ ...all, [key]: edit ?? undefined }))}
      />
      <div className="hidden">
        <SyncSettingsPanel
          {...({ variant: 'save', options: defaultSyncOptions(), onOptionsChange: () => {}, synced: true, hasDub: true, isSyncing: false, isCancelling: false, onSync: () => {}, onCancel: () => {}, onBack: () => {} } as never as React.ComponentProps<typeof SyncSettingsPanel>)}
          onDownloadWav={() => {}}
          onDownloadMp3={() => wait()}
          onDownloadWithTracks={() => wait()}
          stems={[{ speaker: 'Priya', color: '#6bb58c' }, { speaker: 'Arjun', color: '#d3a06c' }]}
          onDownloadStem={() => {}}
          onDownloadLines={() => wait()}
          placedLineCount={10}
          onOpenBackground={() => {}}
          backgroundKept
          onDownloadBackground={() => {}}
          onExportVideo={() => showExport('video')}
        />
      </div>
      {on('edl') && <CutListWindow tracks={[1, 2]} onSave={() => wait()} />}
      {on('project') && (
        <ProjectSaveWindow
          onSaveProject={() => wait()}
          script={{ title: 'Hindi script', onSave: () => {}, disabled: false, scope: heard, onScopeChange: setHeard, removedCount: 2 }}
          onExportTranscript={async (format) => ({ status: 'saved', name: `bench.${format}`, downloaded: true, format })}
        />
      )}
      {on('queue') && (
        <RenderQueueWindow
          onRenderAll={() => {
            const next = queueItems().find((i) => i.state === 'waiting');
            setQueueRunning(true);
            if (next) updateQueueItem(next.id, { state: 'running', phase: 'encode', share: 0.42 });
          }}
          onStop={() => {
            setQueueRunning(false);
            const now = queueItems().find((i) => i.state === 'running');
            if (now) updateQueueItem(now.id, { state: 'stopped' });
          }}
          onError={(err) => console.error(err)}
        />
      )}
    </>
  );
};

if (query.has('archive')) setArchiveProject('bench', null, 1, () => {});
createRoot(document.getElementById('root')!).render(<Bench />);
