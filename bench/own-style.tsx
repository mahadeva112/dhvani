// Own translation style bench: Review's translation panel, the Translate card,
// the real Translation style window and the question after an export, over
// made-up projects. It keeps what is made, so run it against a backend with a
// config folder of its own (DHVANI_CONFIG_DIR), never the app's: open
// bench/own-style.html on "bench-live".
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ExportFrame } from '../components/ExportFrame';
import { showExport } from '../components/ExportNav';
import { startRun } from '../services/exportRun';
import { ReviewTranslationPanel } from '../components/review/ReviewTranslationPanel';
import { TargetScriptChoice } from '../components/TargetScriptChoice';
import { TranslationStyleWindow } from '../components/TranslationStyleWindow';
import { StyleAsk } from '../components/style/StyleAsk';
import { useStyles } from '../components/style/parts';
import { bookOf, onOpenStyleWindow, openStyleWindow, ownStyleName, styleLine, type StyleTab } from '../services/ownStyles';
import { BASE_LABELS, startReviewHistory } from '../services/reviewHistory';
import { promptStyleName } from '../services/savedTranslationPrompts';
import { getPresetById } from '../services/translationPromptPresets';
import type { AudioSegment, BatchJob } from '../types';

// English, as first written, as corrected.
const TALK: [string, string, string][] = [
  ['We need no ticket for this.', 'टिकट की क्या जरूरत?', 'टिकट की क्या जरूरत है?'],
  ['The garden looks after itself.', 'बगीचा अपना ध्यान खुद रखता है।', 'बगीचा अपने आप हरा रहता है।'],
  ['The evening has a light of its own.', 'शाम की अपनी रोशनी है।', 'शाम की अपनी आभा है।'],
  ['He found a clever way.', 'उसने चतुर उपाय किया।', 'उसने जुगाड़ लगाया।'],
  ['The train has come.', 'ट्रेन आ गई है!', 'ट्रेन आ गई है।'],
  ['Look at the sky.', 'जरा आसमान देखिए।', 'जरा आसमान देखिए।'],
];
const FILM: [string, string, string][] = [
  ['Boats wait by the river.', 'नावें नदी के पास खड़ी हैं।', 'नावें नदी के पास खड़ी हैं।'],
  ['Birds come back in winter.', 'पक्षी शीतकाल में वापस आते हैं।', 'पंछी सर्दियों में लौट आते हैं।'],
];
const seg = (i: number, textSource: string, textTarget: string) => ({ id: `c${i}`, textSource, textTarget, startTime: i * 4, endTime: i * 4 + 3, duration: 3, speaker: 'Speaker' }) as unknown as AudioSegment;
const project = (id: string, name: string, rows: [string, string, string][], updatedAt: number) =>
  ({
    id,
    name,
    language: 'Hindi',
    updatedAt,
    targetSource: 'custom',
    segments: rows.map(([en, , now], i) => seg(i, en, now)),
    reviewHistory: startReviewHistory(rows.map(([en, was], i) => seg(i, en, was)), BASE_LABELS.script),
  }) as unknown as BatchJob;
const PROJECTS = [project('talk', 'A talk about a garden', TALK, Date.now()), project('film', 'A film about a river', FILM, Date.now() - 86_400_000)];
const LANGUAGES = [{ code: 'Hindi', label: 'Hindi (हिन्दी)' }, { code: 'Bengali', label: 'Bengali (বাংলা)' }, { code: 'Tamil', label: 'Tamil (தமிழ்)' }];

const Bench = () => {
  const [language, setLanguage] = useState('Hindi');
  const [choice, setChoice] = useState({ id: 'sadhguru_spoken', prompt: getPresetById('sadhguru_spoken').prompt });
  const [tab, setTab] = useState<StyleTab | null>(null);
  const [panel, setPanel] = useState(false);
  const [asks, setAsks] = useState(0);
  useEffect(() => onOpenStyleWindow(setTab), []);
  const { styles } = useStyles(language);
  const note = styles ? styleLine(styles.styles.find((s) => s.id === choice.id) ?? styles.common) : '';
  return (
    <div className="p-4 text-slate-200">
      <div className="mb-3 flex gap-2">
        <button type="button" className="rounded bg-slate-800 px-3 py-1" onClick={() => setPanel(true)}>Review panel</button>
        <button type="button" className="rounded bg-slate-800 px-3 py-1" onClick={() => openStyleWindow()}>Style window</button>
        <button type="button" className="rounded bg-slate-800 px-3 py-1" onClick={() => {
          setAsks((n) => n + 1);
          showExport('srt');
          void startRun([{ kind: 'srt', name: 'A talk - Hindi.srt', make: async () => ({ name: 'A talk - Hindi.srt', note: '4 KB' }) }]);
        }}>Export done</button>
      </div>
      <ExportFrame after={<StyleAsk key={asks} projectId="talk" projectName="A talk about a garden" language={language} book={bookOf(choice.id, language)} styleName={ownStyleName(choice.id, language)} job={PROJECTS[0]} />} />
      <TargetScriptChoice
        segments={PROJECTS[0].segments}
        spokenLanguage="English"
        targetLanguage={language}
        languages={LANGUAGES}
        onTargetLanguageChange={setLanguage}
        isTranscribing={false}
        isTranslating={false}
        translationStyleName={promptStyleName(choice.id, language)}
        translationSummary="Your gateway"
        styleNote={note}
        onOpenStyle={() => openStyleWindow()}
        onFitToVoiceChange={() => {}}
        onTranslate={async () => {}}
        onUseOwnScript={() => {}}
      />
      <ReviewTranslationPanel
        open={panel}
        onClose={() => setPanel(false)}
        scriptIsCustom
        translationStyleName={promptStyleName(choice.id, language)}
        styleNote={note}
        onOpenStyle={() => {
          setPanel(false);
          openStyleWindow();
        }}
        targetLanguage={language}
        languages={LANGUAGES}
        onTargetLanguageChange={setLanguage}
        hasSegments
        isTranslating={false}
        onRetranslate={() => {}}
        onPasteScript={() => {}}
      />
      {tab && (
        <TranslationStyleWindow
          key={tab}
          tab={tab}
          onClose={() => setTab(null)}
          currentPrompt={choice.prompt}
          currentPresetId={choice.id}
          targetLanguage={language}
          languages={LANGUAGES}
          projects={PROJECTS}
          openId="talk"
          teaches={PROJECTS[0]}
          projectName="A talk about a garden"
          onSavePrompt={(prompt, id) => setChoice({ id, prompt })}
          onRetranslateSegments={async () => {}}
          segmentCount={6}
        />
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
