import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { changeText } from '../services/agentText';
import { reportError } from '../services/errorPopup';
import type { BuildBy } from '../services/motion/build';
import { presetById } from '../services/motion/presets';
import {
  SayError,
  applySay,
  askSayIt,
  comesInSeconds,
  keepDraft,
  quickSay,
  sayBase,
  sayRowsChanged,
  withInBy,
  withInSeconds,
  type QuickSay,
  type SayRow,
} from '../services/sayIt';
import { TEXT_EFFECTS, TEXT_INS, TEXT_LOOPS, TEXT_OUTS, type TextItem } from '../services/textOverlay';
import { ColorPicker } from './ColorPicker';
import { Segmented } from './InspectorCard';
import { Select, type SelectOption } from './Select';

/*
 * AI tools › Say it (Mock A, 2026-12-24, docs/say-it-animation-mock.html): say
 * what a text should do, see it do that on the picture as a draft, change it
 * by saying more or by hand, then Keep it. Until Keep nothing is saved.
 */

interface Version {
  item: TextItem;
  /** What was said for it; '' for a button's change. */
  say: string;
  /** Shown over the rows: what was said, or the button pressed. */
  title: string;
  /** What the AI says it does. */
  note: string;
}

/** The other texts, nearest in time first: the new one must not lie over them. */
const near = (texts: TextItem[], id: string, at: number) => texts.filter((t) => t.id !== id && !t.comp && t.text.trim()).sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at));

export type SayIt = ReturnType<typeof useSayIt>;

export const useSayIt = ({
  texts,
  picked,
  playhead,
  length,
  aspect,
  onSeek,
  onTextsChange,
  onKept,
}: {
  texts: TextItem[];
  /** The text picked on the timeline or the picture. */
  picked: TextItem | null;
  playhead: number;
  length: number;
  aspect: () => number;
  onSeek: (t: number) => void;
  onTextsChange: (texts: TextItem[]) => void;
  /** After Keep: the text to pick. */
  onKept: (id: string) => void;
}) => {
  const [target, setTarget] = useState<'new' | 'picked'>('new');
  /** What is typed, kept while another page is open; the panel holds it, so a key pressed never draws the whole editor again. */
  const typed = useRef('');
  const [versions, setVersions] = useState<Version[]>([]);
  const [at, setAt] = useState(-1);
  /** The project's own text the draft changes; null for a new one. */
  const [base, setBase] = useState<TextItem | null>(null);
  const [busy, setBusy] = useState<'make' | 'another' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);

  const now = versions[at] ?? null;
  /** A comp or a Lottie carries its own movement: those are changed in Motion. */
  const pickable = picked && !picked.comp && !picked.lottie && !picked.icon ? picked : null;
  const canMake = Boolean(now) || target === 'new' || Boolean(pickable);

  const add = (version: Version) => {
    const next = [...versions.slice(0, at + 1), version];
    setVersions(next);
    setAt(next.length - 1);
    // The picture under it: the playhead goes to it when it is somewhere else.
    if (playhead < version.item.start || playhead >= version.item.end) onSeek(version.item.start);
  };

  /** True when a new version was made. */
  const ask = async (words: string, another = false): Promise<boolean> => {
    if (busy || !words.trim() || !canMake) return false;
    const own = now ? base : target === 'picked' ? pickable : null;
    const from = now?.item ?? own;
    const start = from ?? sayBase(playhead, length, texts);
    const ctrl = new AbortController();
    asking.current = ctrl;
    setBusy(another ? 'another' : 'make');
    setMessage(null);
    try {
      const before = versions.slice(0, at + 1).map((v) => v.say).filter(Boolean);
      const answer = await askSayIt({ say: words, now: from, others: near(texts, start.id, start.start), before: another ? before.slice(0, -1) : before, another, aspect: aspect(), playhead, length }, ctrl.signal);
      if (ctrl.signal.aborted) return false;
      const said = [...before, words].join('\n');
      const { item, warn } = applySay(start, answer, said, { length, aspect: aspect() });
      if (!now) setBase(own);
      add({ item, say: another ? '' : words.trim(), title: another ? 'Another way' : words.trim(), note: answer.note });
      if (warn) setMessage({ ok: false, text: warn });
      return true;
    } catch (err) {
      if (ctrl.signal.aborted) return false;
      if (err instanceof SayError) setMessage({ ok: false, text: err.message });
      else reportError(err, { title: 'The animation could not be made', safe: 'Nothing in the project was changed.' });
      return false;
    } finally {
      if (asking.current === ctrl) {
        asking.current = null;
        setBusy(null);
      }
    }
  };
  const stop = () => {
    asking.current?.abort();
    asking.current = null;
    setBusy(null);
  };
  /** A row set by hand: this version itself changes. */
  const change = (item: TextItem) => setVersions((was) => was.map((v, n) => (n === at ? { ...v, item } : v)));
  const quick = (what: QuickSay, title: string) => now && add({ item: quickSay(now.item, what, aspect()), say: '', title, note: '' });
  const clear = () => {
    stop();
    setVersions([]);
    setAt(-1);
    setBase(null);
  };
  const keep = () => {
    if (!now) return;
    onTextsChange(keepDraft(texts, now.item, base));
    onKept(now.item.id);
    clear();
    setTarget('picked');
    setMessage({ ok: true, text: 'On the timeline now. Ctrl + Z takes it back.' });
  };
  const discard = () => {
    clear();
    setMessage(null);
  };
  const lastSaid = [...versions.slice(0, at + 1)].reverse().find((v) => v.say)?.say ?? '';
  return {
    target,
    setTarget,
    typed,
    versions,
    at,
    go: setAt,
    now,
    /** The text drawn in place of the project's own (`hides`), until it is kept. */
    draft: now?.item ?? null,
    hides: now && base ? base.id : null,
    changed: sayRowsChanged(versions[at - 1]?.item ?? base, now?.item ?? versions[0]?.item ?? sayBase(0, 1, [])),
    pickable,
    /** Picked, but moved by layers of its own. */
    ownMotion: Boolean(picked) && !pickable,
    canMake,
    busy,
    message,
    make: (words: string) => ask(words),
    another: () => ask(lastSaid, true),
    canAnother: Boolean(lastSaid),
    stop,
    change,
    quick,
    keep,
    discard,
  };
};

