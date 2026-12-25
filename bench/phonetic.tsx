// Phonetic typing bench: the real boxes, typed into at a set speed, to see which
// spelling each word ends up with. Open bench/phonetic.html on the "ui-live"
// server (the spellings come through the app's backend). In the console:
//   await typeInto('line', 'njan innale avide poyi ', 70)
// types with 70 ms between keys and gives the box's text. '\n' is Enter, '\x1b' Esc.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { PhoneticSmartTextarea } from '../components/PhoneticSmartTextarea';
import { PhoneticTextarea } from '../components/review/PhoneticTextarea';
import { SubtitleEditor } from '../components/SubtitleEditor';
import { ScriptTableView } from '../components/review/ScriptTableView';
import { lineText, scriptLines, writeSelection } from '../components/review/scriptDoc';
import type { EditedSubtitle } from '../services/subtitleEdits';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const language = new URLSearchParams(location.search).get('lang') || 'Malayalam';

async function typeInto(id: string, text: string, gap = 70) {
  const el = document.querySelector<HTMLTextAreaElement>(`[data-box="${id}"] textarea`)!;
  await typeLetters(el, text, gap);
  return el.value;
}
/** The Script view's dub column, with the caret at the end of its first line. */
const openScript = () => {
  const host = document.querySelector<HTMLElement>('[data-dub-script]')!;
  const end = { line: 0, at: lineText(scriptLines(host)[0]).length };
  writeSelection(host, { from: end, to: end });
  return host;
};
async function typeLetters(el: HTMLElement, text: string, gap: number, hold = Math.min(gap * 0.7, 60)) {
  if (document.activeElement !== el) el.focus();
  for (const ch of text) {
    const key = ch === '\n' ? 'Enter' : ch === '\x1b' ? 'Escape' : ch;
    const at = document.activeElement as HTMLElement;
    const went = at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    if (went && key.length === 1) document.execCommand('insertText', false, ch);
    if (went && key === 'Enter') document.execCommand('insertText', false, '\n');
    await wait(hold);
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    await wait(gap - hold);
  }
}
const settled = async (id: string, ms = 700) => {
  await wait(ms);
  return Array.from(document.querySelectorAll<HTMLTextAreaElement>(`[data-box="${id}"] textarea`)).map((t) => t.value);
};
Object.assign(window, { typeInto, settled });

function Script() {
  const [segments, setSegments] = useState<any[]>(() =>
    [0, 1].map((i) => ({ id: `s${i}`, startTime: i * 4, endTime: i * 4 + 4, duration: 4, speaker: 'A', textSource: 'One line.', textTarget: '' }))
  );
  const noop = () => {};
  const props: any = {
    segments,
    visibleIds: new Set(segments.map((s) => s.id)),
    sourceLanguage: 'English',
    targetLanguage: language,
    getSourceText: (s: any) => s.textSource,
    getTargetText: (s: any) => s.textTarget,
    onUpdateLines: (lines: any[]) => setSegments((all) => all.map((s) => ({ ...s, textTarget: lines.find((l) => l.id === s.id)?.text ?? s.textTarget }))),
    getPacing: () => ({ status: 'ok', ratio: 1 }),
    activeSegmentId: null,
    isPlaying: false,
    onSeek: noop,
    onTogglePlay: noop,
    onPlayPassage: noop,
  };
  return (
    <div data-box="table">
      <ScriptTableView {...props} />
      <ol data-saved>{segments.map((s) => <li key={s.id}>{s.textTarget}</li>)}</ol>
    </div>
  );
}

