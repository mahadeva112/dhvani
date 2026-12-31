import React, { useRef } from 'react';
import { CaseSensitive, Maximize2, Shapes } from 'lucide-react';
import type { Comp } from '../services/comp/model';
import { goesWithWords, withWordsOn } from '../services/comp/grow';
import { LEAST, linesOf, shapesOf, wholeSize, withLine, withShape, withWholeSize } from '../services/comp/parts';
import { ColorPicker } from './ColorPicker';
import { FontSelect } from './FontSelect';
import { InspectorCard, InspectorRow, InspectorToggle } from './InspectorCard';
import { LookSlider } from './TextLookSections';

/*
 * The sizes and places of a motion title, without opening Motion: all of it,
 * each of its lines (under Text) and each of its shapes (under Style).
 */
type Props = { comp: Comp; onChange: (comp: Comp) => void };

/**
 * One slider dragged from end to end is one change, always worked out from the
 * title as it was before it: nothing wears off on the way. `row` names what is
 * changed; anything else changed between, or an undo, starts afresh.
 */
const useSteady = ({ comp, onChange }: Props) => {
  const last = useRef<{ row: string; from: Comp; made: Comp } | null>(null);
  return (row: string, change: (from: Comp) => Comp) => {
    const from = last.current?.row === row && last.current.made === comp ? last.current.from : comp;
    const made = change(from);
    last.current = { row, from, made };
    onChange(made);
  };
};

/** A slider whose ends only ever move outwards while it is on screen: ends that came along with the value would run away under the pointer. */
const Slider: React.FC<Omit<React.ComponentProps<typeof LookSlider>, 'min' | 'max'> & { ends: [number, number] }> = ({ ends, ...rest }) => {
  const now = rest.value * (rest.scale ?? 1);
  const kept = useRef<[number, number]>(ends);
  kept.current = [Math.min(kept.current[0], Math.floor(now)), Math.max(kept.current[1], Math.ceil(now))];
  return <LookSlider {...rest} min={kept.current[0]} max={kept.current[1]} />;
};

/** A place is counted from what the layer hangs on, so it goes as far either way from where it stands. */
const Place: React.FC<{ comp: Comp; of: { x?: number; y?: number }; onPlace: (p: { x?: number; y?: number }) => void }> = ({ comp, of, onPlace }) => (
  <>
    {of.x !== undefined && <Slider label="Position X" value={of.x} ends={[Math.round(of.x - comp.w), Math.round(of.x + comp.w)]} step={1} onChange={(x) => onPlace({ x })} />}
    {of.y !== undefined && <Slider label="Position Y" value={of.y} ends={[Math.round(of.y - comp.h), Math.round(of.y + comp.h)]} step={1} onChange={(y) => onPlace({ y })} />}
  </>
);

export const TitleLinesCard: React.FC<Props> = ({ comp, onChange }) => {
  const lines = linesOf(comp);
  const steady = useSteady({ comp, onChange });
  const most = Math.max(300, Math.round(Math.min(comp.w, comp.h) / 2));
  const whole = wholeSize(comp);
  return (
    <>
      {whole !== undefined && (
        <InspectorCard icon={Maximize2} title="Size" foldable={false}>
          <Slider label="All of it" value={whole} scale={100} ends={[10, 400]} step={1} unit=" %" onChange={(v) => steady('all', (c) => withWholeSize(c, v))} dirty={Math.abs(whole - 1) > 0.004} onReset={() => onChange(withWholeSize(comp, 1))} />
        </InspectorCard>
      )}
      {lines.map((line) => {
        const set = (patch: Parameters<typeof withLine>[2]) =>
          steady(`${line.id} ${Object.keys(patch)}`, (c) => {
            const from = linesOf(c).find((x) => x.id === line.id);
            return from ? withLine(c, from, patch) : c;
          });
        return (
        <InspectorCard key={line.id} icon={CaseSensitive} title={line.label} value={line.size === undefined ? undefined : `${Math.round(line.size)} px`}>
          {line.size !== undefined && <Slider label="Size" value={line.size} ends={[8, most]} step={1} unit=" px" onChange={(size) => set({ size })} />}
          {lines.length > 1 && line.font && (
            <InspectorRow label="Font">
              <FontSelect value={line.font} onChange={(font) => set({ font })} ariaLabel={`Font of ${line.label}`} className="w-[190px]" />
            </InspectorRow>
          )}
          <InspectorRow label="Bold">
            <InspectorToggle label={`${line.label} bold`} on={line.bold} onChange={(bold) => set({ bold })} />
          </InspectorRow>
          <InspectorRow label="Italic">
            <InspectorToggle label={`${line.label} italic`} on={line.italic} onChange={(italic) => set({ italic })} />
          </InspectorRow>
          {lines.length > 1 && line.fill && (
            <InspectorRow label="Colour">
              <ColorPicker value={line.fill} onChange={(fill) => set({ fill })} label={`Colour of ${line.label}`} />
            </InspectorRow>
          )}
          {line.tracking !== undefined && <Slider label="Letter space" value={line.tracking} ends={[-100, 500]} step={5} onChange={(tracking) => set({ tracking })} dirty={Math.abs(line.tracking) > 0.5} onReset={() => set({ tracking: 0 })} />}
          <Place comp={comp} of={line} onPlace={(p) => set(p)} />
        </InspectorCard>
        );
      })}
    </>
  );
};

export const TitleShapesCard: React.FC<Props> = ({ comp, onChange }) => {
  const shapes = shapesOf(comp);
  const steady = useSteady({ comp, onChange });
  if (!shapes.length) return <p className="px-1 text-[11px] text-slate-400">It has no shapes or pictures. Its words and colours are under Text.</p>;
  return (
    <>
      {shapes.map((shape) => {
        const set = (patch: Parameters<typeof withShape>[2]) => 
          steady(`${shape.id} ${Object.keys(patch)}`, (c) => {
            const from = shapesOf(c).find((x) => x.id === shape.id);
            return from ? withShape(c, from, patch) : c;
          });
        const goes = goesWithWords(comp, shape.id);
        return (
          <InspectorCard key={shape.id} icon={Shapes} title={shape.label} {...(shape.shown === undefined ? {} : { on: shape.shown, onToggle: (shown: boolean) => set({ shown }) })}>
            {shape.wide !== undefined && <Slider label="Width" value={shape.wide} ends={[LEAST, 300]} step={1} unit=" %" onChange={(wide) => set({ wide })} />}
            {shape.high !== undefined && <Slider label="Height" value={shape.high} ends={[LEAST, 300]} step={1} unit=" %" onChange={(high) => set({ high })} />}
            {goes !== undefined && (
              <InspectorRow label={<span title="Longer or bigger words make it wider and higher, and what stands over or under it makes room">Grows with its words</span>}>
                <InspectorToggle label={`${shape.label} grows with its words`} on={goes} onChange={(on) => onChange(withWordsOn(comp, shape.id, on))} />
              </InspectorRow>
            )}
            <Place comp={comp} of={shape} onPlace={set} />
            {shape.opacity !== undefined && <LookSlider label="Opacity" value={shape.opacity} min={LEAST} max={100} step={1} unit=" %" onChange={(opacity) => set({ opacity })} />}
          </InspectorCard>
        );
      })}
    </>
  );
};
