// Auto-fix bench: the real Auto-fix card and window (AutoDirectorPanel) and
// its setting (AutoFixToggle), on a made-up dub of eight lines run through the
// real autoDirect, to look at them without a synced project. Open
// bench/auto-fix.html on the "bench" server. Nothing voices and nothing here
// reaches the app's build.
import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { AutoDirectorPanel, AutoFixButton } from '../components/AutoDirectorPanel';
import { AutoFixToggle } from '../components/SyncJoinSettings';
import { autoDirect, autoFixLimitsOf, lineBadness, type AutoFixOutcome, type AutoFixResult } from '../services/autoDirector';
import { autoRetakeLimitsOf, planRetakes, retakeEstimate, withInnerPauses } from '../services/autoRetake';
import { measureEdits, partsOf, type SyncBank, type SyncBankLine } from '../services/syncEditModel';
import type { SyncOptions, SyncReport, SyncUnitReport } from '../services/syncService';
import type { SyncTake, SyncTakes } from '../services/syncTakes';

const RATE = 1000;

const SCRIPT: [string, number, number, number, number][] = [
  // text, source start, source end, where the dub's first word is, seconds of dub speech
  ['सूरज ढलने से पहले हमें निकलना होगा।', 0.4, 2.6, 0.4, 2.1],
  ['क्या तुम नक्शा लाए हो?', 3.0, 4.4, 3.0, 1.85],
  ['मैंने तुमसे कहा था, रात में यह रास्ता सुरक्षित नहीं है।', 4.9, 8.0, 4.9, 4.3],
  ['ठीक है। लेकिन हम नदी पर रुकेंगे।', 8.9, 10.6, 9.2, 1.7],
  ['नदी पर क्यों?', 11.3, 12.0, 11.52, 0.9],
  ['क्योंकि वहीं मेरा भाई हमारा इंतज़ार कर रहा है, और वह हमेशा इंतज़ार नहीं करेगा।', 12.5, 18.1, 12.5, 7.4],
  ['तो चलो।', 19.6, 20.3, 20.1, 0.7],
  ['रुको — क्या तुम्हें वह सुनाई दे रहा है?', 21.0, 24.2, 21.0, 1.8],
];

const line = (key: string, first: number, speech: number): SyncBankLine => ({
  key,
  speaker: 'A',
  bankStart: 0,
  length: Math.round((speech + 0.2) * RATE),
  startSample: Math.round((first - 0.1) * RATE),
  lead: 0.1,
  speech,
  gain: 1,
  hash: `h${key}`,
  cuts: [],
  crossfade: 0,
  dropped: 0,
  locked: false,
});

/** Line 6 as Chunk sync placed it: two chunks, split at the comma, with 0.3 s more silence between them than the voice left. */
const LINE6_TOKENS = SCRIPT[5][0].split(/\s+/);
const LINE6_WORDS: [string, number, number][] = LINE6_TOKENS.map((token, i) => {
  const before = i < 9;
  const n = before ? i : i - 9;
  const [from, each] = before ? [0.1, 2.85 / 9] : [3.6, 3.9 / 6];
  return [token.replace(/[,।]/g, ''), Math.round((from + n * each) * 1000) / 1000, Math.round((from + (n + 0.85) * each) * 1000) / 1000];
});

