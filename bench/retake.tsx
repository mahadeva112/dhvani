// Retake bench: the real retake window (TakesPanel in a FloatingWindow) on a
// made-up line with four takes, to look at its layout without a synced
// project. Open bench/retake.html on the "bench" server. Nothing voices:
// Retake only waits a moment. Nothing here reaches the app's build.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { FloatingWindow } from '../components/FloatingWindow';
import { TakesPanel, TakesTitle } from '../components/TakesPanel';
import type { SyncUnitReport } from '../services/syncService';
import type { LineTakes, SyncTake } from '../services/syncTakesService';

const RATE = 8000;
const TEXT = 'यह जो अनुभव है, वह शब्दों से परे है';

/** A float WAV of made-up speech, `seconds` per take, takes one after the other. */
const makeBank = (lengths: number[]) => {
  const total = lengths.reduce((a, b) => a + b, 0) * RATE;
  const samples = new Float32Array(Math.ceil(total));
  let at = 0;
  for (const seconds of lengths) {
    const n = Math.round(seconds * RATE);
    for (let i = 0; i < n; i++) {
      const env = Math.sin((Math.PI * i) / n) ** 0.6 * (Math.floor(i / 2400) % 4 === 3 ? 0.15 : 1);
      samples[at + i] = env * 0.4 * Math.sin(i * 0.09) * (0.6 + 0.4 * Math.sin(i * 0.0013));
    }
    at += n;
  }
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const text = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + samples.byteLength, true); text(8, 'WAVE'); text(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true); text(36, 'data'); v.setUint32(40, samples.byteLength, true);
  return new Blob([header, samples.buffer], { type: 'audio/wav' });
};

const LENGTHS = [3.05, 3.6, 2.9, 3.3];
const bankBlob = makeBank(LENGTHS);
const starts = LENGTHS.reduce<number[]>((acc, _, i) => [...acc, i === 0 ? 0 : acc[i - 1] + Math.round(LENGTHS[i - 1] * RATE)], []);
const take = (i: number, extra: Partial<SyncTake>): SyncTake => ({
  id: i === 0 ? 'sync' : `t${i}`,
  kind: i === 0 ? 'sync' : 'line',
  bankStart: starts[i],
  length: Math.round(LENGTHS[i] * RATE),
  lead: 0.05,
  speech: LENGTHS[i] - 0.1,
  gain: 1,
  hash: `h${i}`,
  cutOff: false,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  text: TEXT,
  ...extra,
} as SyncTake);

const unit = {
  index: 6,
  key: 'u6',
  cueIds: [7],
  speaker: 'Priya',
  text: TEXT,
  sourceText: 'This experience is beyond words',
  srcStart: 10,
  srcEnd: 13,
  placedStart: 10,
  placedEnd: 13,
  speech: 2.95,
} as unknown as SyncUnitReport;

const COLORS: Record<string, string> = { 'Speaker 1': '#4f9cf0', 'Speaker 2': '#e0679b', 'Speaker 3': '#e0a83a' };

const Bench = () => {
  const params = new URLSearchParams(location.search);
  // ?pick: who says the line, changed in the window; the dub has it as Speaker 2.
  const [said, setSaid] = useState('Speaker 2');
  const [voices, setVoices] = useState<Record<string, string>>({ 'Speaker 1': 'Aarav', 'Speaker 2': 'Meera' });
  const pickSpeakers = [...new Set(['Speaker 1', 'Speaker 2', said])].map((name) => ({ name, color: COLORS[name] ?? '#888', count: 0, seconds: 0 }));
  const [lineTakes, setLineTakes] = useState<LineTakes>({
    active: 'sync',
    takes: [
      take(0, {}),
      take(1, { direction: 'calmer', continuous: true, spoken: `[softly] ${TEXT}` }),
      take(2, { kind: 'phrase', phrase: 'शब्दों से परे' }),
      take(3, { text: 'यह अनुभव शब्दों के पार है' }),
    ],
  });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(true);
  const changed = params.has('vc');
  return (
    <div className="min-h-screen p-6 text-slate-200">
      <p className="text-sm text-slate-400">Retake bench · ?vc for the voice changer, ?lock, ?pending, ?reworded, ?pick, ?speaker=novoice, ?copy, ?notags</p>
      {!open && <button className="mt-3 px-3 py-1 rounded border border-slate-700" onClick={() => setOpen(true)}>Open</button>}
      {open && (
        <FloatingWindow title={
          <TakesTitle
            unit={unit}
            lineNumber={7}
            copy={params.has('copy')}
            locked={params.has('lock')}
            onPickVoice={() => setVoices((v) => ({ ...v, [said]: 'Kabir' }))}
            speakerPick={
              params.has('pick')
                ? {
                    value: said,
                    speakers: pickSpeakers as never,
                    newSpeaker: `Speaker ${pickSpeakers.length + 1}`,
                    onChange: setSaid,
                    voiceName: voices[said] ?? null,
                    canPickVoice: said !== 'Speaker 1' && said !== 'Speaker 2',
                  }
                : null
            }
          />
        } width={680} storageKey="bench.retakeWindow" resizable bare onClose={() => setOpen(false)}>
          <TakesPanel
            unit={unit}
            lineNumber={7}
            lineTakes={lineTakes}
            around={{ before: { number: 6, text: 'आवाज़ के बारे में' }, after: { number: 8, text: 'कैसे बनती है' } }}
            firstWord={10.05}
            nextStart={13.3}
            tolerance={0.3}
            bankBlob={bankBlob}
            sampleRate={RATE}
            float
            busy={busy}
            anyBusy={busy}
            pending={params.has('pending') || params.has('reworded')}
            // ?reworded: only the words changed since Sync, so the line is retaken in them.
            scriptText={params.has('reworded') ? 'यह जो गहरा अनुभव है, वह शब्दों से परे है' : null}
            // ?speaker: the line was given to Speaker 3 after the dub; ?speaker=novoice: Speaker 3 has no voice yet.
            newSpeaker={
              params.has('pick')
                ? said !== 'Speaker 2' ? { from: 'Speaker 2', to: said, voiceName: voices[said] ?? null } : null
                : params.has('speaker') ? { from: 'Speaker 2', to: 'Speaker 3', voiceName: params.get('speaker') === 'novoice' ? null : 'Kabir' } : null
            }
            onPickVoice={() => setVoices((v) => ({ ...v, [said]: 'Kabir' }))}
            onVoice={() => {
              setBusy(true);
              setTimeout(() => setBusy(false), 1200);
            }}
            onSuggestWording={async () => [{ text: 'यह अनुभव शब्दों से परे है', backTranslation: 'This experience is beyond words' } as never]}
            onUse={(id) => setLineTakes((t) => ({ ...t, active: id }))}
            onClearTakes={() => setLineTakes((t) => ({ ...t, takes: t.takes.filter((x) => x.id === 'sync' || x.id === t.active) }))}
            onListenInDub={() => {}}
            canPlaceLikeSync
            voiceTags={params.has('notags') ? { on: false, note: 'This voice is on Eleven v2, which reads no tags.' } : { on: true, note: '' }}
            language="hi"
            onAlignWords={async () => TEXT.split(' ').map((w, i) => ({ index: i, word: w, start: 0.1 + i * 0.32, end: 0.38 + i * 0.32 }) as never)}
            changedVoice={changed ? { voiceId: 'meera', name: 'Meera' } : null}
            dubVoiceName="Rachel"
            onChangeVoice={() => {}}
            onForgetChangedVoice={() => {}}
          />
        </FloatingWindow>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
