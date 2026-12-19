import React, { useEffect, useState } from 'react';
import { Highlighter, Rows3, WholeWord } from 'lucide-react';
import { autoLitWords, chunkGroups, type AutoWord, type CaptionChunk, type CaptionStyle, type CaptionWordLook } from '../services/captionStyle';
import { LookChoice } from './TextLookSections';
import { WORD_EFFECTS, type WordEffect } from '../services/motion/play';
import type { SaidWord } from '../services/videoEdit';
import { InspectorCard as Card, InspectorRange as Range, InspectorRow as Row, InspectorToggle as Toggle, Swatches } from './InspectorCard';
import { Select } from './Select';

/*
 * A caption's words, each a chip: click one to give only that word its own
 * colour, size and effect. Under it, the rule that lights words in every
 * caption by itself (the last word, the longest, numbers, or each as it is said).
 */

const WORD_COLOURS = ['#ffffff', '#fde047', '#f472b6', '#38bdf8', '#4ade80', '#fb923c'];
const LIGHT_COLOURS = ['#fbbf24', '#4ade80', '#38bdf8', '#f472b6', '#ffffff'];

type Which = AutoWord | 'karaoke';
const WHICH: { value: Which; label: string; description: string }[] = [
  { value: 'off', label: 'Off', description: 'No word is lit by itself' },
  { value: 'last', label: 'Last word', description: 'The last word of every caption' },
  { value: 'longest', label: 'Longest word', description: 'The longest word of every caption' },
  { value: 'numbers', label: 'Numbers', description: 'Every number: 5, 2024, 10%' },
  { value: 'karaoke', label: 'Karaoke', description: 'Each word as the dub says it' },
];

