import React, { useState } from 'react';
import { AudioLines } from 'lucide-react';
import { Select } from './Select';
import { KINETIC_STYLES, kineticTexts, type KineticLine } from '../services/kineticText';
import { captionWordTimes, type SaidWord } from '../services/videoEdit';
import type { TextItem } from '../services/textOverlay';

/** Texts made here (on the K lanes): taken away again by "Make again". */
const own = (t: TextItem) => Boolean(t.kinetic);

/**
 * Kinetic type from the captions' words, timed to the dub as each word is
 * said: a style, the whole video or from the playhead on, behind the person
 * or not. Every block is an ordinary text (its words' looks and times, its
 * keyframes), so the Inspector's Word by word card changes any of it. The
 * words are the captions' own: nothing is translated or reworded.
 */
export const KineticFromSpeech: React.FC<{
  cues: { start: number; end: number; text: string }[];
  words: SaidWord[];
  texts: TextItem[];
  playhead: number;
  onChange: (texts: TextItem[]) => void;
  onSelect: (id: string) => void;
}> = ({ cues, words, texts, playhead, onChange, onSelect }) => {
  const [style, setStyle] = useState(KINETIC_STYLES[0].id);
  const [from, setFrom] = useState<'all' | 'here'>('all');
  const [behind, setBehind] = useState(false);
  const [place, setPlace] = useState<'top' | 'middle' | 'bottom' | 'style'>('style');
  const [note, setNote] = useState<string | null>(null);
  const made = texts.filter(own).length;
  const make = () => {
    const lines: KineticLine[] = cues
      .filter((c) => c.text.trim() && c.end > c.start && (from === 'all' || c.end > playhead))
      .map((c) => {
        const tokens = c.text.split(/\s+/).filter(Boolean);
        const times = captionWordTimes(c, words);
        return { text: tokens.join(' '), start: c.start, end: c.end, ...(times.length === tokens.length ? { words: tokens.map((text, n) => ({ text, ...times[n] })) } : {}) };
      });
    if (!lines.length) {
      setNote(from === 'here' ? 'No captions after the playhead.' : 'No captions yet: the words come from the captions.');
      return;
    }
    const y = place === 'top' ? 0.24 : place === 'middle' ? 0.45 : place === 'bottom' ? 0.72 : undefined;
    const fresh = kineticTexts(lines, { style, behind, ...(y !== undefined ? { y } : {}), idPrefix: `kin${Date.now().toString(36)}` });
    // Made again: the earlier kinetic texts in the same stretch go.
    const kept = texts.filter((t) => !(own(t) && (from === 'all' || t.end > playhead)));
    onChange([...kept, ...fresh].sort((a, b) => a.start - b.start));
    if (fresh[0]) onSelect(fresh[0].id);
    setNote(`${fresh.length} block${fresh.length === 1 ? '' : 's'} on the K lanes. Pick one to change its words' looks and times.`);
  };
  return (
    <div className="rounded-xl border border-violet-400/30 p-3 flex flex-col gap-2 bg-[linear-gradient(180deg,rgba(139,92,246,.08),#0f1013_60%)]">
      <div className="flex items-center gap-2">
        <AudioLines className="w-4 h-4 text-violet-300 shrink-0" aria-hidden="true" />
        <span className="text-[12.5px] font-semibold text-white">Kinetic text from speech</span>
      </div>
      <p className="text-[11px] text-slate-400 leading-snug">The captions’ words build up word by word as each is said. In any language; the words stay as they are.</p>
      <Select
        size="sm"
        value={style}
        onChange={setStyle}
        options={KINETIC_STYLES.map((s) => ({ value: s.id, label: s.label, description: s.hint }))}
        ariaLabel="Kinetic style"
      />
      <Select
        size="sm"
        value={place}
        onChange={(v) => setPlace(v as typeof place)}
        options={[
          { value: 'style', label: 'Where the style puts it' },
          { value: 'top', label: 'Top' },
          { value: 'middle', label: 'Middle' },
          { value: 'bottom', label: 'Bottom' },
        ]}
        ariaLabel="Where the text sits"
      />
      <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
        <Select
          size="sm"
          segmented
          value={from}
          onChange={(v) => setFrom(v as 'all' | 'here')}
          options={[
            { value: 'all', label: 'Whole video' },
            { value: 'here', label: 'From playhead' },
          ]}
          ariaLabel="Which captions"
        />
        <label className="flex items-center gap-1.5 text-slate-300 whitespace-nowrap cursor-default">
          <input type="checkbox" checked={behind} onChange={(e) => setBehind(e.target.checked)} />
          Behind person
        </label>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={make} className="h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-[12px] font-semibold text-white cursor-default">
          {made ? 'Make again' : 'Make'}
        </button>
        {made > 0 && (
          <button type="button" onClick={() => onChange(texts.filter((t) => !own(t)))} className="h-8 px-3 rounded-lg border border-edge text-[12px] text-slate-200 hover:bg-white/5 cursor-default">
            Remove {made}
          </button>
        )}
      </div>
      {note && <p className="text-[11px] text-slate-400 leading-snug">{note}</p>}
    </div>
  );
};
