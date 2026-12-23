import React, { useState } from 'react';
import type { TranscriptExportResult, TranscriptFormat } from './TranscriptExportMenu';
import { ExportPage } from './ExportNav';
import { Choice, FileRow, Group } from './ExportParts';
import { SCRIPT_FORMATS, type ScriptScope } from './SaveScriptMenu';
import type { TargetScriptFormat } from '../services/srtService';
import { describeTimingProblem } from '../services/transcriptExport';

/* The Export window's two small pages: the cut list, and the project with its script. */

/** The picture cuts of one video track as a CMX 3600 list. */
export const CutListWindow: React.FC<{ tracks: number[]; onSave: (track: number) => Promise<void> }> = ({ tracks, onSave }) => {
  const [busy, setBusy] = useState<number | null>(null);
  return (
    <ExportPage kind="edl" footer={<span className="xw-quiet">CMX 3600: picture cuts only, before the lead-in.</span>}>
      <div className="xw-one">
        <div className="xw-box">
          {tracks.map((n) => (
            <FileRow
              key={n}
              tag={`V${n}`}
              title={n === 1 ? "The video's own cuts" : `The clips on V${n}`}
              hint={`Saves V${n}.edl, to open in another editor`}
              busy={busy === n ? 'Saving…' : null}
              disabled={busy !== null}
              onClick={() => {
                setBusy(n);
                void onSave(n).finally(() => setBusy(null));
              }}
            />
          ))}
        </div>
      </div>
    </ExportPage>
  );
};

/** The project as a .dhvani file, its script, and its transcript. */
export const ProjectSaveWindow: React.FC<{
  onSaveProject?: (light: boolean) => Promise<void>;
  script: { title: string; onSave: (format: TargetScriptFormat) => void; disabled: boolean; scope?: ScriptScope; onScopeChange: (scope: ScriptScope) => void; removedCount: number };
  onExportTranscript?: (format: TranscriptFormat) => Promise<TranscriptExportResult>;
}> = ({ onSaveProject, script, onExportTranscript }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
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
  const saving = (id: string) => (busy === id ? 'Saving…' : null);
  return (
    <ExportPage
      kind="project"
      footer={
        note ? (
          <span role="status" title={note.text} className={`min-w-0 truncate text-[12.5px] ${note.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
            {note.text}
          </span>
        ) : (
          <span className="xw-quiet">Click a file. Each one saves on its own.</span>
        )
      }
    >
      <div className="xw-two">
        <div>
          {onSaveProject && (
            <Group title="Project">
              <div className="xw-box">
                <FileRow tag=".dhvani" title="The whole project" hint="Its media, edits, takes and undo history in one file" busy={saving('full')} disabled={busy !== null} onClick={() => void run('full', () => onSaveProject(false))} />
                <FileRow tag=".dhvani" title="A light copy" hint="Without the original media, the takes not playing and the history" busy={saving('light')} disabled={busy !== null} onClick={() => void run('light', () => onSaveProject(true))} />
              </div>
            </Group>
          )}
          {onExportTranscript && (
            <Group title="Transcript">
              <div className="xw-box">
                <FileRow tag="TXT" title="Paragraph text" hint="What was said in the original, to read" busy={saving('txt')} disabled={busy !== null} onClick={() => void transcript('txt')} />
                <FileRow tag="SRT" title="Original subtitles" hint="One subtitle for each segment of the original" busy={saving('srt')} disabled={busy !== null} onClick={() => void transcript('srt')} />
                <FileRow tag="JSON" title="Dhvani JSON" hint="The lines and their times, to carry on in Dhvani" busy={saving('json')} disabled={busy !== null} onClick={() => void transcript('json')} />
              </div>
            </Group>
          )}
        </div>
        <div>
          <Group
            title={script.title}
            end={
              script.scope && (
                <Choice
                  label="Which lines"
                  value={script.scope}
                  onChange={script.onScopeChange}
                  options={[
                    {
                      value: 'heard',
                      label: 'As heard in the dub',
                      title: `${script.removedCount > 0 ? `Leaves out ${script.removedCount} ${script.removedCount === 1 ? 'cue' : 'cues'} removed in Audio edit; times` : 'Times'} as in the synced dub. The script file is always whole.`,
                    },
                    { value: 'full', label: 'Full script', title: 'Every cue at its time in the original, removed ones too.' },
                  ]}
                />
              )
            }
          >
            <div className="xw-box">
              {SCRIPT_FORMATS.map((f) => (
                <FileRow key={f.id} tag={f.tag} title={f.title} hint={f.hint} disabled={script.disabled} onClick={() => script.onSave(f.id)} />
              ))}
            </div>
          </Group>
        </div>
      </div>
    </ExportPage>
  );
};
