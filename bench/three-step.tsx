// 3-Step Script bench: the real Steps window (ThreeStepWindow) on a saved run,
// to look at it and run a step again without a project. Put a run in
// tmp/three-step-bench.json ({ segments, run }, gitignored) and open
// bench/three-step.html on "bench-live" (runs go to bench-server on 8790).
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { ThreeStepWindow } from '../components/ThreeStepWindow';
import type { AudioSegment, ThreeStepRun } from '../types';
import data from '../tmp/three-step-bench.json';

const Bench = () => {
  const [segments, setSegments] = useState<AudioSegment[]>(() =>
    (data.segments as any[]).map((s) => ({ ...s, duration: s.endTime - s.startTime, textTarget: s.textTarget || '' }))
  );
  const [run, setRun] = useState<ThreeStepRun>(data.run as ThreeStepRun);
  const [open, setOpen] = useState(true);
  return (
    <div className="p-6 text-slate-200">
      <button type="button" className="rounded bg-indigo-600 px-3 py-1.5" onClick={() => setOpen(true)}>Open window</button>
      <ol className="mt-4 space-y-1 text-sm">
        {segments.map((s) => (
          <li key={String(s.id)} data-line={String(s.id)}><span className="text-slate-500">{s.textSource}</span> → {s.textTarget || '—'}</li>
        ))}
      </ol>
      {open && (
        <ThreeStepWindow
          onClose={() => setOpen(false)}
          run={run}
          segments={segments}
          targetLanguage="Hindi"
          languages={['Hindi', 'Bengali', 'Tamil']}
          onApply={(lines, next) => {
            const byId = new Map(lines.map((l) => [l.id, l.text]));
            setSegments((all) => all.map((s) => (byId.has(String(s.id)) ? { ...s, textTarget: byId.get(String(s.id))! } : s)));
            setRun(next);
          }}
        />
      )}
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<Bench />);
