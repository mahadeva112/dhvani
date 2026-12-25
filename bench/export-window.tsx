// The Export window with everything in its list (components/ExportFrame.tsx) on
// made-up data: open bench/export-window.html on the "bench" server.
//   ?at=davinci     opens on that one, alone ticked     ?again   opens as the Export button does
//   ?alone    the render queue with no dub on screen     ?queue   puts four videos in the queue (?empty takes them out)
//   ?fail     the MP3 cannot be saved     ?nosub   the dub has no lines to subtitle
// Files are not written: what the backend would answer is made up here.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ExportFrame } from '../components/ExportFrame';
import { setExportNav, showExport, showExportAgain, useExportView, type ExportKind } from '../components/ExportNav';
import { VideoExportWindow } from '../components/VideoExportWindow';
import { DavinciExportWindow } from '../components/DavinciExportWindow';
import { SrtExportModal } from '../components/SrtExportModal';
import { CutListPage, DubAudioPage, ProjectPage, ScriptPage } from '../components/ExportExtras';
import { RenderQueueWindow } from '../components/RenderQueueWindow';
import type { ExportMakers, MadeFile } from '../services/exportPlace';
import { addToQueue, queueItems, removeFromQueue, setQueueRunning, updateQueueItem } from '../services/renderQueue';
import { DEFAULT_SETTINGS } from '../services/exportPresets';
import { DEFAULT_CAPTION_STYLE } from '../services/captionStyle';
import { DEFAULT_VIDEO_MIX } from '../services/videoEdit';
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
const wait = (ms = 500) => new Promise<void>((done) => setTimeout(done, ms));

// The answers of the backend: nothing is written, nothing leaves the page.
const real = window.fetch.bind(window);
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input), location.href);
  if (!url.pathname.startsWith('/api/')) return real(input, init);
  if (url.pathname.endsWith('/export/file')) {
    await wait(700);
    const name = url.searchParams.get('name')!;
    if (query.has('fail') && name.endsWith('.mp3')) return json({ error: { message: 'The disk is full: the file was not saved. Free some space and export again.', code: 'disk_full' } }, 507);
    return json({ path: `${url.searchParams.get('folder')}\\${name}`, bytes: 2_400_000 });
  }
  if (url.pathname.endsWith('/video-export/folder')) return json({ folder: 'C:\\Users\\you\\Documents\\DHVANI\\Videos' });
  if (url.pathname.endsWith('/davinci/folder')) return json({ folder: 'C:\\Users\\you\\Documents\\DHVANI\\For DaVinci\\Priya podcast' });
  if (url.pathname.endsWith('/davinci/resolve')) return json({ installed: true, studio: false, running: true });
  return json({}, 404);
};

const made = async (ext: string): Promise<MadeFile> => {
  await wait(300);
  return { blob: wav, ext };
};
const makers: ExportMakers = {
  wav: () => made('.wav'), mp3: () => made('.mp3'), withTracks: (f) => made(`.${f}`), stem: () => made('.wav'),
  script: (f) => made(f === 'json' ? '.json' : f === 'csv' ? '.csv' : '.txt'), transcript: (f) => made(`.${f}`), project: () => made('.dhvani'),
};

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
  const [choice, setChoice] = useState({ track: 'target' as const, timing: 'synced' as const });
  const [heard, setHeard] = useState<'heard' | 'full'>('heard');
  const open = () => (query.has('at') ? showExport(query.get('at') as ExportKind, { only: true }) : showExportAgain('video'));
  useEffect(() => {
    if (query.has('alone')) return showExport('queue');
    setExportNav({ title: 'Priya podcast · Hindi', name: 'Priya podcast - Hindi', off: query.has('nosub') ? { srt: 'The dub has no lines to subtitle' } : {} });
    open();
  }, []);
  return (
    <>
      <div className="fixed inset-0 flex flex-col bg-[#0c0d0e]">
        <header className="h-11 px-3 flex items-center bg-slate-900 text-slate-200 text-[13px]">
          Export window bench
          <button type="button" data-export-button onClick={() => showExportAgain('video')} className="ml-auto h-[30px] px-3 rounded-[7px] bg-indigo-500 text-white font-semibold">Export</button>
        </header>
        <img src="/docs/mock-assets/review-video-demo.webp" alt="Sadhguru" className="flex-1 min-h-0 object-contain p-6" />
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
        isOpen={on('srt') || on('cues')}
        large={on('cues')}
        segments={segments}
        syncedSegments={segments}
        targetLanguage="Hindi"
        exportChoice={choice}
        onExportChoiceChange={(next) => setChoice(next as never)}
        audio={{ original: null, synced: VIDEO }}
        voice={{ words: null, status: 'idle' as never }}
        video={{ url: VIDEO, name: VIDEO } as never}
        subtitleEdits={edits}
        onSubtitleEditChange={(key, edit) => setEdits((all) => ({ ...all, [key]: edit ?? undefined }))}
      />
      {on('audio') && (
        <DubAudioPage
          makers={makers}
          withTracks
          speakers={[{ speaker: 'Priya', color: '#6bb58c' }, { speaker: 'Arjun', color: '#d3a06c' }]}
          lines={{ count: 10, make: () => made('.zip') }}
          background={() => made('.wav')}
          onOpenBackground={() => console.log('background')}
          oldVoiceLines={query.has('old') ? [4, 9] : []}
        />
      )}
      {on('project') && <ProjectPage makers={makers} />}
      {on('script') && <ScriptPage makers={makers} title="Hindi script" has make={(f) => (f === 'docx' ? made('.docx') : makers.script(f))} scope={heard} onScopeChange={setHeard} removedCount={2} />}
      {on('edl') && <CutListPage tracks={[1, 2]} make={() => made('.edl')} />}
      {on('queue') && <RenderQueueWindow onRenderAll={() => setQueueRunning(true)} onStop={() => setQueueRunning(false)} onError={(err) => console.error(err)} />}
    </>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
