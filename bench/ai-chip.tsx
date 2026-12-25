// AI panel bench: the bottom-right AI panel (AiEditChip) while a made-up
// "Claude" run goes through a few calls, without the backend. Open
// bench/ai-chip.html on the "bench" server.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { AiEditChip } from '../components/AiEditChip';

const TOOLS = ['list_projects', 'open_project', 'read_lines', 'edit_lines', 'sync_report', 'auto_fix'];
let sent = 0;
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes('/agent/app/next')) {
    if (sent < TOOLS.length) {
      await new Promise((r) => setTimeout(r, sent ? 1800 : 300));
      const tool = TOOLS[sent++];
      return new Response(JSON.stringify({ id: `b${sent}`, tool, args: {}, client: 'Claude' }), { headers: { 'content-type': 'application/json' } });
    }
    await new Promise((r) => setTimeout(r, 25_000));
    return new Response('null', { headers: { 'content-type': 'application/json' } });
  }
  if (url.includes('/agent/')) return new Response('{}', { headers: { 'content-type': 'application/json' } });
  return realFetch(input, init);
};

// Each call takes 1.5 s; edit_lines changes three lines; the last call keeps running.
const run = (c: { tool: string }) =>
  c.tool === 'auto_fix'
    ? new Promise<unknown>(() => {})
    : new Promise<unknown>((r) =>
        setTimeout(
          () =>
            r(
              c.tool === 'edit_lines'
                ? { projectId: 'p', projectName: 'Demo', undoKey: null, changed: [{ line: 4, id: 'a' }, { line: 5, id: 'b' }, { line: 9, id: 'c' }] }
                : {}
            ),
          1500
        )
      );

createRoot(document.getElementById('root')!).render(
  <div className="p-6 h-screen bg-[#0b0d17]">
    <div className="flex items-center gap-3 h-12 px-4 rounded-lg border border-slate-800 bg-slate-900 text-slate-400 text-sm">
      <b className="text-slate-100">Dhvani</b><span>Project</span>
    </div>
    <AiEditChip run={run as never} job={() => null} actions={{ putBack: () => 1, show: () => {} }} />
  </div>
);
