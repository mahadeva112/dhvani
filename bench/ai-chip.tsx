// AI chip bench: the header chip (AiEditChip) while a made-up "Claude" call
// runs, without the backend. Open bench/ai-chip.html on the "bench" server.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { AiEditChip } from '../components/AiEditChip';

// One made-up command from /agent/app/next, then nothing; every other call answers {}.
let sent = 0;
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes('/agent/app/next')) {
    if (sent < 2) {
      sent++;
      return new Response(JSON.stringify({ id: 'b1', tool: 'edit_lines', args: {}, client: 'Claude' }), { headers: { 'content-type': 'application/json' } });
    }
    await new Promise((r) => setTimeout(r, 25_000));
    return new Response('null', { headers: { 'content-type': 'application/json' } });
  }
  if (url.includes('/agent/')) return new Response('{}', { headers: { 'content-type': 'application/json' } });
  return realFetch(input, init);
};

const run = () => new Promise<unknown>(() => {}); // the call never ends, so the chip stays

createRoot(document.getElementById('root')!).render(
  <div className="p-6 flex flex-col gap-6">
    <div className="flex items-center gap-3 h-12 px-4 rounded-lg border border-slate-800 bg-slate-900 text-slate-400 text-sm">
      <b className="text-slate-100">Dhvani</b><span>Project</span><span className="flex-1" />
      <AiEditChip run={run} onUndo={() => {}} onShow={() => {}} />
    </div>
    <div className="w-[260px] flex items-center gap-3 h-12 px-4 rounded-lg border border-slate-800 bg-slate-900 text-slate-400 text-sm">
      <span className="text-xs">Narrow header:</span>
      <AiEditChip run={run} onUndo={() => {}} onShow={() => {}} />
    </div>
  </div>
);