const project = () => {
  const lines = SCRIPT.map(([, , , first, speech], i) =>
    i === 5
      ? {
          ...line('6', first, 7.4),
          length: 7700,
          chunks: [
            { from: 0, to: 3000, startSample: 12_400 },
            { from: 3500, to: 7700, startSample: 12_400 + 3000 + 800 },
          ],
        }
      : line(String(i + 1), first, speech)
  );
  const units = SCRIPT.map(
    ([text, srcStart, srcEnd, , speech], i) =>
      ({
        index: i,
        key: String(i + 1),
        cueIds: [String(i + 1)],
        speaker: null,
        text,
        sourceText: '',
        srcStart,
        srcEnd,
        placedStart: null,
        placedEnd: null,
        offset: null,
        overrun: null,
        inSync: false,
        silent: false,
        exceeded: false,
        exceededBy: 0,
        short: i === 7,
        shortBy: i === 7 ? srcEnd - srcStart - speech : 0,
        speech,
        targetChars: null,
        ...(i === 5 && { readWords: LINE6_WORDS }),
        suggestion: i === 5 ? 'क्योंकि वहीं मेरा भाई हमारा इंतज़ार कर रहा है, और वह हमेशा नहीं रुकेगा।' : null,
        pauseTrimmed: 0,
        joinAfter: -999,
        tightJoin: false,
      }) as SyncUnitReport
  );
  const bank: SyncBank = { bankId: 'bench', sampleRate: RATE, float: false, lines, speakerGains: {} };
  const raw = {
    precision: 'phrase',
    join: { flagJoin: 0.15, maxLateStart: 0.25 },
    tolerance: 0.15,
    duration: 25,
    summary: { lines: units.length, inSync: 0, overlaps: 0, exceeded: 0, short: 1, late: 0, silent: 0, tightJoins: 0, medianError: 0, p90Error: 0, maxError: 0 },
    units,
  } as unknown as SyncReport;
  const report = measureEdits(raw, bank, null, units.map((u) => u.key));
  // Line 3 has a faster take already (same words), and one in other words that must never be used.
  const take = (id: string, speech: number, text: string, extra: Partial<SyncTake> = {}): SyncTake => ({
    id,
    kind: 'line',
    bankStart: 90_000,
    length: Math.round((speech + 0.2) * RATE),
    lead: 0.1,
    speech,
    gain: 1,
    hash: `t${id}`,
    cutOff: false,
    cuts: [],
    crossfade: 0,
    dropped: 0,
    text,
    ...extra,
  });
  const takes: SyncTakes = {
    '3': {
      takes: [{ ...take('sync', 4.3, SCRIPT[2][0]), kind: 'sync', bankStart: 0 }, take('t2', 3.0, 'रात में यह रास्ता ठीक नहीं।'), take('t3', 3.7, SCRIPT[2][0], { direction: 'faster' })],
      active: 'sync',
    },
  };
  return { syncBank: bank, syncBaseReport: report, syncEdits: null, syncTakes: takes };
};

type Retake = { state: 'running' | 'done' | 'stopped'; done: number; of: number; credits: number; current?: string; held?: number; rejected?: number };

