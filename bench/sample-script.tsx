// Sample script bench: the real Translate card, Review's translation panel and
// the real window over made-up projects. It keeps what is added, so run it
// against a backend with a config folder of its own (DHVANI_CONFIG_DIR), never
// the app's: open bench/sample-script.html on "bench-live".
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { TargetScriptChoice } from '../components/TargetScriptChoice';
import { SampleScriptWindow } from '../components/SampleScriptWindow';
import { ReviewTranslationPanel } from '../components/review/ReviewTranslationPanel';
import { useSamples } from '../components/useSamples';
import { sampleInUse, wordCount } from '../services/sampleScripts';
import { retranslateCues } from '../services/subtitleService';
import type { AudioSegment, BatchJob } from '../types';

const LINES = ['If you sit quietly for just ten minutes', 'every day, your life will change.', 'Isn’t it so?'];
const SEGMENTS = LINES.map((textSource, i) => ({ id: i + 1, startTime: i * 3, endTime: i * 3 + 2.6, duration: 2.6, speaker: 'Speaker', textSource })) as AudioSegment[];
const project = (id: string, name: string, language: string, lines: string[]) =>
  ({ id, name, language, updatedAt: Date.now(), segments: lines.map((textTarget, i) => ({ id: i, textTarget, startTime: i, endTime: i + 1 })) }) as unknown as BatchJob;
const PROJECTS = [
  project('p1', 'Example project one', 'Hindi', ['देखिए, सुबह उठते ही', 'आप क्या करते हैं?', 'फोन उठाते हैं, है ना?']),
  project('p2', 'Not translated', 'Hindi', []),
  project('p3', 'Example in Bengali', 'Bengali', ['দেখুন, সকালে উঠে', 'আপনি কী করেন?']),
];

const Bench = () => {
  const [language, setLanguage] = useState('Hindi');
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState(false);
  const [said, setSaid] = useState('');
  const samples = useSamples(language);
  const used = sampleInUse(samples.samples);
  return (
    <div className="p-4">
      <button type="button" className="mb-2 rounded bg-slate-800 px-3 py-1" onClick={() => setPanel(true)}>Review panel</button> <span id="said">{said}</span>
      <TargetScriptChoice
        segments={SEGMENTS}
        spokenLanguage="English"
        targetLanguage={language}
        languages={['Hindi', 'Bengali', 'Tamil']}
        onTargetLanguageChange={setLanguage}
        isTranscribing={false}
        isTranslating={false}
        translationStyleName="Sadhguru"
        translationSummary="Your gateway"
        onOpenPromptModal={() => {}}
        sample={samples.samples ? used && { name: used.name, words: wordCount(used.text) } : undefined}
        sampleCount={samples.samples?.samples.length}
        onOpenSamples={() => setOpen(true)}
        onFitToVoiceChange={() => {}}
        onTranslate={async (mode) => {
          const done = await retranslateCues(SEGMENTS, { targetLanguage: language, natural: mode === 'natural' || mode === 'flow', pausesAfter: mode === 'flow', fast: mode === 'fast', threeStep: mode === 'threeStep' } as never);
          setSaid(`${done.segments.map((s) => s.textTarget).join(' / ')} | sample ${done.terms?.sample ?? 'none'}`);
        }}
        onUseOwnScript={() => {}}
      />
      <ReviewTranslationPanel
        open={panel}
        onClose={() => setPanel(false)}
        scriptIsCustom={false}
        translationStyleName="Sadhguru"
        onChangeStyle={() => {}}
        targetLanguage={language}
        languages={['Hindi', 'Bengali', 'Tamil']}
        onTargetLanguageChange={setLanguage}
        hasSegments
        isTranslating={false}
        onRetranslate={() => {}}
        onPasteScript={() => {}}
        onOpenLearned={() => {}}
        sampleName={used?.name ?? null}
        onOpenSamples={() => {
          setPanel(false);
          setOpen(true);
        }}
      />
      {open && (
        <SampleScriptWindow key={language} onClose={() => setOpen(false)} language={language} samples={samples.samples} readError={samples.error} onChanged={samples.keep} projects={PROJECTS} />
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
