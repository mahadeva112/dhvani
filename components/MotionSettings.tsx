import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CaseSensitive, Eye, Hash, Maximize2, Palette, Type, X } from 'lucide-react';
import { Group, NumIn } from './MotionParts';
import { Choice, Row, TAIL, type Fold } from './MotionMoves';
import { clamp } from './MotionWorkspace';
import type { Comp, CompControl, ControlTarget } from '../services/comp/model.ts';
import type { CompOp } from '../services/comp/ops.ts';
import { controlValue, layerOf } from '../services/comp/controls.ts';
import { autoEnds } from '../services/comp/settings.ts';

/*
 * "In Video edit": which of this motion's settings the Inspector there shows
 * (comp.controls), so its words, colours and numbers change without opening
 * Motion, on this title and on every copy of it from My animations. A setting
 * comes in by the right-click of its row, or all of them at once.
 */

const ICONS: Record<CompControl['kind'], React.ComponentType> = { text: Type, font: CaseSensitive, size: Maximize2, color: Palette, number: Hash, show: Eye };
const KIND_NAMES: Record<CompControl['kind'], string> = { text: 'Words', font: 'Font', size: 'Size', color: 'Colour', number: 'Number', show: 'Shown or hidden' };

const NameIn: React.FC<{ value: string; onName: (name: string) => void }> = ({ value, onName }) => {
  const [txt, setTxt] = useState(value);
  useEffect(() => setTxt(value), [value]);
  const done = () => (txt.trim() && txt.trim() !== value ? onName(txt.trim()) : setTxt(value));
  return (
    <input
      value={txt}
      maxLength={60}
      aria-label={`Name of the setting ${value}`}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setTxt(value);
      }}
    />
  );
};

export const SettingsCard: React.FC<Fold & { comp: Comp; commit: (ops: CompOp[]) => void; /** Shows the property a setting changes. */ onShow: (t: ControlTarget) => void }> = ({ comp, commit, onShow, open, setOpen }) => {
  const list = comp.controls ?? [];
  const ends = comp.fixedEnds;
  const half = comp.duration / 2;
  const setEnds = (patch: { in?: number; out?: number }) => commit([{ op: 'comp', set: { fixedEnds: { in: 0, out: 0, ...ends, ...patch } } }]);
  return (
    <Group
      open={open}
      setOpen={setOpen}
      id="settings"
      label="In Video edit"
      right={
        <button type="button" className="ms-tab ms-small" title={list.length ? 'Its words, fonts and colours afresh; the list below goes' : 'Its words, fonts and colours'} onClick={() => commit([{ op: 'settings', list: 'auto' }])}>
          {list.length ? 'Pick again' : 'Pick for me'}
        </button>
      }
      tail={TAIL('In Video edit')}
    >
      {!list.length && <p>What can be changed there without opening Motion. Right-click a setting here to add it, or have its words, fonts and colours picked.</p>}
      {list.length > 0 && (
        <ul className="ms-set">
          {list.map((c, n) => {
            const Icon = ICONS[c.kind];
            const value = controlValue(comp, c);
            const at = c.to.find((t) => layerOf(comp, t));
            const where = c.to.map((t) => layerOf(comp, t)?.name ?? 'a layer that is gone').filter((x, k, all) => all.indexOf(x) === k);
            return (
              <li key={c.id} data-gone={value === undefined || undefined}>
                <button type="button" disabled={!at} title={value === undefined ? 'What it changed is gone: take it off' : `${KIND_NAMES[c.kind]} of ${where.join(', ')}: click to see it`} aria-label={`Show what ${c.label} changes`} onClick={() => at && onShow(at)}>
                  {c.kind === 'color' && typeof value === 'string' ? <i style={{ background: value }} /> : <Icon />}
                </button>
                <NameIn value={c.label} onName={(label) => commit([{ op: 'setting', name: c.id, label }])} />
                {c.to.length > 1 && <small title={where.join(', ')}>{c.to.length}×</small>}
                <button type="button" title="Higher in the list" aria-label={`${c.label} higher in the list`} disabled={n === 0} onClick={() => commit([{ op: 'setting', name: c.id, index: n - 1 }])}>
                  <ArrowUp />
                </button>
                <button type="button" title="Lower in the list" aria-label={`${c.label} lower in the list`} disabled={n === list.length - 1} onClick={() => commit([{ op: 'setting', name: c.id, index: n + 1 }])}>
                  <ArrowDown />
                </button>
                <button type="button" title="Not in Video edit any more" aria-label={`Take ${c.label} off the list`} onClick={() => commit([{ op: 'setting', name: c.id, off: true }])}>
                  <X />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Row label="Longer clip" tip="What a clip longer or shorter than this motion does" changed={Boolean(ends)} onReset={() => commit([{ op: 'comp', set: { fixedEnds: undefined } }])}>
        <Choice
          label="Longer clip"
          value={ends ? 'middle' : 'made'}
          options={[['made', 'As made', 'It plays at its own pace and then stays as it ends'], ['middle', 'Holds the middle', 'It comes in and goes out at its own pace, and stands still between, however long the clip is']] as const}
          onPick={(v) => commit([{ op: 'comp', set: { fixedEnds: v === 'middle' ? (autoEnds(comp) ?? { in: Math.min(1, half), out: Math.min(1, half) }) : undefined } }])}
        />
      </Row>
      {ends && (
        <Row label="In and out" tip="How long its way in and its way out are, in seconds" changed={false}>
          <NumIn label="Way in, seconds" v={ends.in} w="w-14" drag={0.02} onV={(n) => setEnds({ in: clamp(n, 0, comp.duration - ends.out) })} />
          <NumIn label="Way out, seconds" v={ends.out} w="w-14" drag={0.02} onV={(n) => setEnds({ out: clamp(n, 0, comp.duration - ends.in) })} />
          <span className="ms-unit">s</span>
        </Row>
      )}
    </Group>
  );
};