export const CaptionWordsCard: React.FC<{
  text: string;
  /** When each word is said, by index (may be shorter than the words). */
  times: SaidWord[];
  looks: Record<string, CaptionWordLook> | undefined;
  onLooks: (looks: Record<string, CaptionWordLook> | undefined) => void;
  style: CaptionStyle;
  onStyleChange: (style: CaptionStyle) => void;
  /** Karaoke needs the dub's word timing. */
  canSay: boolean;
  /** This caption's own Words at a time (absent: as for all), and setting it. */
  chunk?: CaptionChunk;
  onChunk?: (chunk: CaptionChunk | undefined) => void;
}> = ({ text, times, looks, onLooks, style, onStyleChange, canSay, chunk, onChunk }) => {
  const words = text.split(/\s+/).filter(Boolean);
  const [pickedWord, setPickedWord] = useState(-1);
  useEffect(() => setPickedWord(-1), [text]);
  const lit = autoLitWords(style.autoWord, words);
  const own = pickedWord >= 0 ? (looks?.[pickedWord] ?? {}) : {};
  const setOwn = (patch: Partial<CaptionWordLook>) => {
    const next: CaptionWordLook = { ...own, ...patch };
    if (!next.color) delete next.color;
    if (!next.scale || next.scale === 1) delete next.scale;
    if (!next.effect || next.effect === 'none') delete next.effect;
    const all = { ...(looks ?? {}) };
    if (Object.keys(next).length) all[pickedWord] = next;
    else delete all[pickedWord];
    onLooks(Object.keys(all).length ? all : undefined);
  };
  const which: Which = style.highlight ? 'karaoke' : style.autoWord;
  const ownCount = Object.keys(looks ?? {}).length;
  const [chunkScope, setChunkScope] = useState<'all' | 'this'>(chunk ? 'this' : 'all');
  useEffect(() => setChunkScope(chunk ? 'this' : 'all'), [text, chunk]);
  const chunkNow: CaptionChunk = chunkScope === 'this' ? (chunk ?? style.chunk ?? 'all') : (style.chunk ?? 'all');
  const setChunk = (v: CaptionChunk) => {
    if (chunkScope === 'this' && onChunk) onChunk(v);
    else {
      const next = { ...style, chunk: v === 'all' ? undefined : v };
      if (next.chunk === undefined) delete next.chunk;
      onStyleChange(next);
    }
  };
  const groups = chunkGroups(words, times, chunkNow);
  return (
    <>
      <Card
        icon={Rows3}
        title="Words at a time"
        value={chunkNow === 'all' ? 'Whole caption' : chunkNow === 'auto' ? `Auto · ${groups.length} pieces` : `${chunkNow} · ${groups.length} pieces`}
        foldable={false}
      >
        <LookChoice
          label="Show"
          value={chunkNow}
          options={[
            ['all', 'All', 'The whole caption at once'],
            [1, '1', 'One word at a time'],
            [2, '2', 'Two words at a time'],
            [3, '3', 'Three words at a time'],
            ['auto', 'Auto', 'A few words at a time, broken where the speech pauses or a phrase ends'],
          ]}
          onChange={setChunk}
        />
        {chunkNow !== 'all' && (
          <LookChoice
            label="Timing"
            value={style.chunkBy ?? 'speech'}
            options={[
              ['speech', 'As said', 'Each piece shows while its words are said'],
              ['even', 'Even', 'Each piece gets the same share of the caption'],
            ]}
            onChange={(by) => {
              const next = { ...style, chunkBy: by === 'even' ? ('even' as const) : undefined };
              if (!next.chunkBy) delete next.chunkBy;
              onStyleChange(next);
            }}
          />
        )}
        {onChunk && (
          <LookChoice
            label="Apply to"
            value={chunkScope}
            options={[
              ['all', 'All captions'],
              ['this', 'This caption'],
            ]}
            onChange={(v) => {
              setChunkScope(v);
              if (v === 'all' && chunk !== undefined) onChunk(undefined);
            }}
          />
        )}
        {chunkNow !== 'all' && groups.length > 1 && (
          <p className="ve-small text-[11px] text-slate-400 leading-snug break-words">
            {groups.map(([a, b]) => words.slice(a, b).join(' ')).join('  ·  ')}
          </p>
        )}
        <p className="ve-small text-[11px] text-slate-500 leading-snug">The words never change: only how many show at once. Each piece comes in with the caption's animation.</p>
      </Card>
      <Card icon={WholeWord} title="Words" value={pickedWord >= 0 ? `"${words[pickedWord]}" only` : ownCount ? `${ownCount} with their own look` : 'Click a word'} foldable={false}>
        <div className="flex flex-wrap gap-1.5">
          {words.map((word, n) => {
            const look = looks?.[n];
            return (
              <button
                key={n}
                type="button"
                aria-pressed={pickedWord === n}
                onClick={() => setPickedWord(pickedWord === n ? -1 : n)}
                title={`${times[n] ? `Said at ${times[n].start.toFixed(2)} s · ` : ''}${lit.has(n) ? 'lit by the rule below · ' : ''}click to give it its own look`}
                className={`h-7 px-2 rounded-md border text-[12px] flex items-center gap-1 cursor-default ${
                  pickedWord === n ? 'border-violet-400 bg-violet-500/20 text-white' : lit.has(n) ? 'border-amber-400/60 bg-amber-400/10 text-amber-100' : 'border-edge bg-[#16171b] text-slate-200 hover:border-slate-500'
                }`}
              >
                {look?.color && <span className="w-2 h-2 rounded-full" style={{ background: look.color }} />}
                <span style={look?.color ? { color: look.color } : undefined}>{word}</span>
                {look?.effect && <span className="text-[9.5px] text-violet-300">{WORD_EFFECTS.find((e) => e.id === look.effect)?.label}</span>}
              </button>
            );
          })}
        </div>
        {pickedWord >= 0 && pickedWord < words.length && (
          <div className="rounded-lg border border-edge bg-[#131418] p-2.5 flex flex-col gap-2.5">
            <Row label="Colour">
              <Swatches value={own.color ?? style.color} colors={WORD_COLOURS} onChange={(color) => setOwn({ color })} label={`Colour of "${words[pickedWord]}"`} />
            </Row>
            <Range label="Size" value={own.scale ?? 1} min={0.6} max={1.8} step={0.05} shown={`${(own.scale ?? 1).toFixed(2)}×`} onChange={(scale) => setOwn({ scale })} />
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-slate-400">Effect</span>
              <span role="group" aria-label="Effect" className="flex rounded-lg border border-[#2a2c32] bg-[#16171b] p-0.5 text-[11px]">
                {WORD_EFFECTS.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    aria-pressed={(own.effect ?? 'none') === e.id}
                    onClick={() => setOwn({ effect: e.id as WordEffect })}
                    className={`flex-1 px-2 py-1 rounded-md cursor-default ${(own.effect ?? 'none') === e.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    {e.label}
                  </button>
                ))}
              </span>
            </div>
            <div className="flex">
              <button
                type="button"
                disabled={!looks?.[pickedWord]}
                onClick={() => setOwn({ color: undefined, scale: 1, effect: 'none' })}
                className="h-7 px-2.5 rounded-lg border border-[#2a2c32] bg-[#16171b] text-[11.5px] text-slate-200 hover:border-slate-500 cursor-default disabled:opacity-40"
              >
                Like the rest
              </button>
            </div>
          </div>
        )}
      </Card>
      <Card icon={Highlighter} title="Highlight automatically" value={which === 'off' ? 'Off' : `${WHICH.find((w) => w.value === which)?.label} · every caption`} foldable={false}>
        <Row label="Which">
          <div className="w-[180px]">
            <Select
              value={which}
              onChange={(v) => onStyleChange({ ...style, highlight: v === 'karaoke', autoWord: v === 'karaoke' ? 'off' : (v as AutoWord) })}
              options={WHICH.map((w) => ({ ...w, disabled: w.value === 'karaoke' && !canSay }))}
              ariaLabel="Which words light up"
              size="sm"
            />
          </div>
        </Row>
        {which !== 'off' && (
          <>
            <Row label="Colour">
              <Swatches value={style.highlightColor} colors={LIGHT_COLOURS} onChange={(highlightColor) => onStyleChange({ ...style, highlightColor })} label="Highlight colour" />
            </Row>
            <Row label="A little bigger">
              <Toggle label="A little bigger" on={style.highlightPop} onChange={(highlightPop) => onStyleChange({ ...style, highlightPop })} />
            </Row>
          </>
        )}
        {/* Stacked: big words on their own line, the small words on theirs (works with lit words and with words given a size above). */}
        <Row label="Stack big words">
          <Toggle label="Stack big words" on={Boolean(style.stack)} onChange={(stack) => onStyleChange({ ...style, stack: stack || undefined })} />
        </Row>
        {style.stack && which !== 'off' && which !== 'karaoke' && (
          <Row label="Big words">
            <div className="w-[180px]">
              <Select
                value={String(style.stackScale ?? 1.8)}
                onChange={(v) => onStyleChange({ ...style, stackScale: Number(v) })}
                options={[1.4, 1.6, 1.8, 2.2, 2.6].map((n) => ({ value: String(n), label: `${n}× the size` }))}
                ariaLabel="How big the lit words are"
                size="sm"
              />
            </div>
          </Row>
        )}
      </Card>
    </>
  );
};
