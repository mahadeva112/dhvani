import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { CrashGuard } from '../components/CrashGuard';

/* A panel that breaks on a click, beside one that must go on. */
const Panel: React.FC<{ name: string }> = ({ name }) => {
  const [broken, setBroken] = useState(false);
  const [count, setCount] = useState(0);
  if (broken) throw new Error(`${name} broke on purpose`);
  return (
    <div className="flex-1 p-4 text-slate-100 text-[12px] flex flex-col gap-2">
      {name}
      <button type="button" id={`${name}-count`} onClick={() => setCount((n) => n + 1)}>Count {count}</button>
      <button type="button" id={`${name}-break`} onClick={() => setBroken(true)}>Break</button>
    </div>
  );
};
const Bench: React.FC = () => {
  const [page, setPage] = useState('one');
  return (
    <div className="h-[420px] flex gap-1 bg-black">
      <CrashGuard name="The Library" resetKey={page}><Panel name="left" /></CrashGuard>
      <CrashGuard name="The Inspector"><Panel name="right" /></CrashGuard>
      <button type="button" id="page" className="text-slate-300" onClick={() => setPage((p) => (p === 'one' ? 'two' : 'one'))}>Page {page}</button>
    </div>
  );
};
createRoot(document.getElementById('root')!).render(<Bench />);
