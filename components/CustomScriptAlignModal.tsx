import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useWindowRows } from './useWindowRows';
import { X, Check, AlertCircle, AlertTriangle, RefreshCw, ClipboardPaste, ArrowUp, ArrowDown, Info, FileText, FolderOpen, Rows3 } from 'lucide-react';
import { AudioSegment } from '../types';
import { alignCustomScriptWithGemini, ScriptCoverage, ScriptFit, ScriptFlag, UnresolvedRange } from '../services/geminiService';
import { readDhvaniScript, mapScriptToCues, DhvaniScript, stuckPassages } from '../services/scriptShare';
import {
  cleanPastedScript,
  splitByLines,
  splitBySentences,
  splitByLength,
  scriptLines,
  shiftWord,
  holdsWholeScript,
  countWords,
} from '../services/scriptAlignService';
import { reportError } from '../services/errorPopup';
import { PhoneticTextarea } from './review/PhoneticTextarea';
import { PageScrollLock } from './usePageScrollLock';
import { StableLabel } from './StableLabel';

export type AlignmentStrategy = 'ai' | 'line' | 'proportional' | 'sentence';

/** Text pasted or a file dropped outside the window, handed in as it opens. */
export interface ScriptHandOff {
  text?: string;
  file?: File;
  n: number;
}

interface CustomScriptAlignModalProps {
  isOpen: boolean;
  onClose: () => void;
  segments: AudioSegment[];
  targetLanguage: string;
  /** Seconds of this project's audio, to tell when a script file was timed on other audio. */
  audioDuration?: number;
  onApplyAlignedScript: (alignedSegments: { id: string | number; textTarget: string }[]) => void;
  /** A script pasted or dropped before the window opened; it fills the paste box. n changes per hand-off. */
  incoming?: ScriptHandOff | null;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

interface DraftRow {
  id: string | number;
  englishText: string;
  duration: number;
  targetText: string;
  fit?: ScriptFit;
  estimated?: boolean;
  flag?: ScriptFlag;
}

interface Progress {
  done: number;
  total: number;
  message: string;
}

/** Characters per second above which a line is hard to say in its cue. */
const FAST_CPS = 18;
const CUE_GRID = 'grid-cols-[1.75rem_minmax(0,1fr)] @xl:grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,1.3fr)_7rem] items-start gap-x-2.5 px-2.5';
const MOVE_WORD_BUTTON = 'flex size-[22px] items-center justify-center rounded-md border border-edge text-slate-400 hover:bg-slate-800 hover:text-slate-100 focus-visible:outline-indigo-400 disabled:pointer-events-none disabled:opacity-25';

const durationOf = (seg: AudioSegment) => Math.max(0.5, seg.duration || seg.endTime - seg.startTime || 1);

const rowsFrom = (segments: AudioSegment[], texts?: string[]): DraftRow[] =>
  segments.map((seg, i) => ({
    id: seg.id,
    englishText: seg.textSource || seg.originalText || '',
    duration: durationOf(seg),
    targetText: texts ? texts[i] ?? '' : seg.textTarget || seg.targetText || '',
  }));

const needsCheck = (row: DraftRow) => Boolean(row.estimated || row.flag || row.fit === 'partial' || row.fit === 'none');

/** What each unresolved range means, for the notice. */
const UNRESOLVED: Record<UnresolvedRange['reason'], string> = {
  'ran-out': 'your script ended before them, so they are empty — earlier cues may hold their words',
  overrun: 'their part of the script took more than their English share and a second look could not settle it',
  collapsed: 'a passage sat in one cue and could not be spread by meaning, so it was left there',
};

const describeUnresolved = (ranges: UnresolvedRange[]) =>
  ranges.map((r) => `Cue${r.firstCue === r.lastCue ? ` ${r.firstCue}` : `s ${r.firstCue}–${r.lastCue}`}: ${UNRESOLVED[r.reason]}.`).join(' ');

const WAYS: { id: AlignmentStrategy; title: string; hint: string; tag?: string }[] = [
  {
    id: 'ai',
    title: 'By meaning',
    hint: 'AI matches your lines to the cues and cuts a line only where it runs over several cues. It never rewrites or translates your words.',
    tag: 'Recommended',
  },
  { id: 'line', title: 'One line per cue', hint: 'Line 1 goes to cue 1, and so on.' },
  { id: 'sentence', title: 'By sentence', hint: "Whole sentences, shared out by each cue's length." },
  { id: 'proportional', title: 'By length', hint: "Words shared out by each cue's length." },
];

/** The cues a script was placed over, which the user can change and match again. */
const CoverageRange: React.FC<{ coverage: ScriptCoverage; cueCount: number; onApply: (range: ScriptCoverage) => void }> = ({
  coverage,
  cueCount,
  onApply,
}) => {
  const [first, setFirst] = useState(String(coverage.firstCue));
  const [last, setLast] = useState(String(coverage.lastCue));
  const firstCue = Number(first);
  const lastCue = Number(last);
  const valid = Number.isInteger(firstCue) && Number.isInteger(lastCue) && firstCue >= 1 && firstCue <= lastCue && lastCue <= cueCount;
  const changed = firstCue !== coverage.firstCue || lastCue !== coverage.lastCue;
  const field =
    'w-[4.25rem] h-[28px] bg-slate-950/60 border border-slate-700 focus:border-indigo-500 rounded-lg px-2 text-[12.5px] font-mono tabular-nums text-slate-100 focus:outline-none';
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-300">
      <span>Script covers cues</span>
      <input aria-label="First cue the script covers" type="number" min={1} max={cueCount} value={first} onChange={(e) => setFirst(e.target.value)} className={field} />
      <span>to</span>
      <input aria-label="Last cue the script covers" type="number" min={1} max={cueCount} value={last} onChange={(e) => setLast(e.target.value)} className={field} />
      <button
        type="button"
        onClick={() => valid && onApply({ firstCue, lastCue })}
        disabled={!changed}
        className="h-[28px] px-2.5 rounded-lg border border-slate-700 bg-slate-950/60 hover:bg-slate-800 text-[12px] font-medium text-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
      >
        Match again
      </button>
      {changed && !valid && <span className="text-amber-300">Pick cues from 1 to {cueCount}, first before last.</span>}
    </div>
  );
};

