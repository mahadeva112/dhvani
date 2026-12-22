import React, { useEffect, useState } from 'react';
import { Bookmark, Plus, X } from 'lucide-react';
import { InspectorCard } from './InspectorCard';
import { PRESETS_IMPORTED_EVENT } from '../services/presetShare';
import { applyTextPreset, loadTextPresets, presetHolds, presetOfText, storeTextPresets, TEXT_PRESETS_EVENT, type PresetParts, type SavedTextPreset } from '../services/textPresets';
import type { TextItem } from '../services/textOverlay';

/*
 * Your own presets for texts, kept on this computer for any project: click one
 * to use it on the picked text; Save keeps the picked text's look, its
 * animation, or both, with every number set by hand. Shared with others in a
 * .dhvanipreset file (Tools → Presets), with the other looks.
 */

const holdsLabel = (p: SavedTextPreset) => {
  const h = presetHolds(p.look);
  return h.look && h.motion ? 'look and animation' : h.motion ? 'animation' : 'look';
};

export const MyTextPresets: React.FC<{
  item: TextItem;
  onApply: (next: TextItem) => void;
  /** In the Inspector: a card of its own, and what Save keeps starts as this tab's part. */
  card?: boolean;
  keep?: PresetParts;
}> = ({ item, onApply, card = false, keep = { look: true, motion: true } }) => {
  const [saved, setSaved] = useState<SavedTextPreset[]>(loadTextPresets);
  useEffect(() => {
    const reload = () => setSaved(loadTextPresets());
    window.addEventListener(PRESETS_IMPORTED_EVENT, reload);
    window.addEventListener(TEXT_PRESETS_EVENT, reload);
    return () => {
      window.removeEventListener(PRESETS_IMPORTED_EVENT, reload);
      window.removeEventListener(TEXT_PRESETS_EVENT, reload);
    };
  }, []);
  const [naming, setNaming] = useState<string | null>(null);
  const [parts, setParts] = useState<PresetParts>(keep);
  const save = () => {
    const label = (naming ?? '').trim().slice(0, 40);
    if (!label || (!parts.look && !parts.motion)) return;
    storeTextPresets([...saved, { id: `tl${Date.now().toString(36)}`, label, look: presetOfText(item, parts) }]);
    setNaming(null);
  };
  const toggle = (k: keyof PresetParts) => (
    <button
      type="button"
      aria-pressed={parts[k]}
      onClick={() => setParts((p) => ({ ...p, [k]: !p[k] }))}
      title={k === 'look' ? 'Keep its font, sizes, colours, effect and look (a title’s parts too)' : 'Keep its animation in, out and loop, with every number set by hand'}
      className={`h-6 px-2 rounded-[3px] border text-[11px] cursor-default whitespace-nowrap ${parts[k] ? 'border-indigo-400/60 bg-indigo-500/15 text-indigo-100' : 'border-[#2a2c32] text-slate-400 hover:text-slate-200'}`}
    >
      {k === 'look' ? 'Look' : 'Animation'}
    </button>
  );
  const body = (
    <div className="flex flex-col gap-1.5">
      {!card && <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">Your presets</span>}
      <div className="flex flex-wrap gap-1.5 items-center" role="group" aria-label="Your presets">
        {saved.map((p) => (
          <span key={p.id} className="group relative">
            <button
              type="button"
              onClick={() => onApply(applyTextPreset(item, p.look))}
              title={`Use this preset on the picked text (${holdsLabel(p)})`}
              className="h-6 max-w-[160px] truncate pl-2.5 pr-5 rounded-full border border-edge bg-[#16171b] text-[11.5px] text-slate-200 hover:border-indigo-400/60 cursor-default"
            >
              {p.label}
            </button>
            <button
              type="button"
              onClick={() => storeTextPresets(saved.filter((x) => x.id !== p.id))}
              aria-label={`Remove ${p.label}`}
              title="Remove this preset"
              className="absolute right-1 top-1 w-4 h-4 rounded-full text-slate-500 hover:text-rose-300 grid place-items-center cursor-default"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        {naming === null && (
          <button
            type="button"
            onClick={() => {
              setParts(keep);
              setNaming('');
            }}
            title="Keep this text as a preset of your own (its look, its animation or both, every number as set), to use on any text in any project"
            className="h-6 px-2.5 rounded-full border border-dashed border-slate-600 text-[11.5px] text-slate-400 hover:text-indigo-200 hover:border-indigo-400 flex items-center gap-1 cursor-default whitespace-nowrap"
          >
            <Plus className="w-3 h-3" /> Save as my preset
          </button>
        )}
      </div>
      {naming !== null && (
        <div className="flex flex-wrap items-center gap-1">
          <input
            autoFocus
            value={naming}
            placeholder="Name"
            aria-label="Name of the preset"
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') setNaming(null);
            }}
            className="h-6 w-[130px] rounded-[3px] border border-edge bg-[#0b0c0e] px-2 text-[11.5px] text-white focus:outline-none focus:border-indigo-400/60"
          />
          {toggle('look')}
          {toggle('motion')}
          <button type="button" onClick={save} disabled={!naming.trim() || (!parts.look && !parts.motion)} className="h-6 px-2 rounded-[3px] bg-indigo-600 text-[11px] text-white disabled:opacity-40 cursor-default">
            Save
          </button>
          <button type="button" onClick={() => setNaming(null)} className="h-6 px-2 rounded-[3px] text-[11px] text-slate-400 hover:text-slate-200 cursor-default">
            Cancel
          </button>
        </div>
      )}
      {card && !saved.length && naming === null && (
        <p className="ve-small text-[11px] text-slate-500 leading-snug">Set a text as you like it, then Save as my preset: it is kept for any text in any project, and goes to others in a preset file.</p>
      )}
    </div>
  );
  if (!card) return body;
  return (
    <InspectorCard icon={Bookmark} title="My presets" value={saved.length ? `${saved.length} kept` : 'none yet'} open={saved.length > 0}>
      {body}
    </InspectorCard>
  );
};
