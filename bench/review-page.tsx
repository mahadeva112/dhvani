// The app's bar and the real Review page on made-up lines, with nothing behind
// them, for bench/no-shift.mjs: window.benchShift.set({ … }) changes what comes
// and goes by itself. Nothing here reaches the app's build.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ExpressDubWizard } from '../components/ExpressDubWizard';
import { ProHeader } from '../components/ProHeader';
import { PageNote, PageNotes } from '../components/FloatingNotes';
import { ProcessingStatus, type AudioSegment, type BatchJob } from '../types';
import { moved } from './shifts';
import { bank, bankWav, makeOriginal, report } from './fake-dub';

/** ?step=1: Source & voice. ?step=3: the Dub page, on the made-up dub of fake-dub.ts. ?speakers: two of them. */
const query = new URLSearchParams(location.search);
const STEP = Number(query.get('step')) || 2;
const TWO = query.has('speakers');

const EN = ['So, how did it all begin?', 'It began with one small recording.', 'My voice was the only tool I had.', 'Every morning I wrote down one new idea and said it aloud.', 'Even a single sentence is enough to start.'];
const HI = ['तो यह सब कैसे शुरू हुआ?', 'एक छोटी सी रिकॉर्डिंग से शुरू हुआ।', 'मेरे पास बस मेरी आवाज़ थी।', 'हर सुबह मैं एक नया विचार लिखती और उसे ज़ोर से बोलती।', 'शुरू करने के लिए एक वाक्य भी काफ़ी है।'];
const segments = Array.from({ length: 60 }, (_, i) => {
  const startTime = i * 5 + 0.5;
  const words = EN[i % 5].split(' ');
  return {
    id: i + 1, startTime, endTime: startTime + 4, duration: 4, speaker: TWO && i % 3 === 0 ? 'Speaker 2' : 'Speaker 1',
    textSource: EN[i % 5], originalText: EN[i % 5], textTarget: HI[i % 5], targetText: HI[i % 5],
    words: words.map((text, n) => ({ text, start: startTime + (n * 4) / words.length, end: startTime + ((n + 0.8) * 4) / words.length })),
  };
}) as unknown as AudioSegment[];
const job = {
  id: 'bench', file: new File([], 'One talk.mp4', { type: 'video/mp4' }), segments, status: ProcessingStatus.COMPLETED,
  sourceLanguage: 'English', targetLanguage: 'Hindi', targetSource: 'translation', createdAt: 1, duration: 300,
  ...(STEP !== 2 && { audioBuffer: makeOriginal() }),
  ...(STEP === 3 && { syncBank: bank, syncBankBlob: bankWav, syncReport: report, syncBaseReport: report, syncedBlob: bankWav, syncedAudioUrl: URL.createObjectURL(bankWav) }),
} as unknown as BatchJob;

type Shown = {
  changed: number;
  activity: { label: string; detail: string; fraction: number | null } | null;
  quota: { used: number; limit: number } | null;
  chip: boolean;
  translating: { preview?: string; done?: number; total?: number } | null;
  tags: object | null;
  note: boolean;
};

const Bench = () => {
  const [on, setOn] = useState<Shown>({ changed: 0, activity: null, quota: null, chip: false, translating: null, tags: null, note: false });
  const [list, setList] = useState(segments);
  const [time, setTime] = useState(1);
  (window as unknown as { benchShift: unknown }).benchShift = { set: (next: Partial<Shown>) => setOn((was) => ({ ...was, ...next })), time: setTime, moved };
  const shown = { ...job, segments: list };
  const nothing = () => {};
  const page = {
    activeStep: STEP, activeJob: shown, targetLanguage: 'Hindi', languages: ['Hindi', 'Bengali'], elVoiceId: 'v', usualVoiceId: 'v', availableVoices: [{ voice_id: 'v', name: 'Voice' }],
    isTranscribing: false, isPlaying: false, currentTime: time, duration: 300, trackMode: 'source', videoEditStep: false, fileMakers: {},
    onSeek: setTime, onReplaceSegments: setList, onUpdateSegment: (id: string | number, patch: Partial<AudioSegment>) => setList((was) => was.map((s) => (s.id === id ? { ...s, ...patch } : s))),
    onStepChange: nothing, onFileSelect: nothing, onLoadSampleSession: nothing, onTargetLanguageChange: nothing, onAutoTranscribe: async () => true, onVideoInsertsChange: nothing,
    onPlaySegmentSolo: nothing, onTogglePlay: nothing, onVideoEditStep: nothing, onVideoEditLocked: nothing, onDownloadWav: nothing, onDownloadSrt: nothing, onUpdateJobFields: nothing,
    isTranslatingLanguage: Boolean(on.translating), translationProgress: on.translating, onCancelTranslation: nothing,
    expressionOfLine: () => null, onExpressionLineChange: nothing, expressionPrep: on.tags,
  };
  return (
    <div className="min-h-screen flex flex-col">
      <PageNotes>{on.note && <PageNote tone="rose"><p className="flex-1 text-slate-200">One talk.mp4 could not be saved. Until it saves, closing Dhvani loses the latest changes.</p></PageNote>}</PageNotes>
      <ProHeader
        activeJob={shown} projects={[shown]} activeStep={STEP} onStepChange={nothing} openUpTo={4} sourceLanguage="English" targetLanguage="Hindi" mediaDuration={300}
        activity={on.activity} syncPendingCount={on.changed} quota={on.quota as never} elevenLabsReady translationReady onOpenQueue={nothing} onResetSession={nothing}
        agentChip={on.chip ? <button type="button" className="w-[30px] h-[30px] shrink-0">3</button> : null}
      />
      <main className="flex-1 flex flex-col px-4 py-4 sm:px-6 sm:py-6 lg:px-8 w-full mx-auto min-w-0">
        <ExpressDubWizard {...(page as unknown as React.ComponentProps<typeof ExpressDubWizard>)} />
      </main>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
