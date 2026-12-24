import React from 'react';
import { ExportPage, closeExport, useAbout, type ExportFile } from './ExportNav';
import { Choice, FileTicks, Group, Row } from './ExportParts';
import { SCRIPT_FORMATS, type ScriptScope } from './SaveScriptMenu';
import { fileSafe } from '../services/audioDownloads';
import { fileOf, type ExportMakers, type MadeFile } from '../services/exportPlace';
import type { TargetScriptFormat } from '../services/srtService';

/* What the Export window lists of the Dub step: the dub's sound, the project, the script and transcript, and the cut list. */

/** The dub's sound: whole, with the added tracks, each speaker, each line, and the background. */
export const DubAudioPage: React.FC<{
  makers: ExportMakers;
  /** Tracks of outside audio were added: the dub with them is on offer. */
  withTracks: boolean;
  speakers: { speaker: string; color?: string }[];
  /** Every line as a WAV each, in a zip. */
  lines?: { count: number; make: () => Promise<MadeFile> };
  /** The kept background alone, as it was separated. */
  background?: () => Promise<MadeFile>;
  /** Opens the Background window (Keep background uses credits and asks first). */
  onOpenBackground?: () => void;
  /** Lines given to another speaker since the dub, by number: they are still in the old voice. */
  oldVoiceLines?: number[];
  extras?: React.ReactNode;
}> = ({ makers, withTracks, speakers, lines, background, onOpenBackground, oldVoiceLines = [], extras }) => {
  const dub: ExportFile[] = [
    { id: 'wav', tag: 'WAV', title: 'Synced dub', hint: 'The dub itself, as Sync made it', name: (n) => `${n}.wav`, make: fileOf(makers.wav) },
    { id: 'mp3', tag: 'MP3', title: 'Synced dub', hint: 'A smaller copy at 320 kbps', name: (n) => `${n}.mp3`, make: fileOf(makers.mp3) },
  ];
  const mixed: ExportFile[] = withTracks
    ? [
        {
          id: 'tracks-wav',
          tag: 'WAV',
          title: 'Dub + tracks',
          hint: '32-bit float, so nothing clips',
          tip: 'The dub with your Audio edit tracks mixed in. Muted or soloed tracks are still in it.',
          name: (n) => `${n} - dub and tracks.wav`,
          make: fileOf(() => makers.withTracks('wav')),
        },
        {
          id: 'tracks-mp3',
          tag: 'MP3',
          title: 'Dub + tracks',
          hint: 'The same mix at 320 kbps',
          tip: "An MP3 can't hold peaks above 0 dB: if the mix goes over, it clips there and the WAV does not.",
          name: (n) => `${n} - dub and tracks.mp3`,
          make: fileOf(() => makers.withTracks('mp3')),
        },
      ]
    : [];
  const stems: ExportFile[] = speakers.map(({ speaker, color }) => ({
    id: `stem:${speaker}`,
    tag: 'WAV',
    title: speaker,
    dot: color ?? '#64748b',
    hint: 'As long as the dub: lines up at 0:00',
    name: (n) => `${n} - ${fileSafe(speaker)}.wav`,
    make: fileOf(() => makers.stem(speaker)),
  }));
  const parts: ExportFile[] = [
    ...(lines && lines.count > 0
      ? [
          {
            id: 'lines',
            tag: 'ZIP',
            title: `Every line (${lines.count})`,
            hint: 'One WAV per line as the dub plays it now, numbered',
            tip: 'One line alone: right-click it in Audio edit.',
            name: (n: string) => `${n} - lines.zip`,
            make: fileOf(lines.make),
          },
        ]
      : []),
    ...(background ? [{ id: 'background', tag: 'M&E', title: 'Music and effects', hint: 'The background alone as it was separated, without your volume', name: (n: string) => `${n} - music and effects.wav`, make: fileOf(background) }] : []),
  ];
  const all = [...dub, ...mixed, ...stems, ...parts];
  const one = oldVoiceLines.length === 1;
  return (
    <ExportPage kind="audio" files={all} about={useAbout('audio', all)}>
      {oldVoiceLines.length > 0 && (
        <p role="alert" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200">
          {one ? 'Line' : 'Lines'} {oldVoiceLines.slice(0, 8).join(', ')}
          {oldVoiceLines.length > 8 ? ` and ${oldVoiceLines.length - 8} more` : ''} {one ? 'has' : 'have'} another speaker since the dub and {one ? 'is' : 'are'} still in the old voice. Retake {one ? 'it' : 'them'} on Review first, or the files keep the old voice.
        </p>
      )}
      <div className="xw-two">
        <div>
          <FileTicks
            kind="audio"
            all={all}
            groups={[
              { title: 'The dub', files: dub },
              { title: 'With the tracks you added', files: mixed },
            ]}
          />
        </div>
        <div>
          <FileTicks
            kind="audio"
            all={all}
            groups={[
              { title: 'Each speaker alone', files: stems },
              { title: 'Parts', files: parts },
            ]}
          />
        </div>
      </div>
      {onOpenBackground && (
        <Group title="Background">
          <div className="xw-box">
            <Row
              name={background ? 'Volume, mute, remove' : 'Keep background'}
              hint={background ? 'A track under the dub: Dub + tracks saves the dub with it' : "The video's own music and sounds under the dub, its voices left out. Uses ElevenLabs credits: it asks first."}
            >
              <button type="button" className="xw-b small" onClick={() => closeExport() && onOpenBackground()}>
                Open
              </button>
            </Row>
          </div>
        </Group>
      )}
      {extras && <div className="mt-3 flex flex-col gap-2">{extras}</div>}
    </ExportPage>
  );
};

