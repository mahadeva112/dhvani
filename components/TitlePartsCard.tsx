import React, { useMemo } from 'react';
import { Shapes } from 'lucide-react';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { LookColor } from './TextLookSections';
import { TITLE_COLOURS, TITLE_KNOBS, titleTuneKeys, type TextItem, type TitleColour, type TitleKnob, type TitleTune } from '../services/textOverlay';

/*
 * A ready-made title's own parts, each set by hand: the room round its words,
 * its bars, corners, icons, tails, tilt and shadow (× as it comes), and its
 * box, second line, second and icon colours. Only the ones this title has show.
 */

const SWATCH = ['#ffffff', '#000000', '#0f172a', '#818cf8', '#fde047', '#f97316', '#ef4444', '#22c55e', '#38bdf8'];

export const TitlePartsCard: React.FC<{ item: TextItem; onTune: (tune: TitleTune | undefined) => void; focusKey?: number }> = ({ item, onTune, focusKey }) => {
  // Which rows this title has (they depend on the title, not on its words or numbers).
  const keys = useMemo(() => titleTuneKeys(item), [item.title, item.font]);
  if (!keys.knobs.length && !keys.colours.length) return null;
  const tune = item.titleTune ?? {};
  const put = (key: TitleKnob | TitleColour, v: number | string | undefined) => {
    const next: Record<string, number | string> = { ...tune };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onTune(Object.keys(next).length ? (next as TitleTune) : undefined);
  };
  const changed = Object.keys(tune).length;
  return (
    <InspectorCard icon={Shapes} title="Title parts" value={changed ? `${changed} set by hand` : 'as it comes'} onReset={() => onTune(undefined)} resetDisabled={!changed} resetTip="Every part as the title comes" focusKey={focusKey}>
      {keys.knobs.map((id) => {
        const k = TITLE_KNOBS.find((x) => x.id === id)!;
        const now = typeof tune[id] === 'number' ? (tune[id] as number) : 1;
        return (
          <InspectorRange key={id} label={k.label} value={now} min={k.min} max={k.max} step={0.05} def={1} shown={`${Math.round(now * 100)} %`} onChange={(v) => put(id, Math.abs(v - 1) < 1e-4 ? undefined : v)} />
        );
      })}
      {keys.colours.map(({ id, made }) => {
        const c = TITLE_COLOURS.find((x) => x.id === id)!;
        const own = typeof tune[id] === 'string' ? (tune[id] as string) : undefined;
        return <LookColor key={id} label={c.label} value={own ?? made} colors={SWATCH} onChange={(v) => put(id, v)} dirty={Boolean(own)} onReset={() => put(id, undefined)} />;
      })}
    </InspectorCard>
  );
};
