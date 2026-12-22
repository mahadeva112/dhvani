import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Package, Scissors } from 'lucide-react';
import { useExportSide } from './ExportNav';
import { ToolWindow } from './ToolWindow';
import { SaveScriptMenu, type ScriptScope } from './SaveScriptMenu';
import type { TranscriptExportResult, TranscriptFormat } from './TranscriptExportMenu';
import { describeTimingProblem } from '../services/transcriptExport';

/* The Export window's two small pages: the cut list, and the project with its script. */

const row =
  'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-edge bg-slate-950/60 hover:bg-slate-800 hover:border-slate-600 disabled:opacity-50 text-left transition-colors cursor-default';
const heading = 'text-[12px] font-semibold text-slate-300';

const SaveRow: React.FC<{ tag: string; title: string; hint: string; busy?: boolean; disabled?: boolean; onClick: () => void }> = ({ tag, title, hint, busy, disabled, onClick }) => (
  <button type="button" onClick={onClick} disabled={disabled || busy} className={row}>
    <span className="shrink-0 w-14 text-center font-mono text-[10.5px] py-0.5 rounded-md bg-slate-800 text-slate-300">{tag}</span>
    <span className="min-w-0 flex-1">
      <span className="block text-[13px] text-slate-100">{busy ? 'Saving…' : title}</span>
      <span className="block text-[11.5px] text-slate-400 leading-snug">{hint}</span>
    </span>
    <Download className="w-4 h-4 text-slate-500 shrink-0" />
  </button>
);

/** The picture cuts of one video track as a CMX 3600 list. */
export const CutListWindow: React.FC<{ tracks: number[]; onSave: (track: number) => Promise<void>; onClose: () => void }> = ({ tracks, onSave, onClose }) => {
  const [busy, setBusy] = useState<number | null>(null);
  const side = useExportSide('edl', busy !== null ? 'The cut list is being saved' : null);
  return createPortal(
    <ToolWindow side={side} onClose={onClose} title="Cut list (EDL)" subtitle="CMX 3600: picture cuts only, before the lead-in" icon={Scissors} tone="violet" widthClassName="max-w-[34rem]" layerClassName="z-[60]">
      <div className="px-5 py-4 flex flex-col gap-2 max-w-[40rem]">
        {tracks.map((n) => (
          <SaveRow
            key={n}
            tag={`V${n}`}
            title={n === 1 ? "The video's own cuts" : `The clips on V${n}`}
            hint={`Saves V${n}.edl, to open in another editor`}
            busy={busy === n}
            onClick={() => {
              setBusy(n);
              void onSave(n).finally(() => setBusy(null));
            }}
          />
        ))}
      </div>
    </ToolWindow>,
    document.body
  );
};

/** The project as a .dhvani file, its script, and its transcript. */
export const ProjectSaveWindow: React.FC<{
  onClose: () => void;
  onSaveProject?: (light: boolean) => Promise<void>;
  script: { title: string; onSave: React.ComponentProps<typeof SaveScriptMenu>['onSave']; disabled: boolean; scope?: ScriptScope; onScopeChange: (scope: ScriptScope) => void; removedCount: number };
  onExportTranscript?: (format: TranscriptFormat) => Promise<TranscriptExportResult>;
}> = ({ onClose, onSaveProject, script, onExportTranscript }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const side = useExportSide('project', busy ? 'A file is being saved' : null);
  const run = async (id: string, job: () => Promise<void>) => {
    setBusy(id);
    setNote(null);
    try {
      await job();
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : 'That file could not be saved.' });
    } finally {
      setBusy(null);
    }
  };
  const transcript = (format: TranscriptFormat) =>
    run(format, async () => {
      const result = await onExportTranscript!(format);
      if (result.status === 'saved') setNote({ ok: true, text: `Saved ${result.name}` });
      else if (result.status === 'blocked')
        setNote({ ok: false, text: `Fix the timing first: ${describeTimingProblem(result.problems[0])}${result.problems.length > 1 ? ` (and ${result.problems.length - 1} more)` : ''}` });
    });
  return createPortal(
    <ToolWindow side={side} onClose={onClose} title="Project and script" subtitle="To open again later, on another computer, or to read" icon={Package} tone="indigo" widthClassName="max-w-[34rem]" layerClassName="z-[60]">
      <div className="px-5 py-4 flex flex-col gap-5 max-w-[40rem]">
        {onSaveProject && (
          <section className="flex flex-col gap-2">
            <h3 className={heading}>Project</h3>
            <SaveRow tag="DHVANI" title="The whole project" hint="Its media, edits, takes and undo history in one .dhvani file" busy={busy === 'full'} disabled={busy !== null} onClick={() => void run('full', () => onSaveProject(false))} />
            <SaveRow tag="DHVANI" title="A light copy" hint="Without the original media, the takes not playing and the history" busy={busy === 'light'} disabled={busy !== null} onClick={() => void run('light', () => onSaveProject(true))} />
          </section>
        )}
        <section className="flex flex-col gap-2">
          <h3 className={heading}>Script</h3>
          <SaveScriptMenu {...script} />
        </section>
        {onExportTranscript && (
          <section className="flex flex-col gap-2">
            <h3 className={heading}>Transcript</h3>
            <SaveRow tag="TXT" title="Paragraph text" hint="What was said in the original, to read" busy={busy === 'txt'} disabled={busy !== null} onClick={() => void transcript('txt')} />
            <SaveRow tag="SRT" title="Original subtitles" hint="One subtitle for each segment of the original" busy={busy === 'srt'} disabled={busy !== null} onClick={() => void transcript('srt')} />
            <SaveRow tag="JSON" title="Dhvani JSON" hint="The lines and their times, to carry on in Dhvani" busy={busy === 'json'} disabled={busy !== null} onClick={() => void transcript('json')} />
          </section>
        )}
        {note && (
          <p role="status" className={`text-[12px] ${note.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
            {note.text}
          </p>
        )}
      </div>
    </ToolWindow>,
    document.body
  );
};