const Bench: React.FC = () => {
  const start = useMemo(project, []);
  const [options, setOptions] = useState<Pick<SyncOptions, 'autoFix' | 'autoFixMove' | 'autoFixStretch' | 'autoFixRetakes' | 'autoFixCredits'>>({ autoFix: true });
  const [first, setFirst] = useState<AutoFixResult | null>(null);
  const [outcome, setOutcome] = useState<AutoFixOutcome | null>(null);
  const [retake, setRetake] = useState<Retake | null>(null);
  const [undone, setUndone] = useState(false);
  const [putBack, setPutBack] = useState<string[]>([]);
  const problems = start.syncBaseReport.units.filter((u) => lineBadness(u, start.syncBaseReport) > 0.005).length;
  const limits = autoRetakeLimitsOf(options);
  const plans = outcome && !retake ? planRetakes(outcome.left, start.syncBaseReport, limits, 1) : [];
  const offer = plans.length ? { ...retakeEstimate(plans, limits.ceiling), ceiling: limits.ceiling } : null;

  /** Retakes as the app makes them, without voicing: line 8 gets a slower take that sounds like it, and one too loud to use. */
  const fakeRetakes = () => {
    if (!first?.updates || !outcome) return;
    const after = first.updates;
    setRetake({ state: 'running', done: 0, of: plans.length, credits: 0, current: plans[0]?.key });
    window.setTimeout(() => {
      const line8 = after.syncBank.lines.find((l) => l.key === '8')!;
      const unit8 = after.syncBaseReport.units.find((u) => u.key === '8')!;
      const sync = { id: 'sync', kind: 'sync' as const, bankStart: line8.bankStart, length: line8.length, lead: line8.lead, speech: line8.speech, gain: 1, hash: line8.hash, cutOff: false, cuts: [], crossfade: 0, dropped: 0, text: unit8.text };
      const slower = { ...sync, id: 'r1', kind: 'line' as const, bankStart: 120_000, length: 3000, speech: 2.8, hash: 'r1', direction: 'slower' as const };
      const loud = { ...slower, id: 'r2', bankStart: 130_000, speech: 2.9, hash: 'r2', spoken: withInnerPauses(unit8.text) ?? undefined };
      const takes: SyncTakes = { ...(after.syncTakes ?? {}), '8': { takes: [sync, loud, slower], active: 'sync' } };
      const second = autoDirect(
        {
          ...after,
          syncTakes: takes,
          ownEdits: outcome.changes.map((c) => c.key),
          // Where each line was before the first run moved it, as the app passes it: the limits count from there.
          origin: Object.fromEntries(start.syncBank.lines.map((l) => [l.key, partsOf(null, l, RATE)])),
          rejectedTakes: ['r2'],
          retaken: { '8': 2 },
        },
        autoFixLimitsOf(options)
      );
      const credits = plans.reduce((sum, p) => sum + p.creditsEach * Math.min(2, p.asks.length), 0);
      const changes = new Map(outcome.changes.map((c) => [c.key, c]));
      for (const c of second.outcome.changes) changes.set(c.key, { ...c, before: changes.get(c.key)?.before ?? c.before });
      setOutcome({
        ...second.outcome,
        strip: outcome.strip?.map((line) => ({ ...line, after: second.outcome.strip?.find((l) => l.key === line.key)?.after ?? line.after })),
        inSyncBefore: outcome.inSyncBefore,
        inSyncAfter: second.updates?.syncReport.summary.inSync ?? outcome.inSyncAfter,
        changes: [...changes.values()],
        log: [...outcome.log, { key: '8', text: 'Take 2 (read slower, with a pause after each comma and sentence end) is not used: It came out 3.1 dB louder than the take it would replace.', result: 'undone' }, { key: '8', text: 'Take 3 (read slower): 2.8 s, sounds like the line.', result: 'tried' }, ...second.outcome.log],
      });
      setRetake({ state: 'done', done: plans.length, of: plans.length, credits, held: 0, rejected: 1 });
    }, 1500);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 flex flex-col gap-6 max-w-[64rem] mx-auto">
      <h1 className="text-lg font-semibold">Auto-fix bench</h1>
      <div className="max-w-[40rem]">
        <AutoFixToggle options={options} onChange={(patch) => setOptions((o) => ({ ...o, ...patch }))} />
      </div>
      {/* Edit timing's Edit group, with Auto-fix as its button (Mock A). */}
      <div className="flex items-center gap-px w-fit rounded-[9px] border border-edge bg-slate-950 p-[2px] text-xs text-slate-300">
        <span className="h-8 px-2 flex items-center">Snap</span>
        <span className="h-8 px-2 flex items-center">Ripple</span>
        <span aria-hidden="true" className="w-px h-4 bg-slate-700/80 mx-0.5" />
        <AutoFixButton
          outcome={outcome}
          undone={undone}
          problems={problems}
          canUndo={Boolean(outcome) && !undone && putBack.length === 0}
          canPutBack={(key) => !putBack.includes(key)}
          lineNumbers={(cueIds) => cueIds.map(Number)}
          onRun={() => {
            const result = autoDirect(start, autoFixLimitsOf(options));
            setFirst(result);
            setOutcome(result.outcome);
          }}
          onUndo={() => setUndone(true)}
          onPutBack={(key) => setPutBack((keys) => [...keys, key])}
          onGoTo={(cueIds) => console.log('go to', cueIds)}
          retakeOffer={offer}
          retake={retake}
          retakeLine={retake?.state === 'running' ? retake.current : undefined}
          onRetake={fakeRetakes}
          onStopRetake={() => setRetake((r) => (r ? { ...r, state: 'stopped' } : r))}
        />
      </div>
      <AutoDirectorPanel
        outcome={outcome}
        undone={undone}
        problems={problems}
        canUndo={Boolean(outcome) && !undone && putBack.length === 0}
        canPutBack={(key) => !putBack.includes(key)}
        lineNumbers={(cueIds) => cueIds.map(Number)}
        onRun={() => {
          const result = autoDirect(start, autoFixLimitsOf(options));
          setFirst(result);
          setOutcome(result.outcome);
        }}
        onUndo={() => setUndone(true)}
        onPutBack={(key) => setPutBack((keys) => [...keys, key])}
        onGoTo={(cueIds) => console.log('go to', cueIds)}
        onDismiss={() => {
          setOutcome(null);
          setFirst(null);
          setRetake(null);
          setUndone(false);
          setPutBack([]);
        }}
        retakeOffer={offer}
        retake={retake}
        retakeLine={retake?.state === 'running' ? retake.current : undefined}
        onRetake={fakeRetakes}
        onStopRetake={() => setRetake((r) => (r ? { ...r, state: 'stopped' } : r))}
      />
      {outcome && (
        <pre className="text-[11px] text-slate-500 whitespace-pre-wrap">{outcome.log.map((l) => `Line ${l.key}: ${l.text} [${l.result}]`).join('\n')}</pre>
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