function Bench() {
  const [line, setLine] = useState('');
  const [split, setSplit] = useState<string[]>([]);
  const [area, setArea] = useState('');
  const [cues, setCues] = useState<EditedSubtitle[]>([
    { start: 0, end: 4, text: '' },
    { start: 4, end: 8, text: 'രണ്ട്' },
  ] as EditedSubtitle[]);
  return (
    <div className="p-6 flex flex-col gap-6 text-slate-200 text-sm max-w-3xl">
      <div data-box="line">
        Review line (Enter splits)
        <PhoneticSmartTextarea bare quiet="line" autoGrow rows={1} fontSize={16} showQuickSymbols={false} value={line} language={language} onChange={setLine} onEnter={(v, c) => { setSplit((s) => [...s, v.slice(0, c)]); setLine(v.slice(c)); }} />
        <ol data-split>{split.map((s, i) => <li key={i}>{s}</li>)}</ol>
      </div>
      <div data-box="area">
        Plain box
        <PhoneticTextarea value={area} onChange={setArea} language={language} rows={3} className="w-full bg-slate-900 p-2 text-base" />
      </div>
      <Script />
      <div data-box="subs" className="h-72 flex flex-col">
        <SubtitleEditor cues={cues} maxChars={42} maxLines={2} maxCps={17} language={language} words={[]} activeRow={-1} onPick={() => {}} onChange={setCues} onUndo={() => {}} onRedo={() => {}} listRef={null} />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Bench />);

/** The whole check: whole lines ended by Enter, typing in the middle of a line, Esc, Backspace, and a subtitle split. */
async function check(gap = 70) {
  const q = (id: string) => document.querySelector<HTMLTextAreaElement>(`[data-box="${id}"] textarea`)!;
  const out: Record<string, unknown> = {};
  await typeInto('line', 'njan innale santhosham\navar vellam kudikkanam\nsadhguru paranju ellam\nningal evide yoga\n', gap);
  await wait(800);
  out.lines = Array.from(document.querySelectorAll('[data-split] li')).map((l) => l.textContent);
  await typeInto('area', 'njan ellam ', gap);
  await wait(800);
  q('area').setSelectionRange(5, 5);
  await typeInto('area', 'vellam kudikkanam pakshe ', gap);
  await wait(800);
  out.middle = q('area').value;
  q('area').setSelectionRange(q('area').value.length, q('area').value.length);
  await typeInto('area', 'Isha', gap);
  await wait(400);
  await typeInto('area', '\x1b yoga ', gap);
  await wait(800);
  out.esc = q('area').value;
  await typeInto('subs', 'dhyanam cheyyuka manushyan', gap);
  await typeInto('subs', '\n', gap);
  out.subsEnd = await settled('subs');
  const first = q('subs');
  first.focus();
  const cut = first.value.indexOf(' ') + 1;
  first.setSelectionRange(cut, cut);
  await typeInto('subs', 'nalla ellam\n', gap);
  out.subsSplit = await settled('subs');
  // A network slower than the typist: the box is left before the last spelling lands.
  const real = window.fetch;
  window.fetch = (async (...a: Parameters<typeof fetch>) => (await wait(1200), real(...a))) as typeof fetch;
  const table = openScript();
  {
    await typeLetters(table, 'kuttikal bhakshanam kazhikkunnu ', gap);
    table.blur();
  }
  await typeInto('area', 'jeevithathil ', gap);
  q('area').blur();
  await wait(2500);
  window.fetch = real;
  out.slow = q('area').value;
  out.table = Array.from(document.querySelectorAll('[data-saved] li')).map((l) => l.textContent);
  return out;
}
Object.assign(window, { check });

/** Leaving a box with no Space after the last word, and typing with no internet. Click into the page first. */
async function checkLeaving(gap = 60) {
  const q = (id: string) => document.querySelector<HTMLTextAreaElement>(`[data-box="${id}"] textarea`)!;
  const table = document.querySelector<HTMLElement>('[data-dub-script]')!;
  const saved = () => document.querySelector('[data-saved] li')!.textContent;
  const out: Record<string, unknown> = {};
  await typeInto('area', 'njan vellam', gap);
  q('area').blur();
  out.plainAtOnce = q('area').value;
  out.plain = (await settled('area'))[0];
  await typeInto('line', 'avar santhosham', gap);
  q('line').blur();
  out.line = (await settled('line'))[0];
  await typeInto('subs', 'nalla dhyanam', gap);
  q('subs').blur();
  out.subs = (await settled('subs'))[0];
  openScript();
  await typeLetters(table, 'enikku yoga', gap);
  table.blur();
  await wait(700);
  out.table = saved();
  // A click elsewhere in the same box, by the caret and a click event.
  q('area').focus();
  q('area').setSelectionRange(q('area').value.length, q('area').value.length);
  await typeInto('area', ' ellam', gap);
  q('area').setSelectionRange(2, 2);
  q('area').dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await wait(500);
  out.sameBox = [q('area').value, q('area').selectionStart];
  // Left English: Esc, a word only clicked into, an expression tag.
  await typeInto('line', ' Isha\x1b', gap);
  q('line').blur();
  out.escKept = (await settled('line'))[0];
  q('line').focus();
  await wait(100);
  q('line').blur();
  out.onlyVisited = (await settled('line'))[0];
  await typeInto('line', ' [calm', gap);
  q('line').blur();
  out.tag = (await settled('line'))[0];
  // The network is slower than the leaving, then gone.
  const real = window.fetch;
  window.fetch = (async (...a: Parameters<typeof fetch>) => (await wait(1000), real(...a))) as typeof fetch;
  q('area').focus();
  q('area').setSelectionRange(q('area').value.length, q('area').value.length);
  await typeInto('area', ' kuttikal', gap);
  q('area').blur();
  openScript();
  await typeLetters(table, ' bhakshanam', gap);
  table.blur();
  await wait(2000);
  out.slow = [q('area').value, saved()];
  window.fetch = (async () => { throw new TypeError('offline'); }) as typeof fetch;
  await typeInto('area', ' lokathinte sheelangal vellam cheyyunnathu ', gap);
  out.offline = (await settled('area'))[0];
  window.fetch = real;
  return out;
}
Object.assign(window, { checkLeaving });