const EXAMPLES = [
  '"আলো আসছে" লেখাটা উপর থেকে লাফিয়ে পড়ুক, তারপর নিয়নের মতো জ্বলুক',
  '"मौन की शक्ति" शब्द-शब्द करके धुंध से साफ़ हो',
  '"Begin again" types on in yellow, then flies up at the end',
];
const OWN = 'made-here';
const motionOptions = (list: { id: string; label: string; family: string }[], own: string | null): SelectOption[] => [
  ...(own ? [{ value: OWN, label: own, group: 'Now' }] : []),
  ...list.map((m) => ({ value: m.id, label: m.label, group: m.family })),
];
const BY: [BuildBy, string][] = [
  ['letters', 'Letters'],
  ['words', 'Words'],
  ['lines', 'Lines'],
  ['whole', 'All'],
];
const field = 'w-full rounded-md border border-[#2a2c31] bg-[#0b0c0e] px-2 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400';
const quietButton = 'h-7 px-2.5 rounded-md border border-[#2a2c31] text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-default';
const mainButton = 'h-7 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white disabled:opacity-40 disabled:hover:bg-indigo-500 cursor-default';

const Row: React.FC<{ label: string; lit: boolean; children: React.ReactNode }> = ({ label, lit, children }) => (
  <div className="grid grid-cols-[5.2rem_minmax(0,1fr)] items-center gap-2" data-changed={lit || undefined}>
    <span className={`text-right text-[11px] ${lit ? 'text-indigo-300' : 'text-slate-400'}`} title={lit ? 'Changed in this version' : undefined}>
      {label}
    </span>
    <div className="min-w-0">{children}</div>
  </div>
);

