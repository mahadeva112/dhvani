// Bench: the motion comp editor and the preset gallery on their own, with the app's styles.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { CompEditor } from '../components/CompEditor';
import { MotionPresetGallery } from '../components/MotionPresetGallery';
import { buildPreset } from '../services/comp/presets.ts';
import type { Comp } from '../services/comp/model.ts';

const App = () => {
  const [comp, setComp] = useState<Comp>(buildPreset(new URLSearchParams(location.search).get('preset') ?? 'boxed', { text: 'DHVANI' })!);
  const [open, setOpen] = useState(true);
  return (
    <div className="p-3 w-[520px]">
      <button type="button" onClick={() => setOpen(true)} className="px-3 py-1 rounded bg-violet-600 text-white text-sm mb-2">
        Open editor
      </button>
      <MotionPresetGallery onAdd={(c) => { setComp(c); setOpen(true); }} />
      {open && <CompEditor comp={comp} onChange={setComp} onClose={() => setOpen(false)} words="DHVANI" title="Bench" />}
    </div>
  );
};
createRoot(document.getElementById('root')!).render(<App />);
