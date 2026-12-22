// Bench: the motion comp editor and the Texts page on their own, with the app's styles.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { CompEditor } from '../components/CompEditor';
import { TextsPage } from '../components/TextsPage';
import { buildPreset } from '../services/comp/presets.ts';
import type { Comp } from '../services/comp/model.ts';

const App = () => {
  const [comp, setComp] = useState<Comp>(buildPreset(new URLSearchParams(location.search).get('preset') ?? 'boxed', { text: 'DHVANI' })!);
  const [open, setOpen] = useState(!new URLSearchParams(location.search).has('texts'));
  return (
    <div className="ve-pro p-3 w-[330px] flex flex-col gap-3">
      <button type="button" onClick={() => setOpen(true)} className="px-3 py-1 rounded bg-violet-600 text-white text-sm mb-2">
        Open editor
      </button>
      <TextsPage
        playhead={0}
        onAdd={(make) => {
          const made = make(0, 10);
          if (!made.comp) return;
          setComp(made.comp);
          setOpen(true);
        }}
      />
      {open && <CompEditor comp={comp} onChange={setComp} onClose={() => setOpen(false)} words="DHVANI" title="Bench" />}
    </div>
  );
};
createRoot(document.getElementById('root')!).render(<App />);
