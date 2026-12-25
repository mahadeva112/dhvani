import React, { useState } from 'react';
import { Type } from 'lucide-react';
import { heldAt, keyLookOf, keySpan, lettersAcross, placeName, placeOf, putAt, withKey, type KeyLook, type Place } from '../services/myStyle';
import { setPartKey, superText } from '../services/story';
import { SUPER_LOOKS, type SuperLookId } from '../services/superLooks';
import { measureText } from '../services/storyApi';
import { TEXT_INS, type TextItem } from '../services/textOverlay';
import { InspectorCard, InspectorRange, InspectorRow, Segmented, Swatches } from './InspectorCard';
import { Select } from './Select';
import type { StoryDesk, StoryTool } from './StoryPanel';

/*
 * The Inspector's first card on a text of the open Story: the few things a
 * super text is made of, on all of the film's texts at once or on this one.
 * The rest of the Inspector is under it, as on any text.
 */

const COLOURS = ['#ffffff', '#ffd24a', '#ff8a4c', '#7fd4ff'];
const ROWS: Place['v'][] = ['top', 'middle', 'bottom'];
const COLUMNS: Place['h'][] = ['left', 'center', 'right'];

export const SuperTextCard: React.FC<{ item: TextItem; story: StoryTool; desk: StoryDesk; texts: TextItem[]; onChange: (texts: TextItem[]) => void }> = ({ item, story, desk, texts, onChange }) => {
  const [scope, setScope] = useState<'all' | 'this'>('all');
  const part = story.parts.find((p) => p.part.text === item.id)?.part;
  if (!part) return null;
  const { aspect } = story;
  const measure = (t: TextItem) => measureText(t, aspect);
  const keys = new Map(story.parts.flatMap((p) => (p.part.text ? [[p.part.text, p.part.key ?? ''] as const] : [])));
  const mine = (t: TextItem) => keys.has(t.id) && (scope === 'all' || t.id === item.id);
  /** `place`: what becomes of the texts the app has placed: a change of their size or lines has it look again, a place picked by hand is the user's. */
  const change = (fn: (t: TextItem, key: string) => TextItem, place: 'again' | 'sized' | 'hand' = 'again') => {
    const next = texts.map((t) => (mine(t) ? fn(t, keys.get(t.id)!) : t));
    onChange(next);
    if (place === 'hand') return;
    const again = next.filter((t, i) => t !== texts[i] && story.isAuto(texts[i]) && (t.x !== texts[i].x || t.y !== texts[i].y || t.size !== texts[i].size || t.text !== texts[i].text || t.font !== texts[i].font)).map((t) => t.id);
    if (again.length) story.autoPlace(again, place === 'sized');
  };
  /** Laid again for its size and key word, where it was. */
  const laid = (t: TextItem, key: string, look: KeyLook) => heldAt(t, withKey(t, key, look, lettersAcross(t.size, aspect)), measure);

  const { w, h } = measure(item);
  const place = placeOf({ x: item.x - w / 2, y: item.y - h / 2, w, h });
  const auto = story.isAuto(item);
  const key = part.key ?? '';
  const look = keyLookOf(item);
  const big = (look.look.scale ?? 1) > 1.05;
  const setLook = (patch: Partial<KeyLook['look']>, own?: boolean) =>
    change((t, k) => {
      const now = keyLookOf(t);
      const next = { ...now.look, ...patch };
      // A colour picked is the whole word's: a design's blend of two would keep the other one.
      if (patch.color) {
        delete next.effect;
        delete next.accent;
      }
      if (next.color === t.color) delete next.color;
      if (next.scale === 1) delete next.scale;
      return laid(t, k, { look: next, own: own ?? now.own });
    });
  const words = item.text.split(/\s+/).filter(Boolean);
  const span = keySpan(words.join(' '), key);
  /** A word clicked: the key word grows to it, or starts again there. */
  const pickWord = (i: number) => {
    const next: [number, number] = !span ? [i, i] : i === span[0] - 1 ? [i, span[1]] : i === span[1] + 1 ? [span[0], i] : [i, i];
    const chosen = next[1] - next[0] + 1 >= words.length ? '' : words.slice(next[0], next[1] + 1).join(' ');
    desk.apply((job) => ({ ...setPartKey(job, part.id, chosen), videoTexts: (job.videoTexts ?? []).map((t) => (t.id === item.id ? laid(t, chosen, look) : t)) }), 'Key word');
    if (auto) story.autoPlace([item.id]);
  };
  /** The whole design changed: the words, their time and what was moved by hand in the text's own keys stay. */
  const setDesign = (id: SuperLookId) =>
    change((t, k) => {
      const as = (look: SuperLookId) => superText(t.id, t.text.replace(/\s+/g, ' '), k, { start: t.start, end: t.end }, {}, aspect, (x) => measure(x), look);
      const next = { ...t, ...as(id), ...(t.keys && { keys: t.keys }) };
      // Put there by hand: the new design is worn in the same place.
      const byHand = !story.isAuto(t) && !SUPER_LOOKS.some((l) => { const made = as(l.id); return Math.abs(made.x - t.x) < 0.003 && Math.abs(made.y - t.y) < 0.003; });
      const { w, h } = measure(t);
      return byHand ? putAt(next, placeOf({ x: t.x - w / 2, y: t.y - h / 2, w, h }), measure(next)) : next;
    });
  const isIn = (id: SuperLookId) => {
    const made = superText(item.id, words.join(' '), key, item, {}, aspect, (x) => measure(x), id);
    return made.font === item.font && made.color === item.color && JSON.stringify(keyLookOf(made)) === JSON.stringify(look);
  };
  const design = SUPER_LOOKS.find((l) => isIn(l.id))?.id ?? '';
  const motion = item.preset || item.build?.in ? 'own' : item.animIn;
  return (
    <InspectorCard icon={Type} title="Super text" value={part.heard ? undefined : 'Written by AI'}>
      <div className="[&>span]:grid [&>span]:grid-cols-2">
        <Segmented<'all' | 'this'> value={scope} options={[['all', 'All texts'], ['this', 'Only this']]} onChange={setScope} label="Which texts change" />
      </div>
      <InspectorRow label="Design">
        <span className="w-[68%] shrink-0">
          <Select size="sm" className="w-full" ariaLabel="A ready design for the texts" value={design} placeholder="Pick a design" onChange={(v) => setDesign(v as SuperLookId)} options={[...SUPER_LOOKS.map((l) => ({ value: l.id, label: l.label, description: l.hint })), { value: 'plain', label: 'Plain' }]} />
        </span>
      </InspectorRow>
      <InspectorRow label="Place">
        <span className="flex items-center gap-2.5">
          <span role="group" aria-label="Place" className="grid grid-cols-3 gap-px rounded border border-[#2a2c32] bg-[#2a2c32] overflow-hidden">
            {ROWS.flatMap((v) =>
              COLUMNS.map((c) => {
                const on = !auto && place.v === v && place.h === c;
                const to: Place = { h: c, v, mx: c === 'center' ? 0 : 0.06, my: v === 'middle' ? 0 : 0.09 };
                return (
                  <button key={`${v}${c}`} type="button" aria-pressed={on} aria-label={placeName(to)} title={placeName(to)} onClick={() => change((t) => putAt(t, to, measure(t)), 'hand')} className={`w-6 h-[15px] grid place-items-center cursor-default ${on ? 'bg-indigo-500' : 'bg-[#16171b] hover:bg-slate-700'}`}>
                    <span className={`w-2 h-[3px] rounded-sm ${on ? 'bg-white' : 'bg-slate-500'}`} />
                  </button>
                );
              })
            )}
          </span>
          <button
            type="button"
            aria-pressed={auto}
            title="The calmest part of the picture under each text, never over a face or a logo. Move one by hand and it stays where you put it."
            onClick={() => story.autoPlace(texts.filter(mine).map((t) => t.id))}
            className={`h-6 px-2 rounded border text-[11.5px] whitespace-nowrap cursor-default ${auto ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-[#2a2c32] bg-[#16171b] text-slate-300 hover:bg-slate-700'}`}
          >
            Auto
          </button>
          <span role="status" className="text-[11px] text-slate-400 truncate">{story.finding ? 'Looking…' : placeName(place)}</span>
        </span>
      </InspectorRow>
      <InspectorRow label="Key word">
        <span className="flex flex-wrap gap-1" role="group" aria-label="The word that carries it">
          {words.map((word, i) => {
            const on = span !== null && i >= span[0] && i <= span[1];
            return (
              <button key={i} type="button" aria-pressed={on} onClick={() => pickWord(i)} title="The word that carries it: click one, then the one beside it for more" className={`px-1.5 py-0.5 rounded text-[11.5px] leading-[18px] cursor-default ${on ? 'bg-indigo-500 text-white' : 'bg-[#1c1d22] text-slate-300 hover:bg-slate-700'}`}>
                {word}
              </button>
            );
          })}
        </span>
      </InspectorRow>
      <InspectorRow label="Its colour">
        <Swatches label="The key word's colour" value={look.look.color ?? item.color} colors={COLOURS} onChange={(color) => setLook({ color })} />
      </InspectorRow>
      <InspectorRow label="Its size">
        <Segmented<'same' | 'big' | 'own'>
          value={big ? (look.own ? 'own' : 'big') : 'same'}
          options={[['same', 'Same'], ['big', 'Big'], ['own', 'Own line']]}
          onChange={(v) => setLook({ scale: v === 'same' ? 1 : big ? look.look.scale : 1.7 }, v === 'own')}
          label="The key word's size"
        />
      </InspectorRow>
      <InspectorRange label="Size" value={item.size} min={2} max={20} step={0.5} shown={`${item.size.toFixed(1)} %`} onChange={(size) => change((t, k) => laid({ ...t, size }, k, keyLookOf(t)), 'sized')} />
      <InspectorRow label="Comes in">
        <span className="w-[68%] shrink-0">
        <Select
          size="sm"
          className="w-full"
          ariaLabel="How the texts come in"
          value={motion}
          onChange={(v) => v !== 'own' && change((t) => ({ ...t, preset: undefined, tune: undefined, amounts: undefined, build: t.build?.out || t.build?.loop ? { ...t.build, in: undefined } : undefined, animIn: v as TextItem['animIn'], animSeconds: v === 'words' ? 0.8 : t.animSeconds }))}
          options={[...(motion === 'own' ? [{ value: 'own', label: 'Its own animation', group: 'Now' }] : []), ...TEXT_INS.map((m) => ({ value: m.id, label: m.label, group: m.family }))]}
        />
        </span>
      </InspectorRow>
    </InspectorCard>
  );
};
