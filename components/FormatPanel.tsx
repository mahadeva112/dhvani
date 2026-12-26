import React, { useEffect, useRef, useState } from 'react';
import { Check, CircleAlert } from 'lucide-react';
import type { BatchJob } from '../types';
import { reportError } from '../services/errorPopup';
import { formatSummary, putFormat, takeOffFormat, type PutResult } from '../services/formats';
import { USE_FORMAT_EVENT, cardOf, loadFormats, openFormatsWindow, pickFormat, pickedFormat, putContext, useFormats, withReady } from '../services/formatStore';
import { aboutReady } from '../services/readyFormats';
import { Select } from './Select';

/*
 * AI tools › Format (2026-12-26, docs/formats-mock.html): a saved format put
 * on this video. It shows on the picture and the timeline at once, as one step
 * of Undo, and can be taken off again until it is kept.
 */

const field = 'w-full h-7 rounded-md border border-[#2a2c31] bg-[#0b0c0e] px-2 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400';
const quietButton = 'h-7 px-2.5 rounded-md border border-[#2a2c31] text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-default';
const mainButton = 'h-7 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white disabled:opacity-40 disabled:hover:bg-indigo-500 cursor-default';

export const FormatPanel: React.FC<{
  project: BatchJob | null;
  /** The timeline, seconds. */
  length: number;
  /** The picture's shape, width / height. */
  aspect: number;
  apply: (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string) => void;
}> = ({ project, length, aspect, apply }) => {
  // As they are when the end card's file has come, not when it was asked for.
  const now = useRef({ project, length, aspect });
  now.current = { project, length, aspect };
  const [busy, setBusy] = useState(false);
  const own = useFormats();
  const formats = withReady(own);
  const [pick, setPick] = useState(pickedFormat);
  const [title, setTitle] = useState('');
  const [sub, setSub] = useState('');
  const [said, setSaid] = useState<Pick<PutResult, 'done' | 'needs'> | null>(null);
  useEffect(() => {
    void loadFormats().catch((err) => reportError(err, { title: 'The formats could not be read', safe: 'Your video is unchanged.' }));
    const onPick = () => setPick(pickedFormat());
    window.addEventListener(USE_FORMAT_EVENT, onPick);
    return () => window.removeEventListener(USE_FORMAT_EVENT, onPick);
  }, []);
  const on = project?.videoFormat ?? null;
  // Put on again, the title keeps the words it has now.
  const text = project?.videoTexts?.find((t) => t.id === on?.textId);
  useEffect(() => {
    if (!text) return;
    setTitle((was) => was || text.text);
    setSub((was) => was || text.sub);
  }, [text?.id]);
  // Undone, or put on by an AI app: what was said of the last one is not of this.
  useEffect(() => {
    if (!on) setSaid(null);
  }, [on]);

  if (!project) return <p className="p-3 text-[12px] leading-relaxed text-slate-400">Formats go on a whole timeline. Go back to the timeline this one is in.</p>;
  const format = formats.find((f) => f.id === pick) ?? formats[0] ?? null;
  const trying = Boolean(on && !on.kept);
  const use = async () => {
    if (!format || busy) return;
    setBusy(true);
    try {
      const card = await cardOf(format.parts);
      const at = now.current;
      // Another project or timeline was opened meanwhile: nothing goes on it.
      if (at.project?.id !== project.id || at.project.videoTimelines?.current !== project.videoTimelines?.current) return;
      const put = putFormat(at.project, format, putContext(at.project, format, at.length, { title, sub, card, aspect: at.aspect }));
      setSaid({ done: put.done, needs: put.needs });
      apply(() => ({ updates: put.updates, render: put.render }), `Format: ${format.name}`);
    } catch (err) {
      reportError(err, { title: 'The format could not be put on', safe: 'Your video is unchanged.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3 p-2.5 [&>*]:shrink-0">
      {format && (
        <>
          <Select
            size="sm"
            className="w-full"
            ariaLabel="Which format"
            value={format.id}
            onChange={(id) => {
              setPick(id);
              pickFormat(id);
            }}
            options={formats.map((f) => ({ value: f.id, label: f.name, group: f.from === 'ready' ? 'Ready-made' : 'Yours' }))}
          />
          <p className="text-[11.5px] leading-relaxed text-slate-400">{aboutReady(format.id) || formatSummary(format)}</p>
          {format.parts.title && (
            <label className="flex flex-col gap-1 text-[11px] text-slate-400">
              The title’s words
              <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void use()} placeholder="Left out when empty" className={field} />
              {format.parts.title.look.title && format.parts.title.look.title !== 'none' && (
                <input value={sub} maxLength={200} onChange={(e) => setSub(e.target.value)} placeholder="Second line" aria-label="The title’s second line" className={field} />
              )}
            </label>
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void use()} disabled={busy} className={trying ? quietButton : mainButton}>
              {trying && on?.id === format.id ? 'Put on again' : 'Use on this video'}
            </button>
          </div>
        </>
      )}
      {on && trying && (
        <div role="status" className="flex flex-col gap-2 border-t border-[#2a2c31] pt-2.5">
          <p className="text-[12px] font-semibold text-slate-100">{on.name} is on this video</p>
          {said && (
            <ul className="flex flex-col gap-1">
              {said.done.map((text) => (
                <li key={text} className="flex gap-1.5 text-[11.5px] leading-relaxed text-slate-300">
                  <Check className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-400" aria-hidden="true" />
                  {text}
                </li>
              ))}
              {said.needs.map(({ row, text }) => (
                <li key={row} className="flex gap-1.5 text-[11.5px] leading-relaxed text-amber-300">
                  <CircleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                  {text}
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => apply((job) => takeOffFormat(job), `Format off: ${on.name}`)} className={quietButton}>
              Take it off
            </button>
            <button type="button" onClick={() => apply((job) => ({ updates: job.videoFormat ? { videoFormat: { ...job.videoFormat, kept: true } } : {} }), `Keep the format ${on.name}`)} className={mainButton}>
              Keep
            </button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">What you change by hand stays when it is taken off.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-[#2a2c31] pt-2.5">
        <button type="button" onClick={() => openFormatsWindow('project')} title="Reads how this video is edited; you see it before it is saved" className={quietButton}>
          Save as a format
        </button>
        <button type="button" onClick={() => openFormatsWindow()} className={quietButton}>
          All formats
        </button>
      </div>
    </div>
  );
};