/** The project as a .dhvani file. */
export const ProjectPage: React.FC<{ makers: ExportMakers }> = ({ makers }) => {
  const files: ExportFile[] = [
    { id: 'full', tag: '.dhvani', title: 'The whole project', hint: 'Its media, edits, takes and undo history in one file', name: (n) => `${n}.dhvani`, make: fileOf(() => makers.project(false)) },
    { id: 'light', tag: '.dhvani', title: 'A light copy', hint: 'Without the original media, the takes not playing and the history', name: (n) => `${n} (light).dhvani`, make: fileOf(() => makers.project(true)) },
  ];
  return (
    <ExportPage kind="project" files={files} about={useAbout('project', files)}>
      <FileTicks kind="project" groups={[{ title: 'Project', files }]} />
    </ExportPage>
  );
};

/** The dub script in every format, and the transcript of the original. */
export const ScriptPage: React.FC<{
  makers: ExportMakers;
  title: string;
  /** The project has lines to write. */
  has: boolean;
  make: (format: TargetScriptFormat) => Promise<MadeFile>;
  scope?: ScriptScope;
  onScopeChange: (scope: ScriptScope) => void;
  removedCount: number;
}> = ({ makers, title, has, make, scope, onScopeChange, removedCount }) => {
  const script: ExportFile[] = has
    ? SCRIPT_FORMATS.map((f) => ({
        id: f.id,
        tag: f.tag,
        title: f.title,
        hint: f.hint,
        name: (n) => `${n} - script${f.id === 'json' || f.id === 'docx' ? '' : ` ${f.id}`}.${f.tag.toLowerCase()}`,
        make: fileOf(() => make(f.id)),
      }))
    : [];
  const transcript: ExportFile[] = [
    { id: 'transcript-txt', tag: 'TXT', title: 'Paragraph text', hint: 'What was said in the original, to read', name: (n) => `${n} - transcript.txt`, make: fileOf(() => makers.transcript('txt')) },
    { id: 'transcript-srt', tag: 'SRT', title: 'Original subtitles', hint: 'One subtitle for each segment of the original', name: (n) => `${n} - transcript.srt`, make: fileOf(() => makers.transcript('srt')) },
    { id: 'transcript-json', tag: 'JSON', title: 'Dhvani JSON', hint: 'The lines and their times, to carry on in Dhvani', name: (n) => `${n} - transcript.dhvani.json`, make: fileOf(() => makers.transcript('json')) },
  ];
  const all = [...script, ...transcript];
  return (
    <ExportPage kind="script" files={all} about={useAbout('script', all)}>
      {scope && (
        <div className="pt-1.5 pb-0.5 flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-slate-400">Lines of the script</span>
          <Choice
            label="Lines of the script"
            value={scope}
            onChange={onScopeChange}
            options={[
              {
                value: 'heard',
                label: 'As heard in the dub',
                title: `${removedCount > 0 ? `Leaves out ${removedCount} ${removedCount === 1 ? 'cue' : 'cues'} removed in Audio edit; times` : 'Times'} as in the synced dub. The script file is always whole.`,
              },
              { value: 'full', label: 'Full script', title: 'Every cue at its time in the original, removed ones too.' },
            ]}
          />
        </div>
      )}
      <div className="xw-two">
        <div>
          <FileTicks kind="script" all={all} groups={[{ title, files: script }]} />
        </div>
        <div>
          <FileTicks kind="script" all={all} groups={[{ title: 'Transcript of the original', files: transcript }]} />
        </div>
      </div>
    </ExportPage>
  );
};

/** The picture cuts of each video track as a CMX 3600 list. */
export const CutListPage: React.FC<{ tracks: number[]; make: (track: number) => Promise<MadeFile> }> = ({ tracks, make }) => {
  const files: ExportFile[] = tracks.map((n) => ({
    id: `V${n}`,
    tag: `V${n}`,
    title: n === 1 ? "The video's own cuts" : `The clips on V${n}`,
    hint: 'To open in another editor',
    name: (base) => `${base} - V${n}.edl`,
    make: fileOf(() => make(n)),
  }));
  return (
    <ExportPage kind="edl" files={files} about={useAbout('edl', files)}>
      <FileTicks kind="edl" groups={[{ title: 'Cut list (EDL)', files }]} />
      <p className="xw-note mt-2">CMX 3600: picture cuts only, before the lead-in.</p>
    </ExportPage>
  );
};