/** What was understood, each part to change by hand. */
const Understood: React.FC<{ item: TextItem; changed: Set<SayRow>; onChange: (item: TextItem) => void }> = ({ item, changed, onChange }) => {
  const set = (change: Record<string, unknown>) => onChange(changeText(item, change).item);
  const ready = item.preset ? (presetById(item.preset)?.name ?? 'Ready animation') : null;
  const inBuild = item.build?.in;
  const seconds = comesInSeconds(item);
  return (
    <div className="flex flex-col gap-1.5">
      <Row label="Words" lit={changed.has('words')}>
        <textarea
          value={item.text}
          rows={Math.min(3, item.text.split('\n').length)}
          aria-label="Words"
          onChange={(e) => onChange({ ...item, text: e.target.value })}
          className={`${field} block py-1 leading-5 resize-none`}
        />
      </Row>
      <Row label="Comes in" lit={changed.has('in')}>
        <Select
          size="sm"
          className="w-full"
          ariaLabel="How it comes in"
          value={inBuild || ready ? OWN : item.animIn}
          onChange={(v) => v !== OWN && set({ preset: '', animIn: v })}
          options={motionOptions(TEXT_INS, inBuild ? 'Made for this text' : ready)}
        />
      </Row>
      {inBuild && (
        <Row label="By" lit={changed.has('by')}>
          <Segmented<BuildBy> value={inBuild.by} options={BY} onChange={(by) => onChange(withInBy(item, by))} label="What moves in turn" />
        </Row>
      )}
      {(inBuild || (!ready && item.animIn !== 'none')) && (
        <Row label="Takes" lit={changed.has('takes')}>
          <Seconds value={seconds} max={inBuild ? 10 : 1.5} onChange={(s) => onChange(withInSeconds(item, s))} />
        </Row>
      )}
      <Row label="While there" lit={changed.has('loop')}>
        <Select
          size="sm"
          className="w-full"
          ariaLabel="What it does while it shows"
          value={item.build?.loop ? OWN : item.loop}
          onChange={(v) => v !== OWN && set({ loop: v })}
          options={motionOptions(TEXT_LOOPS, item.build?.loop ? 'Made for this text' : null)}
        />
      </Row>
      <Row label="Goes" lit={changed.has('out')}>
        <Select
          size="sm"
          className="w-full"
          ariaLabel="How it goes"
          value={item.build?.out || ready ? OWN : item.animOut}
          onChange={(v) => v !== OWN && set({ preset: '', animOut: v })}
          options={motionOptions(TEXT_OUTS, item.build?.out ? 'Made for this text' : ready)}
        />
      </Row>
      <Row label="Look" lit={changed.has('look')}>
        <Select size="sm" className="w-full" ariaLabel="Its look" value={item.effect} onChange={(effect) => set({ effect })} options={TEXT_EFFECTS.map((e) => ({ value: e.id, label: e.label }))} searchable={false} />
      </Row>
      <Row label="Colour" lit={changed.has('color') || changed.has('look')}>
        <span className="flex items-center gap-2">
          <ColorPicker value={item.color} onChange={(color) => onChange({ ...item, color })} label="Colour" />
          {item.effect !== 'plain' && <ColorPicker value={item.accent} onChange={(accent) => onChange({ ...item, accent })} label="The look’s second colour" />}
        </span>
      </Row>
    </div>
  );
};

/** Seconds typed, taken when the field is left or on Enter, so "1." is not read as 1 halfway. */
const Seconds: React.FC<{ value: number; max: number; onChange: (s: number) => void }> = ({ value, max, onChange }) => {
  const shown = String(Math.round(value * 100) / 100);
  const [typed, setTyped] = useState<string | null>(null);
  const take = () => {
    const n = Number(typed);
    if (typed !== null && typed.trim() && Number.isFinite(n) && typed !== shown) onChange(Math.min(max, Math.max(0.1, n)));
    setTyped(null);
  };
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
      <input
        type="number"
        min={0.1}
        max={max}
        step={0.1}
        value={typed ?? shown}
        aria-label="Seconds coming in takes"
        onChange={(e) => setTyped(e.target.value)}
        onBlur={take}
        onKeyDown={(e) => e.key === 'Enter' && take()}
        className={`${field} h-7 !w-20 tabular-nums`}
      />
      s
    </span>
  );
};