export const CustomScriptAlignModal: React.FC<CustomScriptAlignModalProps> = ({
  isOpen,
  onClose,
  segments,
  targetLanguage,
  audioDuration,
  onApplyAlignedScript,
  incoming = null,
}) => {
  const [pastedText, setPastedText] = useState<string>('');
  // A script file opened from disk; it stands in for the paste box.
  const [opened, setOpened] = useState<{ name: string; script: DhvaniScript } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [strategy, setStrategy] = useState<AlignmentStrategy>('ai');
  const [draft, setDraft] = useState<DraftRow[]>([]);
  // The cleaned script the current draft was fitted from; null until fitted.
  const [fittedScript, setFittedScript] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [onlyToCheck, setOnlyToCheck] = useState(false);
  // The cues the last match placed the script over, when it covers only part.
  const [coverage, setCoverage] = useState<ScriptCoverage | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pastePending = useRef(false);
  // "Leave" on the stuck-passages notice; it comes back with the next match.
  const [leaveStuck, setLeaveStuck] = useState(false);

  const isAligning = progress !== null;
  // A script Dhvani saved or exported: placed by its times, or one line per cue.
  const dhvani = useMemo(() => opened?.script ?? readDhvaniScript(pastedText), [opened, pastedText]);
  const timed = dhvani?.kind === 'cues' ? dhvani : null;
  const cleaned = useMemo(() => {
    if (dhvani?.kind === 'lines') return { text: dhvani.lines.join('\n'), subtitleBlocks: null };
    if (dhvani?.kind === 'cues') return { text: dhvani.file.cues.map((c) => c.target).filter(Boolean).join('\n'), subtitleBlocks: null };
    return cleanPastedScript(pastedText);
  }, [dhvani, pastedText]);
  const exportLines = dhvani?.kind === 'lines' ? dhvani.lines.length : null;
  // Lines of a plain paste; null for a subtitle file or a script Dhvani saved.
  const plainLines = dhvani || cleaned.subtitleBlocks !== null ? null : scriptLines(cleaned.text).length;
  const timedMismatch = timed ? mapScriptToCues(timed.file, [], { audioDuration }).audioMismatch : null;
  const hasAligned = fittedScript !== null;

  // Start from the cues' current lines each time the dialog opens. Only on
  // open: a parent re-render must never wipe a draft being edited.
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  useEffect(() => {
    if (!isOpen) return;
    setDraft(rowsFrom(segmentsRef.current));
    setFittedScript(null);
    setErrorMsg(null);
    setNotice(null);
    setOnlyToCheck(false);
    setCoverage(null);
    setLeaveStuck(false);
  }, [isOpen]);

  // Stop a running alignment if the dialog goes away.
  useEffect(() => () => abortRef.current?.abort(), []);

  const resetFit = () => {
    setFittedScript(null);
    setErrorMsg(null);
    setNotice(null);
    setCoverage(null);
    setLeaveStuck(false);
  };

  const cancelAlign = () => abortRef.current?.abort();

  /** Fits the script; `chosen` places it over the cues the user picked. */
  const fit = async (chosen?: ScriptCoverage) => {
    const script = cleaned.text;
    setErrorMsg(null);
    setNotice(null);
    setCoverage(null);
    setLeaveStuck(false);
    if (!script) {
      setErrorMsg('Paste your script into the box first.');
      return;
    }

    let way = strategy;
    const notes: string[] = [];
    if (timed) {
      const fileLanguage = timed.file.targetLanguage.trim();
      if (fileLanguage && fileLanguage.toLowerCase() !== targetLanguage.trim().toLowerCase()) {
        notes.push(`This script is in ${fileLanguage}, and the dub language is ${targetLanguage}.`);
      }
      if (!timedMismatch) return fitByTime(timed, notes);
      way = 'ai';
      notes.push(
        `This script was timed on audio ${clock(timedMismatch.file)} long, and this audio is ${clock(timedMismatch.here)}, so its times don't apply here. It was matched to the English instead.`
      );
    }
    if (exportLines !== null) {
      if (way === 'line' && exportLines === segments.length) {
        notes.push(`Your paste is a Dhvani script with ${exportLines} lines, one per cue, so each line went to its cue.`);
      } else {
        notes.push(`The Dhvani header and speaker names were removed from your paste (${exportLines} lines for ${segments.length} cues).`);
      }
    }
    if (cleaned.subtitleBlocks !== null) {
      if (way === 'line' && cleaned.subtitleBlocks === segments.length) {
        notes.push(`Your paste is a subtitle file with ${cleaned.subtitleBlocks} blocks, one per cue, so each block went to its cue.`);
      } else {
        notes.push(`Subtitle numbers and timings were removed from your paste (${cleaned.subtitleBlocks} blocks for ${segments.length} cues).`);
      }
    }

    if (way === 'line' && plainLines === segments.length) {
      notes.push(`Your script has ${plainLines} lines, one per cue, so each line went to its cue.`);
    }

    if (way !== 'ai') {
      const split = (way === 'line' ? splitByLines : way === 'sentence' ? splitBySentences : splitByLength)(script, segments);
      setDraft(rowsFrom(segments, split.texts).map((row, i) => ({ ...row, estimated: split.estimated?.[i] })));
      setFittedScript(script);
      setOnlyToCheck(false);
      if (split.note) notes.push(split.note);
      setNotice(notes.join(' ') || null);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setProgress({ done: 0, total: segments.length, message: 'Reading your script' });
    try {
      const { cues: aligned, coverage, unresolved, collapsed } = await alignCustomScriptWithGemini(segments, script, targetLanguage, {
        signal: controller.signal,
        coverage: chosen,
        onProgress: (done, total, message) => setProgress({ done, total: total || segments.length, message }),
      });
      const rows = rowsFrom(segments, aligned.map((a) => a.targetText)).map((row, i) => ({
        ...row,
        fit: aligned[i].fit,
        estimated: aligned[i].estimated,
        // Placing words never changes timing, so a cue with no length is only pointed out.
        flag: segments[i].endTime - segments[i].startTime < 0.01 ? ('zero-length' as const) : aligned[i].flag,
      }));
      const zeroLength = rows.filter((row) => row.flag === 'zero-length').length;
      const missing = rows.filter((row) => row.flag === 'missing').length;
      setDraft(rows);
      setFittedScript(script);
      // Cues outside what the script covers are explained by the note below.
      const flagged = rows.filter(
        (row, i) => needsCheck(row) && (!coverage || (i + 1 >= coverage.firstCue && i + 1 <= coverage.lastCue))
      ).length;
      setOnlyToCheck(false);
      if (coverage) {
        setCoverage(coverage);
        notes.push(
          chosen
            ? `Your script was placed over cues ${coverage.firstCue}–${coverage.lastCue}, so the cues outside that were left empty.`
            : `Your script seems to cover cues ${coverage.firstCue}–${coverage.lastCue}, so the cues outside that were left empty. If that's wrong, change the range below.`
        );
      }
      if (collapsed) notes.push(`${collapsed} ${collapsed === 1 ? 'passage that sat' : 'passages that sat'} in one cue ${collapsed === 1 ? 'was' : 'were'} spread over the cues ${collapsed === 1 ? 'it says' : 'they say'}.`);
      if (missing) notes.push(`${missing} ${missing === 1 ? 'cue has' : 'cues have'} English your script does not say, so ${missing === 1 ? 'it was' : 'they were'} left empty (marked Not in script).`);
      if (unresolved.length) notes.push(describeUnresolved(unresolved));
      if (zeroLength) notes.push(`${zeroLength} ${zeroLength === 1 ? 'cue has' : 'cues have'} no length in the timeline; fix their timing before dubbing.`);
      notes.push(
        flagged
          ? `${flagged} ${flagged === 1 ? 'cue needs' : 'cues need'} a look. Use "Only cues to check" to go through them.`
          : 'Every cue matched its English.'
      );
      setNotice(notes.join(' '));
    } catch (err: any) {
      if (controller.signal.aborted) {
        setNotice('Stopped. The cues were left as they were.');
        return;
      }
      console.warn('Aligning by meaning failed, splitting by length instead:', err);
      const split = splitByLength(script, segments);
      setDraft(rowsFrom(segments, split.texts).map((row) => ({ ...row, estimated: true })));
      setFittedScript(script);
      setStrategy('proportional');
      setErrorMsg('Matched by length, not meaning — check each cue.');
      reportError(err, {
        title: 'Your script could not be matched by meaning',
        safe: 'Your script was split by length instead, so nothing is lost — check each cue before applying.',
      });
      setNotice(notes.join(' ') || null);
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
  };

  /**
   * Places a script Dhvani saved by its times: each line goes to the cue at
   * its time, and only lines that run over several cues here are placed by
   * meaning, each over just those cues, so a line can't drift off its time.
   */
  const fitByTime = async (script: Extract<DhvaniScript, { kind: 'cues' }>, notes: string[]) => {
    const map = mapScriptToCues(script.file, segments, { audioDuration, coarse: script.coarse });
    const zero = new Set(map.zeroLength);
    let rows: DraftRow[] = rowsFrom(segments, map.texts).map((row, i) => {
      // In a placement by time, a cue no line falls on said nothing in the script.
      const unsaid = !map.texts[i].trim() && row.englishText.trim();
      return {
        ...row,
        estimated: map.estimated[i],
        fit: map.match === 'timed' && unsaid ? 'none' : undefined,
        flag: zero.has(i) ? 'zero-length' : unsaid ? 'missing' : undefined,
      };
    });
    setDraft(rows);
    setFittedScript(cleaned.text);
    setOnlyToCheck(false);
    const lineCount = script.file.cues.filter((c) => c.target.trim()).length;
    if (map.match === 'same') {
      notes.push(
        map.identity === 'text'
          ? 'The script has these very cues (its English matches cue for cue), so each line went back to its cue.'
          : 'The script has as many cues at the same times, so each line went back to its cue. It has no English to confirm that, so check a few.'
      );
    } else {
      if (map.sourceDiffers) notes.push(`The script has ${segments.length} cues too, but its English is not this transcript's, so its lines were not matched cue for cue.`);
      notes.push(`The script's ${lineCount} lines were cut differently from these ${segments.length} cues, so each line went to the cue at its time.`);
      if (script.coarse) notes.push('Its times are to the second, so check where lines meet.');
    }
    if (zero.size) {
      notes.push(
        `${zero.size} ${zero.size === 1 ? 'cue has' : 'cues have'} no length in the timeline. Their lines were kept; fix their timing before dubbing.`
      );
    }

    if (map.windows.length > 0) {
      const controller = new AbortController();
      abortRef.current = controller;
      let failed = 0;
      let unspread = 0;
      try {
        for (const [w, window] of map.windows.entries()) {
          if (controller.signal.aborted) break;
          setProgress({
            done: w,
            total: map.windows.length,
            message:
              window.kind === 'collapsed'
                ? `Spreading passages that sat in one cue (${w + 1} of ${map.windows.length})`
                : `Placing lines that run over several cues (${w + 1} of ${map.windows.length})`,
          });
          try {
            const { cues } = await alignCustomScriptWithGemini(
              window.cues.map((i) => segments[i]),
              window.text,
              targetLanguage,
              { signal: controller.signal }
            );
            // A passage that could only be spread by length stays where the file has it.
            const speech = window.cues.filter((i) => rows[i].englishText.trim());
            if (window.kind === 'collapsed' && speech.filter((i) => cues[window.cues.indexOf(i)].estimated).length > speech.length / 2) {
              unspread += 1;
              rows = rows.map((row, i) => (i === window.cues.find((c) => map.texts[c].trim()) ? { ...row, flag: 'collapsed' } : row));
              setDraft(rows);
              continue;
            }
            rows = rows.map((row, i) => {
              const at = window.cues.indexOf(i);
              if (at < 0) return row;
              const cue = cues[at];
              return { ...row, targetText: cue.targetText, fit: cue.fit, estimated: cue.estimated, flag: zero.has(i) ? 'zero-length' : cue.flag };
            });
            setDraft(rows);
          } catch (err) {
            if (controller.signal.aborted) break;
            console.warn('Placing by meaning failed; the lines stay as they were:', err);
            if (window.kind === 'collapsed') {
              unspread += 1;
              rows = rows.map((row, i) => (i === window.cues.find((c) => map.texts[c].trim()) ? { ...row, flag: 'collapsed' } : row));
              setDraft(rows);
            } else failed += 1;
          }
        }
      } finally {
        abortRef.current = null;
        setProgress(null);
      }
      if (controller.signal.aborted) notes.push('Stopped: lines not yet placed by meaning are left as they were.');
      else {
        const problems = [
          failed &&
            `${failed} ${failed === 1 ? 'line' : 'lines'} that run over several cues could not be placed by meaning, so they are split by length (marked Estimated).`,
          unspread &&
            `${unspread} ${unspread === 1 ? 'passage' : 'passages'} that sat in one cue could not be spread by meaning, so ${unspread === 1 ? 'it was' : 'they were'} left as in your file (marked Not spread).`,
        ].filter(Boolean);
        if (problems.length) setErrorMsg(problems.join(' '));
      }
    }
    const flagged = rows.filter(needsCheck).length;
    notes.push(
      flagged
        ? `${flagged} ${flagged === 1 ? 'cue needs' : 'cues need'} a look. Use "Only cues to check" to go through them.`
        : 'Every line found its cue.'
    );
    setNotice(notes.join(' '));
  };

  /*
    Passages still sitting in one cue after the match, beside cues with English
    but no line: the same rule as Review's "cues hold other cues' words".
  */
  const stuck = useMemo(
    () => (hasAligned && draft.length === segments.length ? stuckPassages(segments, draft.map((row) => row.targetText)) : []),
    [hasAligned, draft, segments]
  );
  const stuckEmpty = stuck.reduce((sum, run) => sum + (run.to - run.from - 1), 0);

  /**
   * Spreads each stuck passage over its cues by meaning, one after another, as
   * Review's Spread does. A passage it can mostly only guess stays where it
   * is, marked Not spread. Words are never changed; Stop keeps what was done.
   */
  const spreadStuckPassages = async () => {
    const runs = stuck;
    if (!runs.length || isAligning) return;
    const controller = new AbortController();
    abortRef.current = controller;
    let rows = draft;
    let spread = 0;
    let left = 0;
    try {
      for (const [k, run] of runs.entries()) {
        if (controller.signal.aborted) break;
        setProgress({ done: k, total: runs.length, message: `Spreading passages that sat in one cue (${k + 1} of ${runs.length})` });
        const text = rows[run.cue].targetText.trim();
        const range = Array.from({ length: run.to - run.from }, (_, j) => run.from + j);
        const markLeft = () => {
          left += 1;
          rows = rows.map((row, i) => (i === run.cue ? { ...row, flag: 'collapsed' as const } : row));
        };
        try {
          const { cues } = await alignCustomScriptWithGemini(
            range.map((i) => segments[i]),
            text,
            targetLanguage,
            { signal: controller.signal, coverage: { firstCue: 1, lastCue: range.length } }
          );
          const speech = range.map((i, j) => (rows[i].englishText.trim() ? j : -1)).filter((j) => j >= 0);
          if (!cues.length || speech.filter((j) => cues[j]?.estimated).length > speech.length / 2) {
            markLeft();
          } else {
            rows = rows.map((row, i) => {
              const at = i - run.from;
              if (at < 0 || at >= range.length) return row;
              const cue = cues[at];
              return {
                ...row,
                targetText: cue.targetText,
                fit: cue.fit,
                estimated: cue.estimated,
                flag: row.flag === 'zero-length' ? row.flag : cue.flag,
              };
            });
            spread += 1;
          }
        } catch (err) {
          if (controller.signal.aborted) break;
          console.warn('Spreading by meaning failed; the passage stays where it was:', err);
          markLeft();
        }
        setDraft(rows);
      }
    } finally {
      abortRef.current = null;
      setProgress(null);
    }
    const parts = [
      spread && `${spread} ${spread === 1 ? 'passage that sat' : 'passages that sat'} in one cue ${spread === 1 ? 'was' : 'were'} spread over the cues ${spread === 1 ? 'it says' : 'they say'}.`,
      left && `${left} could not be spread by meaning, so ${left === 1 ? 'it stays' : 'they stay'} in one cue (marked Not spread).`,
      controller.signal.aborted && 'Stopped: passages not yet spread are left as they were.',
    ].filter(Boolean);
    if (parts.length) setNotice((before) => [before, ...parts].filter(Boolean).join(' '));
    // What is still stuck after this was tried once: Review's Spread all can try again.
    setLeaveStuck(true);
  };

  // A paste into the box, or an opened file, only picks the split: nothing is
  // matched until the button is pressed. One line or block per cue goes line by line.
  useEffect(() => {
    if (!pastePending.current) return;
    pastePending.current = false;
    const count = exportLines ?? cleaned.subtitleBlocks ?? (timed ? null : plainLines);
    if (count !== null && count > 1 && count === segments.length) setStrategy('line');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pastedText, opened]);

  const openFile = async (file: File) => {
    try {
      const text = await file.text();
      const script = readDhvaniScript(text);
      if (script) {
        pastePending.current = true;
        setOpened({ name: file.name, script });
        resetFit();
      } else if (/\.json$/i.test(file.name)) {
        setErrorMsg(`${file.name} is not a script Dhvani saved.`);
      } else {
        setOpened(null);
        acceptPaste(text);
      }
    } catch {
      setErrorMsg(`${file.name} could not be read.`);
    }
  };

  const acceptPaste = (text: string) => {
    pastePending.current = true;
    setPastedText(text);
    resetFit();
  };

  // A paste or file handed in from outside fills the box once, after the open reset above.
  const handedIn = useRef<number | null>(null);
  useEffect(() => {
    if (!isOpen) {
      handedIn.current = null;
      return;
    }
    if (!incoming || handedIn.current === incoming.n) return;
    handedIn.current = incoming.n;
    if (incoming.file) void openFile(incoming.file);
    else if (incoming.text?.trim()) {
      setOpened(null);
      acceptPaste(incoming.text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, incoming]);

  const updateTexts = (texts: string[], touched: number[]) =>
    setDraft((rows) =>
      rows.map((row, i) =>
        // A cue edited by hand counts as checked.
        touched.includes(i)
          ? { ...row, targetText: texts[i], fit: undefined, estimated: false, flag: row.flag === 'zero-length' ? row.flag : undefined }
          : { ...row, targetText: texts[i] }
      )
    );

  const moveWord = (index: number, direction: 'next' | 'previous') => {
    const texts = draft.map((r) => r.targetText);
    updateTexts(shiftWord(texts, index, direction), [index, direction === 'next' ? index + 1 : index - 1]);
  };

  const handleApply = () => {
    if (draft.length === 0) return;
    onApplyAlignedScript(draft.map((row) => ({ id: row.id, textTarget: row.targetText.trim() })));
    onClose();
  };

  const requestClose = () => {
    if (isAligning) cancelAlign();
    else onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const visible = draft.map((row, index) => ({ row, index })).filter(({ row }) => !onlyToCheck || needsCheck(row));
  // A 2-hour project has thousands of cues: only those in view are drawn, so typing in one doesn't redraw them all.
  // The window's body scrolls them (the list grows with its cues).
  const rowsRef = useRef<HTMLDivElement>(null);
  const reviewRef = useRef<HTMLElement>(null);
  const rows = useWindowRows({
    scroller: rowsRef,
    count: isOpen ? visible.length : 0,
    estimate: () => 76,
    keyOf: (p) => String(visible[p].row.id),
    data: visible.length,
    gap: 6,
  });

  useEffect(() => {
    if (isOpen && hasAligned) reviewRef.current?.scrollIntoView({ block: 'start' });
  }, [isOpen, hasAligned]);

  if (!isOpen) return null;

  const filled = draft.filter((d) => d.targetText.trim()).length;
  const fast = draft.filter((d) => d.targetText.trim() && d.targetText.length / d.duration > FAST_CPS).length;
  const toCheck = hasAligned ? draft.filter(needsCheck).length : 0;
  const whole = hasAligned && fittedScript !== null && holdsWholeScript(draft.map((d) => d.targetText), fittedScript);
  const step = !cleaned.text ? 1 : hasAligned ? 3 : 2;
  const percent = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center sm:p-6 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={(e) => e.target === e.currentTarget && !isAligning && onClose()}
    >
      <PageScrollLock />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="align-title"
        className="flex h-dvh w-full max-w-[76rem] min-w-0 flex-col overflow-hidden border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl sm:h-[min(49rem,calc(100dvh-3rem))] sm:rounded-[18px]"
      >
        <div className="flex shrink-0 items-center gap-3.5 border-b border-edge px-4 py-3 sm:px-6 sm:py-4">
          <div className="w-[38px] h-[38px] rounded-[10px] bg-slate-100 text-slate-950 flex items-center justify-center shrink-0" aria-hidden="true">
            <ClipboardPaste className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="align-title" className="text-lg font-semibold text-slate-100 leading-tight">
              Paste your own script
            </h2>
            <p className="text-[12.5px] text-slate-400 mt-0.5">
              Match your {targetLanguage} script to the original cues, then check each line before applying it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isAligning}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0 cursor-default"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Where you are */}
        <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-edge bg-slate-950/40 px-4 py-2.5 sm:px-6" aria-hidden="true">
          {['Paste', 'Match to the English', 'Check the fit'].map((label, i) => {
            const n = i + 1;
            const done = n < step;
            const on = n === step;
            return (
              <span
                key={label}
                className={`flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full text-[12.5px] ${on ? 'bg-slate-900 text-slate-100 shadow-sm' : 'text-slate-400'}`}
              >
                <span
                  className={`w-[19px] h-[19px] rounded-full flex items-center justify-center font-mono text-[10.5px] border ${
                    done ? 'bg-emerald-500/15 border-transparent text-emerald-300' : on ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-700'
                  }`}
                >
                  {done ? <Check className="w-3 h-3" /> : n}
                </span>
                {label}
              </span>
            );
          })}
        </div>

        {/* The cue list and its windowing use the same scroll container. */}
        <div ref={rowsRef} className="custom-scrollbar grid min-h-0 flex-1 auto-rows-max overflow-y-auto overscroll-contain [scrollbar-gutter:stable] lg:grid-cols-[20.5rem_minmax(0,1fr)]">
          {/* Paste and choose */}
          <div className="flex min-w-0 flex-col gap-3.5 border-b border-edge px-5 py-4 lg:border-r lg:border-b-0">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 min-h-[20px]">
                <label htmlFor="align-paste" className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">
                  Your script
                </label>
                {(pastedText || opened) && !isAligning && (
                  <button
                    type="button"
                    onClick={() => {
                      setPastedText('');
                      setOpened(null);
                      resetFit();
                    }}
                    className="text-[11.5px] text-slate-400 hover:text-slate-200 cursor-default"
                  >
                    Clear
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.txt,.srt,.vtt,application/json,text/plain"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void openFile(file);
                }}
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isAligning}
                  onClick={() => fileInputRef.current?.click()}
                  title="Open a script file saved with Save script, or a .txt or .srt script"
                  className="h-9 px-3 flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-slate-700 bg-slate-950/60 hover:bg-slate-800 hover:border-slate-600 text-[12.5px] font-medium text-slate-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  Open file
                </button>
                <button
                  type="button"
                  disabled={isAligning}
                  onClick={async () => {
                    try {
                      const text = await navigator.clipboard.readText();
                      if (text.trim()) {
                        setOpened(null);
                        acceptPaste(text);
                      } else setErrorMsg('The clipboard is empty.');
                    } catch {
                      setErrorMsg('The clipboard could not be read here. Paste into the box with Ctrl+V instead.');
                    }
                  }}
                  title="Paste from the clipboard"
                  className="h-9 px-3 flex items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-slate-700 bg-slate-950/60 hover:bg-slate-800 hover:border-slate-600 text-[12.5px] font-medium text-slate-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  Paste
                </button>
              </div>
            </div>
            {opened ? (
              <div className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-700 bg-slate-950/60">
                <FileText className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-slate-100 truncate" title={opened.name}>
                    {opened.name}
                  </span>
                  <span className="block text-[11.5px] text-slate-400">
                    {opened.script.kind === 'cues'
                      ? `${opened.script.file.cues.length} lines with their times${opened.script.file.targetLanguage ? ` · ${opened.script.file.targetLanguage}` : ''}`
                      : `${opened.script.lines.length} lines`}
                  </span>
                </span>
              </div>
            ) : (
            <PhoneticTextarea
              id="align-paste"
              dir="auto"
              language={targetLanguage}
              value={pastedText}
              readOnly={isAligning}
              onPaste={() => {
                pastePending.current = true;
              }}
              onChange={(text) => {
                setPastedText(text);
                resetFit();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && cleaned.text && !isAligning) {
                  e.preventDefault();
                  void fit();
                }
              }}
              placeholder={`Paste your ${targetLanguage} script: paragraphs, one line per cue, or an .srt file. Then press the button below to match it to the English.`}
              rows={7}
              className="w-full min-h-[10.5rem] resize-y bg-slate-950/60 border border-slate-700 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 rounded-xl px-3 py-2.5 text-start text-[14px] leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none read-only:opacity-70"
            />
            )}
            {cleaned.text && (
              <span className="text-[11.5px] text-slate-500 tabular-nums">
                {countWords(cleaned.text).toLocaleString()} words · {cleaned.text.split('\n').filter((l) => l.trim()).length} lines
                {cleaned.subtitleBlocks !== null && ' · subtitle file'}
                {dhvani && ' · Dhvani script'}
              </span>
            )}

            {timed && !timedMismatch ? (
              <p className="flex items-start gap-2 p-2.5 rounded-[11px] border border-edge text-[11.5px] text-slate-300">
                <Info className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" />
                <span>
                  This script keeps each line's time, so each line goes to the cue at that time. A line that runs over several cues here is split
                  between them by meaning.
                </span>
              </p>
            ) : (
            <>
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">How to split it</span>
            <div role="radiogroup" aria-label="How to split" className="flex flex-col gap-1.5">
              {WAYS.map((w) => {
                const on = strategy === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={isAligning}
                    onClick={() => {
                      setStrategy(w.id);
                      resetFit();
                    }}
                    className={`flex items-start gap-2.5 p-2.5 rounded-[11px] border text-left transition-colors cursor-default disabled:cursor-not-allowed disabled:opacity-60 ${
                      on ? 'border-indigo-500 ring-4 ring-indigo-500/10' : 'border-edge hover:bg-slate-800/40'
                    }`}
                  >
                    <span className={`w-[15px] h-[15px] mt-0.5 rounded-full border-[1.5px] flex items-center justify-center shrink-0 ${on ? 'border-indigo-400' : 'border-slate-600'}`}>
                      {on && <span className="w-[7px] h-[7px] rounded-full bg-indigo-400" />}
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-100">
                        {w.title}
                        {w.tag && <span className="text-[10.5px] font-semibold px-1.5 py-px rounded-full bg-indigo-500/15 text-indigo-300">{w.tag}</span>}
                      </span>
                      <span className="block text-[11.5px] text-slate-400 mt-0.5">{w.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            </>
            )}
          </div>

          <section ref={reviewRef} aria-labelledby="align-review-title" className="@container min-w-0 bg-slate-950/40">
            <div className="bg-slate-900 px-3 pt-4 pb-2 sm:px-4 lg:sticky lg:top-0 lg:z-10">
              <h3 id="align-review-title" className="mb-2 text-sm font-semibold text-slate-100">Review cues</h3>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400" aria-live="polite">
                {hasAligned ? (
                  <>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${filled === segments.length ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                      {filled} of {segments.length} cues filled
                    </span>
                    {toCheck > 0 && <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300">{toCheck} to check</span>}
                    {fast > 0 && <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-300">{fast} read too fast</span>}
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${whole ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-300'}`}
                      title={whole ? 'Read in order, the cues hold your script word for word.' : 'You have edited the words, so the cues no longer hold your paste word for word.'}
                    >
                      {whole ? 'Every word placed' : 'Words edited'}
                    </span>
                    {(toCheck > 0 || onlyToCheck) && (
                      <label className="ml-auto flex items-center gap-1.5 cursor-default select-none text-slate-300">
                        <input
                          type="checkbox"
                          checked={onlyToCheck}
                          onChange={(e) => setOnlyToCheck(e.target.checked)}
                          className="accent-indigo-500"
                        />
                        Only cues to check
                      </label>
                    )}
                  </>
                ) : (
                  <span>Current cue text. Match your script to preview the result here.</span>
                )}
              </div>
            </div>

            <div className="flex min-h-[16rem] flex-col gap-1.5 px-3 pb-4 sm:px-4">
              {errorMsg && hasAligned && (
                <p className="flex items-start gap-1.5 text-xs text-amber-300" role="alert">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" /> {errorMsg}
                </p>
              )}
              {notice && !isAligning && (
                <p className="flex items-start gap-1.5 text-xs text-slate-300" role="status">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-px text-slate-400" /> {notice}
                </p>
              )}
              {coverage && !isAligning && (
                <CoverageRange key={`${coverage.firstCue}-${coverage.lastCue}`} coverage={coverage} cueCount={segments.length} onApply={(range) => void fit(range)} />
              )}
              <div className={`${CUE_GRID} hidden border border-transparent py-1.5 text-[11px] font-medium text-slate-400 @xl:grid`}>
                <span>Cue</span>
                <span className="px-2.5">Original</span>
                <span className="min-w-0 truncate px-2.5" title={`${targetLanguage} script`}>{targetLanguage} script</span>
                <span className="text-right">Status</span>
              </div>
              {onlyToCheck && visible.length === 0 && (
                <p className="text-[12.5px] text-slate-400 p-3">All checked. Nothing else needs a look.</p>
              )}
              <div ref={rows.spacerRef} aria-hidden="true" className="shrink-0" style={{ height: rows.padTop }} />
              {visible.slice(rows.start, rows.end).map(({ row: item, index }, k) => {
                const cps = item.duration > 0 ? item.targetText.length / item.duration : 0;
                const tooFast = Boolean(item.targetText.trim()) && cps > FAST_CPS;
                const flag = hasAligned
                  ? item.estimated
                    ? { label: 'Estimated', tone: 'amber', hint: "The AI's answer for this cue couldn't be used, so it was placed by length. Check where it starts and ends." }
                    : item.flag === 'zero-length'
                      ? { label: 'Zero length', tone: 'amber', hint: 'This cue has no length in the timeline. Its line is kept; fix its timing before dubbing.' }
                    : item.flag === 'ran-out'
                      ? { label: 'Script ended', tone: 'rose', hint: 'Your script ended before this cue. If it does say this English, an earlier cue holds those words.' }
                    : item.flag === 'overrun'
                      ? { label: 'Check placement', tone: 'amber', hint: 'This part of your script took more than its English share. Check that these words are not from later cues.' }
                    : item.flag === 'collapsed'
                      ? { label: 'Not spread', tone: 'amber', hint: 'This passage seems to say the empty cues next to it too, but it could not be spread by meaning. Move its words by hand.' }
                    : item.flag === 'missing'
                      ? { label: 'Not in script', tone: 'rose', hint: 'Your script has nothing for this English, so the cue was left empty rather than filled.' }
                    : item.fit === 'none'
                      ? { label: 'No match', tone: 'rose', hint: 'Nothing in your script seemed to say this English.' }
                      : item.fit === 'partial'
                        ? { label: 'Check', tone: 'amber', hint: "Part of the meaning may be missing, added, or in the cue next to it." }
                        : null
                  : null;
                return (
                  <div
                    key={item.id}
                    ref={rows.rowRef(rows.start + k)}
                    className={`${CUE_GRID} grid gap-y-1.5 rounded-[10px] border bg-slate-900 py-2.5 ${
                      flag?.tone === 'rose' || tooFast ? 'border-rose-500/40' : flag ? 'border-amber-500/40' : 'border-edge'
                    }`}
                  >
                    <span className="col-start-1 row-start-1 pt-1 font-mono text-[11px] text-slate-400 tabular-nums @xl:pt-2">{String(index + 1).padStart(2, '0')}</span>
                    <p dir="auto" className="col-start-2 row-start-2 min-w-0 whitespace-pre-wrap px-2.5 py-1.5 text-start text-[13px] leading-relaxed text-slate-300 [overflow-wrap:anywhere] @xl:row-start-1">
                      {item.englishText || <span className="italic text-slate-500">No original text</span>}
                    </p>
                    <div className="col-start-2 row-start-3 flex min-w-0 items-start gap-1.5 @xl:col-start-3 @xl:row-start-1">
                      <PhoneticTextarea
                        language={targetLanguage}
                        dir="auto"
                        value={item.targetText}
                        onChange={(text) => {
                          const texts = draft.map((r) => r.targetText);
                          texts[index] = text;
                          updateTexts(texts, [index]);
                        }}
                        rows={2}
                        aria-label={`${targetLanguage} for cue ${index + 1}`}
                        placeholder="Empty"
                        className="min-h-14 max-h-48 min-w-0 flex-1 resize-none rounded-lg border border-edge bg-slate-950/50 px-2.5 py-1.5 text-start text-[14px] leading-relaxed text-slate-100 placeholder-slate-500 hover:border-slate-600 focus:border-indigo-500 focus:outline-none [field-sizing:content]"
                      />
                      <div className="flex shrink-0 flex-col gap-1 pt-1">
                        <button
                          type="button"
                          onClick={() => moveWord(index, 'previous')}
                          disabled={index === 0 || !item.targetText.trim()}
                          className={MOVE_WORD_BUTTON}
                          title="Move the first word to the cue before"
                          aria-label={`Move the first word of cue ${index + 1} to the cue before`}
                        >
                          <ArrowUp className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveWord(index, 'next')}
                          disabled={index === draft.length - 1 || !item.targetText.trim()}
                          className={MOVE_WORD_BUTTON}
                          title="Move the last word to the next cue"
                          aria-label={`Move the last word of cue ${index + 1} to the next cue`}
                        >
                          <ArrowDown className="size-3" />
                        </button>
                      </div>
                    </div>
                    <span className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-1 @xl:col-start-4 @xl:flex-col @xl:items-end @xl:pt-1.5">
                      {flag && (
                        <span
                          title={flag.hint}
                          className={`font-mono text-[10.5px] px-2 py-0.5 rounded-full whitespace-nowrap cursor-help ${
                            flag.tone === 'rose' ? 'bg-rose-500/15 text-rose-300' : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {flag.label}
                        </span>
                      )}
                      {item.targetText.trim() ? (
                        (tooFast || !flag) && (
                          <span className={`font-mono text-[10.5px] px-2 py-0.5 rounded-full whitespace-nowrap ${tooFast ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
                            {tooFast ? 'Too fast' : 'OK'}
                          </span>
                        )
                      ) : (
                        !flag && <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full border border-slate-700 text-slate-500">empty</span>
                      )}
                    </span>
                    {flag && (
                      <span className={`col-start-2 row-start-4 px-2.5 text-[11px] @xl:hidden ${flag.tone === 'rose' ? 'text-rose-300' : 'text-amber-300'}`}>
                        {flag.hint}
                      </span>
                    )}
                  </div>
                );
              })}
              <div aria-hidden="true" className="shrink-0" style={{ height: rows.padBottom }} />
            </div>
          </section>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-edge px-4 py-3 sm:px-6">
          {isAligning ? (
            <div className="w-full min-w-0 space-y-1.5 sm:w-auto sm:flex-1" role="status">
              <div className="flex items-center gap-2 text-[12.5px] text-slate-200">
                <RefreshCw className="size-3.5 shrink-0 animate-spin" />
                <span className="min-w-0 flex-1 truncate">{progress?.message || 'Matching'}…</span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">{percent}%</span>
              </div>
              <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full bg-indigo-500 transition-[width] duration-500" style={{ width: `${Math.max(4, percent)}%` }} />
              </div>
            </div>
          ) : errorMsg && !hasAligned ? (
            // Here, beside the button that was pressed: over the choices it pushed them down.
            <p className="w-full min-w-0 flex items-start gap-1.5 text-xs text-amber-300 sm:w-auto sm:flex-1" role="alert">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" /> {errorMsg}
            </p>
          ) : stuck.length > 0 && !leaveStuck ? (
            // Here, not over the rows: it is worked out again at every word moved, and the arrows being pressed must stay put.
            <div className="w-full min-w-0 flex items-center gap-2 text-xs text-amber-300 sm:w-auto sm:flex-1" role="status">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="min-w-0 truncate" title={`Cues ${stuck.map((run) => run.cue + 1).join(', ')}`}>
                {stuck.length === 1
                  ? `A passage still sits in one cue (cue ${stuck[0].cue + 1}), with ${stuckEmpty} empty ${stuckEmpty === 1 ? 'cue' : 'cues'} next to it.`
                  : `${stuck.length} passages still sit in one cue each (cues ${stuck.map((run) => run.cue + 1).join(', ')}), with ${stuckEmpty} empty cues next to them.`}
              </span>
              <button
                type="button"
                onClick={() => void spreadStuckPassages()}
                title="Place each passage over the cues it says, by meaning, each cue the words of its English. No word changes; one that can only be guessed stays as it is."
                className="h-7 shrink-0 px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-[12px] font-semibold text-white cursor-default"
              >
                <Rows3 className="w-3.5 h-3.5" />
                Spread {stuck.length === 1 ? 'it' : 'them'}
              </button>
              <button
                type="button"
                onClick={() => setLeaveStuck(true)}
                title="Keep them as they are. Review still shows them, with Spread all."
                className="h-7 shrink-0 px-2.5 rounded-lg border border-slate-600 text-[12px] font-medium text-slate-300 hover:bg-slate-700 hover:text-white cursor-default"
              >
                Leave
              </button>
            </div>
          ) : (
            <span className="w-full min-w-0 text-[11.5px] text-slate-400 sm:w-auto sm:flex-1">
              Applying updates the {targetLanguage} script in all {segments.length} cues. You can undo it.
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={isAligning}
            className="hidden h-[38px] rounded-[10px] border border-edge bg-slate-950/60 px-3.5 text-[13px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 sm:block"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={isAligning ? cancelAlign : () => void fit()}
            disabled={!isAligning && !cleaned.text}
            className="h-[38px] rounded-[10px] border border-indigo-500/40 bg-indigo-500/15 px-3.5 text-[13px] font-semibold text-indigo-100 hover:bg-indigo-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <StableLabel at={isAligning ? 1 : hasAligned ? 2 : 0}>
              {[timed && !timedMismatch ? 'Place by time' : strategy === 'ai' ? 'Match script' : 'Split into cues', 'Stop', 'Rematch script']}
            </StableLabel>
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!hasAligned || filled === 0 || isAligning}
            className="h-[38px] px-4 rounded-[10px] bg-indigo-600 hover:bg-indigo-500 text-white text-[13px] font-semibold disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed cursor-default"
          >
            Use this script
          </button>
        </div>
      </section>
    </div>
  );
};
