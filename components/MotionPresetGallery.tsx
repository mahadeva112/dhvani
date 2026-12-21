/**
 * The motion comp presets to add: each drawn playing on its tile while the
 * pointer is over it, for the words typed above; My animations (saved from
 * the comp editor), a blank comp and a Lottie opened layer by layer.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Upload } from 'lucide-react';
import type { Comp } from '../services/comp/model.ts';
import { COMP_PRESETS, buildPreset, fromUserPreset } from '../services/comp/presets.ts';
import { renderComp } from '../services/comp/render.ts';
import { compReady } from '../services/comp/item.ts';
import { lottieToComp } from '../services/comp/lottie.ts';
import { loadUserPresets } from './CompEditor';

const Tile: React.FC<{ name: string; title?: string; make: () => Comp | null; onAdd: (c: Comp) => void }> = ({ name, title, make, onAdd }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(false);
  // Made once per tile: the tile is keyed by its words.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const comp = useMemo(make, []);
  useEffect(() => {
    const c = ref.current;
    if (!c || !comp) return;
    const ctx = c.getContext('2d')!;
    let raf = 0;
    const t0 = performance.now();
    void compReady(comp);
    const draw = (now: number) => {
      ctx.fillStyle = '#0d0e11';
      ctx.fillRect(0, 0, c.width, c.height);
      // At rest it shows its settled look; under the pointer it plays.
      const t = hover ? ((now - t0) / 1000) % comp.duration : Math.min(comp.duration * 0.6, 1.6);
      renderComp(ctx, comp, t, c.width, c.height);
      if (hover) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [comp, hover]);
  return (
    <button
      type="button"
      title={title}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onClick={() => comp && onAdd(comp)}
      className="flex flex-col gap-0.5 rounded-lg border border-edge hover:border-violet-400 bg-[#0d0e11] overflow-hidden cursor-default"
    >
      <canvas ref={ref} width={160} height={90} className="w-full aspect-video" />
      <span className="text-[10.5px] text-slate-300 px-1 pb-1 truncate">{name}</span>
    </button>
  );
};

export const MotionPresetGallery: React.FC<{ onAdd: (comp: Comp, words: string) => void }> = ({ onAdd }) => {
  const [words, setWords] = useState('YOUR TEXT');
  const [group, setGroup] = useState('All');
  const [note, setNote] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const groups = ['All', ...new Set(COMP_PRESETS.map((p) => p.group)), 'Mine'];
  const mine = loadUserPresets();
  const w = words.trim() || 'TEXT';
  return (
    <div className="rounded-xl border border-violet-400/30 p-2 flex flex-col gap-2 bg-[linear-gradient(180deg,rgba(139,92,246,.08),#0f1013_50%)]">
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-semibold text-violet-200">Motion</span>
        <input value={words} onChange={(e) => setWords(e.target.value)} className="flex-1 min-w-0 h-7 rounded bg-[#0f1013] border border-edge px-2 text-[12px]" placeholder="Words to animate" />
        <button
          type="button"
          title="A blank comp to build in the comp editor"
          onClick={() => onAdd({ w: 1920, h: 1080, fps: 30, duration: 3, layers: [] }, w)}
          className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[11.5px] flex items-center gap-1 cursor-default"
        >
          <Plus className="w-3.5 h-3.5" /> Blank
        </button>
        <button type="button" title="Open a Lottie (.json) as layers you can change" onClick={() => file.current?.click()} className="h-7 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[11.5px] flex items-center gap-1 cursor-default">
          <Upload className="w-3.5 h-3.5" /> Lottie
        </button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const c = lottieToComp(JSON.parse(await f.text()));
              if (!c) return setNote(`${f.name} is not a Lottie animation.`);
              setNote('');
              onAdd(c, w);
            } catch {
              setNote(`${f.name} could not be read.`);
            }
          }}
        />
      </div>
      {note && <p className="text-[11px] text-amber-300">{note}</p>}
      <div className="flex flex-wrap gap-1">
        {groups.map((g) => (
          <button key={g} type="button" onClick={() => setGroup(g)} className={`px-2 py-0.5 rounded-full text-[11px] cursor-default ${group === g ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300'}`}>
            {g}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-1.5">
        {group === 'Mine'
          ? mine.map((p) => <Tile key={p.name + w} name={p.name} make={() => fromUserPreset(p.comp, w)} onAdd={(c) => onAdd(c, w)} />)
          : COMP_PRESETS.filter((p) => group === 'All' || p.group === group).map((p) => (
              <Tile key={p.id + w} name={p.name} title={p.description} make={() => buildPreset(p.id, { text: w })} onAdd={(c) => onAdd(c, w)} />
            ))}
        {group === 'Mine' && !mine.length && <p className="text-[11px] text-slate-500 col-span-full">Save one from the comp editor (Preset) to see it here.</p>}
      </div>
    </div>
  );
};