export const SayItPanel: React.FC<{ sayIt: SayIt }> = ({ sayIt: s }) => {
  const box = useRef<HTMLTextAreaElement>(null);
  const [say, setSayNow] = useState(s.typed.current);
  const setSay = (words: string) => {
    s.typed.current = words;
    setSayNow(words);
  };
  // Emptied once a version is made of it, ready for what to change; kept when it was not.
  const make = async () => {
    if (await s.make(say)) setSay('');
  };
  const made = s.now;
  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-2.5 p-2.5 [&>*]:shrink-0">
        {!made && (
          <Segmented<'new' | 'picked'>
            value={s.target}
            options={[
              ['new', 'New text'],
              ['picked', 'The picked text'],
            ]}
            onChange={s.setTarget}
            label="A new text, or the picked one"
          />
        )}
        {!made && s.target === 'picked' && (
          <p className={`text-[11px] truncate ${s.pickable ? 'text-slate-400' : 'text-amber-300'}`} title={s.pickable?.text}>
            {s.pickable ? `Changes “${s.pickable.text.replace(/\n/g, ' ') || 'Empty'}”` : s.ownMotion ? 'This one moves by its own layers: change it in Motion' : 'Click a text on the picture or the timeline'}
          </p>
        )}
        <textarea
          ref={box}
          value={say}
          rows={made ? 2 : 4}
          onChange={(e) => setSay(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            e.stopPropagation();
            void make();
          }}
          aria-label={made ? 'Say what to change' : 'Say what should happen'}
          placeholder={made ? 'Say what to change: slower, red, bigger…' : s.target === 'picked' ? 'Say what it should do, in any language' : 'Say what should happen, in any language. Put the words to show in quotes'}
          className={`${field} py-1.5 leading-relaxed resize-none`}
        />
        <div className="flex items-center gap-2 min-w-0">
          {s.busy === 'make' ? (
            <button type="button" onClick={s.stop} title="Stop making it" className={quietButton}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Making… Stop
            </button>
          ) : (
            <button type="button" onClick={() => void make()} disabled={!say.trim() || s.busy !== null || !s.canMake} title={`${made ? 'Change the draft' : 'Make a draft'} (Ctrl + Enter)`} className={mainButton}>
              {made ? 'Change it' : 'Make it'}
            </button>
          )}
          {/* What came of it, in the hint's own place */}
          {s.message ? (
            <span role="status" title={s.message.text} className={`flex-1 min-w-0 line-clamp-2 text-[11px] leading-[14px] ${s.message.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
              {s.message.text}
            </span>
          ) : (
            <span className="text-[11px] text-slate-500 truncate">Ctrl Enter · uses your AI key</span>
          )}
        </div>
        {!made && s.target === 'new' && (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">For example</span>
            {EXAMPLES.map((x) => (
              <button
                key={x}
                type="button"
                title="Put this in the box"
                onClick={() => {
                  setSay(x);
                  box.current?.focus();
                }}
                className="border-l-2 border-slate-700 hover:border-indigo-400 pl-2 py-0.5 text-left text-[11.5px] leading-relaxed !whitespace-normal text-slate-300 hover:text-white cursor-default"
              >
                {x}
              </button>
            ))}
          </div>
        )}
        {made && (
          <div className="flex flex-col gap-2 border-t border-[#2a2c31] pt-2.5">
            <div className="flex items-center gap-0.5">
              <span className="flex-1 text-[12px] font-semibold text-slate-100 tabular-nums">
                Version {s.at + 1} of {s.versions.length}
              </span>
              <button type="button" disabled={s.at === 0} onClick={() => s.go(s.at - 1)} title="The version before" aria-label="The version before" className="w-6 h-6 rounded grid place-items-center text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-default">
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={s.at >= s.versions.length - 1}
                onClick={() => s.go(s.at + 1)}
                title="The version after"
                aria-label="The version after"
                className="w-6 h-6 rounded grid place-items-center text-slate-300 hover:bg-slate-800 disabled:opacity-30 cursor-default"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400" title={made.title}>
              {made.note || made.title}
            </p>
            <Understood item={made.item} changed={s.changed} onChange={s.change} />
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['slower', 'Slower'],
                  ['faster', 'Faster'],
                  ['bigger', 'Bigger'],
                  ['smaller', 'Smaller'],
                ] as const
              ).map(([what, label]) => (
                <button key={what} type="button" disabled={s.busy !== null} onClick={() => s.quick(what, label)} title={`${label}: at once, without the AI`} className={quietButton}>
                  {label}
                </button>
              ))}
              {s.canAnother && (
                <button type="button" onClick={() => (s.busy === 'another' ? s.stop() : void s.another())} disabled={s.busy === 'make'} title={s.busy === 'another' ? 'Stop' : 'The same words, moving another way (uses your AI key)'} className={quietButton}>
                  {s.busy === 'another' && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  {s.busy === 'another' ? 'Making… Stop' : 'Another way'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {made && (
        <div className="shrink-0 flex items-center gap-2 border-t border-black bg-slate-900/60 p-2.5">
          <button type="button" onClick={s.keep} disabled={s.busy !== null || !made.item.text.trim()} title="Put it in the project" className={mainButton}>
            Keep
          </button>
          <button type="button" onClick={s.discard} title="Throw the draft away; the project stays as it was" className={quietButton}>
            Discard
          </button>
          <span className="text-[11px] text-slate-500 truncate">A draft until you keep it</span>
        </div>
      )}
    </>
  );
};
