import { driftForAi } from './agentSync.ts';
import { apiGet, apiJson } from './apiClient.ts';
import type { AudioSegment, BatchJob, ScriptFinding } from '../types';
import type { QaReport } from './qaService.ts';
import type { GlossaryTerm } from './glossaryService.ts';
import { expressionLineKey, handTagsOf, heardOf, lineText, PERFORMANCE_TAGS, wordsOf, type ExpressionTags } from './expressionTags.ts';
import { firstWordAt, takeFit, takesOf } from './syncTakes.ts';
import { speakerChangedLines } from './speakerChange.ts';
import { hasEdits, measureEdits } from './syncEditModel.ts';
import type { AutoFixOutcome } from './autoDirector.ts';
import { BASE_LABELS, startReviewHistory } from './reviewHistory.ts';

/**
 * AI apps working inside this window (Mock A + C, 2026-12-14). The MCP server
 * asks the backend (server/lib/appBridge.js), and this window takes each call
 * as a command, does it with the app's own code and answers. These are the
 * plain parts: what a project and its lines look like to the AI app, a set of
 * line edits applied to the cues, how far the user lets AI apps go, and the
 * loop that takes the commands.
 */

/** How far AI apps may go in this window: nothing, look only, or change projects (each change undoable). */
export type AiAccess = 'off' | 'read' | 'edit';

const ACCESS_KEY = 'dhvani.aiAppAccess';
export const ACCESS_CHANGED_EVENT = 'dhvani:ai-access-changed';

export const loadAiAccess = (): AiAccess => {
  try {
    const value = localStorage.getItem(ACCESS_KEY);
    if (value === 'off' || value === 'read' || value === 'edit') return value;
  } catch {}
  return 'edit';
};

export const saveAiAccess = (access: AiAccess) => {
  try {
    localStorage.setItem(ACCESS_KEY, access);
  } catch {}
  window.dispatchEvent(new CustomEvent(ACCESS_CHANGED_EVENT, { detail: access }));
};

/** Tools that change a project or add one; the rest only look. */
export const CHANGING_TOOLS = new Set([
  'edit_lines', 'import_media', 'new_project', 'transcribe', 'open_project', 'set_voices', 'mark_pauses', 'check_script', 'paste_script', 'dub_sync',
  'retake_lines', 'add_music', 'add_video', 'set_caption_style', 'add_text', 'kinetic_text', 'remove_text', 'edit_video_timeline', 'add_media', 'add_clip', 'v1_cut', 'video_tracks', 'lead_in', 'edit_only', 'cut_effects', 'generate_clip', 'audio_levels', 'export_davinci', 'make_smaller', 'export_project', 'export_video', 'export_srt',
  'undo', 'translate', 'glossary_add', 'glossary_remove', 'set_line_tags', 'use_take', 'auto_fix', 'auto_retake',
  'fill_clip', 'reverse_clip', 'say_it', 'export_transcript', 'import_link', 'rename_project',
]);

/*
 * An MP4 an AI app asked for is made by the Video edit page's own Export
 * window (it has the captions, trim and size worked out); its answer comes
 * back here by the ask's id.
 */
const exportWaiters = new Map<string, { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: number }>();
const EXPORT_WAIT_MS = 3 * 60 * 60 * 1000;

export const waitAiExport = (requestId: string): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      exportWaiters.delete(requestId);
      reject(new Error('The MP4 export did not finish.'));
    }, EXPORT_WAIT_MS);
    exportWaiters.set(requestId, { resolve, reject, timer });
  });

export const settleAiExport = (requestId: string, outcome: { result?: unknown; error?: string }) => {
  const waiter = exportWaiters.get(requestId);
  if (!waiter) return;
  exportWaiters.delete(requestId);
  window.clearTimeout(waiter.timer);
  if (outcome.error) waiter.reject(new Error(outcome.error));
  else waiter.resolve(outcome.result ?? null);
};

/** What these tools' actions only read; every other action changes something. */
const READING: Record<string, string[]> = {
  v1_pieces: [], clip_takes: [], render_in_place: [], timelines: [], script_cuts: [], story: [], my_style: [], memory: [], formats: ['look'], effects: ['try'], my_animations: ['list'], voice_changer: [], archive: [],
  learned: ['check'],
  reactions: [],
  clickup: ['tasks', 'task', 'comments', 'time'],
};

/** Tools that only look unless asked for a change: the change is in `change`, or an action other than reading. */
const changesWith = (tool: string, args: Record<string, unknown>): boolean => {
  if (tool === 'track_clips') return Array.isArray(args.add) || Array.isArray(args.changes);
  if (tool === 'clips' || tool === 'looks' || tool === 'dub_lines' || tool === 'markers') return args.change !== undefined && args.change !== null;
  if (tool === 'screen_text' || tool === 'captions') return (args.action !== undefined && args.action !== 'read') || args.linked !== undefined;
  if (tool in READING) return args.action !== undefined && args.action !== 'read' && !READING[tool].includes(String(args.action));
  if (tool === 'sync_settings') return Boolean(args.set);
  if (tool === 'tune_sync' || tool === 'balance_lines') return args.apply === true || args.refresh === true;
  if (tool === 'v1_effects') return Boolean(args.set) || args.clear === true;
  if (tool === 'sound') return Boolean(args.set);
  if (tool === 'grammar') return Array.isArray(args.fixes);
  if (tool === 'caption_looks') return args.action !== undefined && args.action !== 'list';
  if (tool === 'edit_text') return Object.keys((args.change as object) ?? {}).length > 0;
  if (tool === 'copy_animation') return args.action === 'look' || args.action === 'copy';
  return false;
};

/** Whether this call changes a project (or adds one); the rest only look, and are not listed as work. */
export const changesProject = (tool: string, args: Record<string, unknown> = {}): boolean => CHANGING_TOOLS.has(tool) || changesWith(tool, args);

/** Why this access refuses the tool, or null when it may run. */
export const accessRefusal = (access: AiAccess, tool: string, args: Record<string, unknown> = {}): string | null => {
  if (access === 'off') return 'AI apps are turned off in Dhvani (Tools → Use from AI apps). Ask the user to allow them there.';
  if (access === 'read' && changesProject(tool, args)) {
    return 'Dhvani lets AI apps only look at projects (Tools → Use from AI apps → Look only). Ask the user to allow changes there.';
  }
  return null;
};

const dubText = (seg: AudioSegment) => seg.textTarget ?? seg.targetText ?? '';
const round = (seconds: number) => Math.round(seconds * 100) / 100;

/** A project as an AI app sees it in a list. */
export const projectSummary = (job: BatchJob, { open = false, transcribing = null as string | null } = {}) => {
  const segments = job.segments || [];
  const name = job.name || job.file?.name || 'Untitled';
  return {
    projectId: job.id,
    name,
    file: job.file?.name ?? null,
    open,
    dubLanguage: job.language || null,
    sourceLanguage: job.sourceLanguage || job.detectedLanguage || null,
    lines: segments.length,
    hasTranscript: segments.some((s) => (s.textSource || '').trim()),
    hasDub: Boolean(job.syncBank || job.syncedBlob),
    speakers: [...new Set(segments.map((s) => s.speaker).filter(Boolean))],
    transcribing: transcribing !== null,
    ...(transcribing ? { transcribeStatus: transcribing } : {}),
    updatedAt: new Date(job.updatedAt || job.createdAt || 0).toISOString(),
  };
};

export const MAX_LINES_READ = 400;

/** Lines `from`..`to` (1-based, both kept) of a project, as the AI app reads them. */
export const linesOf = (job: BatchJob, from = 1, to?: number) => {
  const segments = job.segments || [];
  const first = Math.max(1, Math.floor(from) || 1);
  const last = Math.min(segments.length, to ? Math.floor(to) : first + MAX_LINES_READ - 1, first + MAX_LINES_READ - 1);
  const lines = segments.slice(first - 1, last).map((seg, i) => ({
    line: first + i,
    start: round(seg.startTime),
    end: round(seg.endTime),
    speaker: seg.speaker || null,
    original: seg.textSource || '',
    dub: dubText(seg),
  }));
  return { projectId: job.id, total: segments.length, from: first, to: first + lines.length - 1, lines };
};

export interface LineEdit {
  line: number;
  text?: string;
  speaker?: string;
}

export interface LineChange {
  line: number;
  id: string;
  before: string;
  after: string;
  speakerBefore?: string;
  speakerAfter?: string;
}

/**
 * The cues with the edits made. A line the user is typing in (`busyIds`) is
 * left alone, as is an edit with a line that is not there or nothing to change.
 * Nothing else about a cue moves: its times, words and source stay.
 */
export const applyLineEdits = (segments: AudioSegment[], edits: LineEdit[], busyIds: Set<string> = new Set()) => {
  const next = segments.slice();
  const changes: LineChange[] = [];
  const skipped: { line: number; reason: string }[] = [];
  const seen = new Set<number>();
  for (const edit of Array.isArray(edits) ? edits : []) {
    const line = Number(edit?.line);
    if (!Number.isInteger(line) || line < 1 || line > segments.length) {
      skipped.push({ line, reason: `There is no line ${edit?.line}; the project has ${segments.length}.` });
      continue;
    }
    if (seen.has(line)) {
      skipped.push({ line, reason: 'Given twice; the first was used.' });
      continue;
    }
    seen.add(line);
    const seg = next[line - 1];
    const id = String(seg.id);
    if (busyIds.has(id)) {
      skipped.push({ line, reason: 'The user is typing in this line; it was left alone. Ask again later.' });
      continue;
    }
    const text = typeof edit.text === 'string' ? edit.text.replace(/\s+/g, ' ').trim() : undefined;
    const speaker = typeof edit.speaker === 'string' ? edit.speaker.trim() : undefined;
    if (text === '') {
      skipped.push({ line, reason: 'Empty text; a line is not emptied.' });
      continue;
    }
    const before = dubText(seg);
    const textChanges = text !== undefined && text !== before;
    const speakerChanges = Boolean(speaker) && speaker !== seg.speaker;
    if (!textChanges && !speakerChanges) {
      skipped.push({ line, reason: 'Already says that.' });
      continue;
    }
    next[line - 1] = {
      ...seg,
      ...(textChanges ? { textTarget: text, targetText: text } : {}),
      ...(speakerChanges ? { speaker } : {}),
    };
    changes.push({
      line,
      id,
      before,
      after: textChanges ? (text as string) : before,
      ...(speakerChanges ? { speakerBefore: seg.speaker, speakerAfter: speaker } : {}),
    });
  }
  return { segments: next, changes, skipped };
};

/**
 * What else changes when an AI app writes the first dub words of a project
 * still waiting for its script: the lines are the user's own script now, as a
 * pasted one is, so Review opens on them and Dub & sync runs. Lines not
 * written yet stay empty, as a pasted script leaves them. Null when the
 * project is not waiting, or only speakers changed.
 */
export const scriptFromLineEdits = (job: Pick<BatchJob, 'targetSource'>, segments: AudioSegment[], changes: LineChange[]): Partial<BatchJob> | null =>
  job.targetSource === 'pending' && changes.some((change) => change.before !== change.after)
    ? {
        targetSource: 'custom',
        translationWarning: null,
        untranslatedCueIds: null,
        translatedSrt: '',
        reviewHistory: startReviewHistory(segments, BASE_LABELS.script),
      }
    : null;

/** The lines (from 1) that have original words but no dub words. */
export const linesWithoutDub = (segments: AudioSegment[]) => segments.flatMap((seg, i) => ((seg.textSource || '').trim() && !dubText(seg).trim() ? [i + 1] : []));

/* ------------------------------------------------- self-review reports -- */

/** The QA report as an AI app reads it: rules, then findings by line, at most `limit`. */
/** Line number → its new words, for a fix on several lines. */
const fixLines = (job: BatchJob, lines: { id: string; text: string }[]) => {
  const lineOf = new Map((job.segments || []).map((seg, i) => [String(seg.id), i + 1]));
  return lines.map((l) => ({ line: lineOf.get(l.id), text: l.text }));
};

/** What to tell an AI app about lines nobody has read against the original, or null when all were. */
export const uncheckedNote = (count: number): string | null =>
  count > 0
    ? `${count} line(s) have not been checked for meaning: whether they say what the original says, and sound natural, is not known. dhvani_app_check_script reads them (text model cost: ask the user first).`
    : null;

/** What Check meaning & flow has open on a project, by line number, for an AI app. */
export const scriptCheckForAi = (job: BatchJob, findings: ScriptFinding[], unchecked: number, limit = 200) => {
  const lineOf = new Map((job.segments || []).map((seg, i) => [String(seg.id), i + 1]));
  return {
    found: findings.length,
    findings: findings.slice(0, limit).map((f) => {
      const changed = f.lines.filter((l) => l.after !== undefined && l.after !== l.before);
      return {
        lines: f.lines.map((l) => lineOf.get(l.id)),
        problems: f.problems,
        ...(f.says && { saysNow: f.says }),
        ...(changed.length ? { fix: changed.map((l) => ({ line: lineOf.get(l.id), text: l.after })) } : { fix: null }),
      };
    }),
    ...(findings.length > limit && { more: findings.length - limit }),
    uncheckedLines: unchecked,
    note: findings.length
      ? 'Nothing was changed. Show the user what was found; after they agree, dhvani_app_edit_lines with the fix, all lines of one finding together. A line written in other words than the fix counts as not checked again. fix null: no safe wording was found, so propose one yourself and check those lines again.'
      : 'Nothing was found on the lines that were read.',
  };
};

export const qaForAi = (job: BatchJob, report: QaReport, limit = 200) => {
  const findings = report.findings.slice(0, limit).map((f) => ({
    line: f.cueNumber,
    rule: f.ruleId,
    severity: f.severity,
    title: f.title,
    detail: f.detail,
    ...(f.match ? { match: f.match } : {}),
    ...(f.fix && !f.fix.lines ? { fix: f.fix.nextTarget } : {}),
    ...(f.fix?.lines ? { fixLines: fixLines(job, f.fix.lines) } : {}),
  }));
  return {
    projectId: job.id,
    language: report.language,
    lines: report.cueCount,
    blocking: report.blockingCount,
    warnings: report.warningCount,
    uncheckedLines: report.uncheckedLines,
    rules: report.rules.map((r) => ({ rule: r.id, status: r.status, findings: r.findingCount, detail: r.detail })),
    findings,
    ...(report.findings.length > limit ? { more: report.findings.length - limit } : {}),
    note: [
      report.blockingCount
        ? 'Blocking findings stand between this dub and sign-off. A fix is offered only where the rule can make one safely: show it to the user, then dhvani_app_edit_lines.'
        : 'Nothing blocks sign-off.',
      uncheckedNote(report.uncheckedLines),
    ]
      .filter(Boolean)
      .join(' '),
  };
};

export type SyncProblem = 'silent' | 'cut_off' | 'too_long' | 'too_short' | 'late' | 'off_sync' | 'drifts_inside' | 'tight_join' | 'timing_conflict' | 'changed_since_dub' | 'speaker_changed';

/**
 * Every dubbed line that needs a look, with the line numbers Review uses and
 * what to do about it. Worked from the dub as it is now (edits included).
 */
export const syncForAi = (job: BatchJob, { only = 'problems' as 'problems' | 'all', limit = 200 } = {}) => {
  const kept = job.syncReport ?? job.syncBaseReport;
  if (!kept || !job.syncBank) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
  // Measured here with the edits: a report kept since before 2026-12-31 still counts the cues where Sync left them.
  const report = job.syncBaseReport && hasEdits(job.syncEdits) ? measureEdits(job.syncBaseReport, job.syncBank, job.syncEdits) : kept;
  const lineOf = new Map((job.segments || []).map((seg, i) => [String(seg.id), i + 1]));
  const pending = new Set((job.syncPendingLines || []).map(String));
  const pendingWords = new Set((job.syncPendingWords || []).map(String));
  // Lines given to another speaker since they were voiced: the dub still plays them in the old voice.
  const speakerChanged = new Map(speakerChangedLines(job.segments || [], job.syncBank, job.syncBaseReport).map((c) => [String(c.key), c]));
  /** The cues inside a line more than half a second off, though its first word may be on time. */
  const driftOf = (u: (typeof report.units)[number]) =>
    (u.cutAway ? [] : u.cueOffsets ?? [])
      .map((cue) => ({ line: lineOf.get(cue.id), off: round(cue.start) }))
      .filter((cue): cue is { line: number; off: number } => cue.line !== undefined && Math.abs(cue.off) > 0.5);
  const lines = report.units.map((u) => {
    const drifted = driftOf(u);
    const numbers = u.cueIds.map((id) => lineOf.get(String(id))).filter((n): n is number => n !== undefined);
    const problems: SyncProblem[] = [];
    if (u.silent) problems.push('silent');
    if (u.cutOff) problems.push('cut_off');
    if (u.exceeded) problems.push('too_long');
    if (u.short) problems.push('too_short');
    if (u.late) problems.push('late');
    if (!u.inSync && !u.silent && !u.exceeded && !u.short && !u.late) problems.push('off_sync');
    if (drifted.length) problems.push('drifts_inside');
    if (u.tightJoin) problems.push('tight_join');
    if (u.timingConflict) problems.push('timing_conflict');
    if (pending.has(String(u.key))) problems.push('changed_since_dub');
    const moved = speakerChanged.get(String(u.key));
    if (moved) problems.push('speaker_changed');
    const inPlace = !pending.has(String(u.key)) || pendingWords.has(String(u.key));
    const action = moved && (moved.to === null || !inPlace)
      ? 'dub & sync (line changed)'
      : moved
        ? `retake (now said by ${moved.to}; the dub is still in ${moved.from}'s voice${pendingWords.has(String(u.key)) ? ', and its words changed' : ''})`
      : u.silent || u.cutOff
      ? 'retake'
      : pending.has(String(u.key))
        ? pendingWords.has(String(u.key)) ? 'retake (words changed)' : 'dub & sync (line changed)'
        : u.exceeded
          ? u.deepCut ? 'too long to reword: change its timing in the app' : u.suggestion ? 'reword shorter (suggestion), then retake' : 'reword shorter, then retake, or retake faster'
          : u.short
            ? u.suggestion ? 'reword fuller (suggestion), then retake' : 'reword fuller, then retake, or retake slower'
            : u.late || !u.inSync ? 'look in Review' : drifted.length ? 'dhvani_app_tune_sync (settings), or dhvani_app_balance_lines before the next Dub & sync' : null;
    return {
      lines: numbers,
      key: u.key,
      speaker: u.speaker ?? null,
      dub: u.text,
      source: u.sourceText,
      sourceStart: round(u.srcStart),
      sourceEnd: round(u.srcEnd),
      placedStart: u.placedStart === null ? null : round(u.placedStart),
      placedEnd: u.placedEnd === null ? null : round(u.placedEnd),
      ...(u.offset !== null && Number.isFinite(u.offset) ? { offset: round(u.offset) } : {}),
      ...(drifted.length ? { cuesOff: drifted } : {}),
      ...(u.exceeded ? { tooLongBy: round(u.exceededBy) } : {}),
      ...(u.short ? { tooShortBy: round(u.shortBy) } : {}),
      ...(u.targetChars ? { targetChars: u.targetChars } : {}),
      ...(u.suggestion ? { suggestion: u.suggestion } : {}),
      ...(u.timingConflict ? { timingConflict: u.timingConflict } : {}),
      problems,
      action,
    };
  });
  const shown = only === 'all' ? lines : lines.filter((l) => l.problems.length);
  const s = report.summary;
  return {
    projectId: job.id,
    duration: round(report.duration),
    summary: {
      lines: s.lines,
      inSync: s.inSync,
      tooLong: s.exceeded,
      tooShort: s.short,
      late: s.late,
      silent: s.silent,
      cutOff: s.cutOff ?? 0,
      tightJoins: s.tightJoins,
      changedSinceDub: pending.size,
      speakerChanged: speakerChanged.size,
      ...(s.drift && { cues: driftForAi(s.drift) }),
      medianError: round(s.medianError),
      maxError: round(s.maxError),
    },
    lines: shown.slice(0, limit),
    ...(shown.length > limit ? { more: shown.length - limit } : {}),
    note:
      'inSync looks at each line\'s first word; cues looks at every cue inside the lines, where they are now. ' +
      'Words are never changed by Sync: a suggestion is only offered. Show the user what you would change; dhvani_app_edit_lines changes the words, ' +
      'then dhvani_app_retake_lines voices those lines again (credits: ask first).',
  };
};

/* ------------------------------------------------------------- Auto-fix -- */

/** What Auto-fix (services/autoDirector.ts) did on a project, by the line numbers Review uses, for an AI app. */
export const autoFixForAi = (
  job: BatchJob,
  run: { outcome: AutoFixOutcome; undone?: boolean; retake?: { state: string; credits: number; held?: number; rejected?: number } } | null | undefined,
  retakeOffer: { lines: number; least: number; most: number; ceiling: number } | null
) => {
  if (!run) return { projectId: job.id, ran: false, note: 'Auto-fix has not run on this dub. dhvani_app_auto_fix runs it (free).' };
  const lineOf = new Map((job.segments || []).map((seg, i) => [String(seg.id), i + 1]));
  const numbers = (cueIds: (string | number)[]) => cueIds.map((id) => lineOf.get(String(id))).filter((n): n is number => n !== undefined);
  const { outcome } = run;
  return {
    projectId: job.id,
    ran: true,
    undone: Boolean(run.undone),
    lines: outcome.lines,
    inSyncBefore: outcome.inSyncBefore,
    inSyncAfter: outcome.inSyncAfter,
    changed: outcome.changes.map((c) => ({
      lines: numbers(c.cueIds),
      before: c.before,
      after: c.after,
      ...(c.takeNumber && { playedTake: c.takeNumber }),
      ...(c.closed && { pausesClosedUp: c.closed }),
      ...(c.move && { moved: c.move }),
      ...(c.rate && { stretchedTo: c.rate }),
    })),
    leftForUser: outcome.left.map((l) => ({ lines: numbers(l.cueIds), now: l.label, reason: l.reason, why: l.why, ...(l.suggestion && { syncSuggestion: l.suggestion }) })),
    ...(run.retake && { retakes: run.retake }),
    ...(retakeOffer && { retakeOffer }),
    note:
      'Auto-fix never changes words: a line left for the user needs their call (a wording, a hand placement). ' +
      (retakeOffer ? `dhvani_app_auto_retake reads ${retakeOffer.lines} of them again in the same words (about ${retakeOffer.least}-${retakeOffer.most} credits): ask the user first. ` : '') +
      'dhvani_app_auto_fix with undo puts every changed line back.',
  };
};

/* --------------------------------------------- glossary, tags and takes -- */

/** A glossary term as an AI app gives it; null with the reason when it is not usable. */
export const glossaryTermFrom = (raw: unknown): { term: Omit<GlossaryTerm, 'id'> } | { error: string } => {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const source = typeof given.source === 'string' ? given.source.trim() : '';
  if (!source) return { error: 'A term needs its source (the word as the transcript has it).' };
  const policy = given.policy === 'prefer' ? 'prefer' : given.policy === 'keep' || given.policy === undefined ? 'keep' : null;
  if (!policy) return { error: 'policy is keep (do not translate) or prefer (a house rendering).' };
  const target = typeof given.target === 'string' ? given.target.trim() : '';
  const forbidden = Array.isArray(given.forbidden) ? given.forbidden.map((f) => String(f).trim()).filter(Boolean) : [];
  if (policy === 'prefer' && !target) return { error: 'A prefer term needs its target: the rendering to use.' };
  return {
    term: {
      source,
      policy,
      ...(target ? { target } : {}),
      ...(policy === 'prefer' && forbidden.length ? { forbidden } : {}),
      ...(typeof given.language === 'string' && given.language.trim() ? { language: given.language.trim() } : {}),
      ...(typeof given.note === 'string' && given.note.trim() ? { note: given.note.trim() } : {}),
    },
  };
};

/** Lines `from`..`to` with their expression tags: the user's own, else those heard from the original. */
export const lineTagsForAi = (job: BatchJob, language: string, tags: ExpressionTags | undefined, from = 1, to?: number) => {
  const read = linesOf(job, from, to);
  return {
    projectId: job.id,
    language,
    total: read.total,
    from: read.from,
    to: read.to,
    lines: read.lines.map((l) => {
      const seg = job.segments[l.line - 1];
      const mine = handTagsOf(tags, language, seg);
      const heard = heardOf(tags, language, seg);
      return { line: l.line, dub: l.dub, tagged: mine?.text ?? heard ?? null, byHand: Boolean(mine), ...(heard && mine ? { heard } : {}) };
    }),
    allowedTags: PERFORMANCE_TAGS,
    note: 'Tags are [in brackets] before a word, e.g. "[calm] यह [sentence-build pause] सच है". Pauses are [pause 0.4s]. The words stay the line\'s own.',
  };
};

/**
 * The tag edits checked against the lines: each tagged text must have exactly
 * the line's words. Returns the entries to save, by expressionLineKey.
 */
export const tagEdits = (job: BatchJob, language: string, tags: ExpressionTags | undefined, edits: unknown) => {
  const entries: ExpressionTags = {};
  const changed: { line: number; tagged: string }[] = [];
  const skipped: { line: number; reason: string }[] = [];
  for (const edit of Array.isArray(edits) ? edits : []) {
    const line = Number((edit as { line?: unknown })?.line);
    const tagged = String((edit as { tagged?: unknown })?.tagged ?? '').replace(/[^\S\n]+/g, ' ').trim();
    const seg = Number.isInteger(line) ? job.segments[line - 1] : undefined;
    if (!seg) {
      skipped.push({ line, reason: `There is no line ${line}.` });
      continue;
    }
    if (!lineText(seg)) {
      skipped.push({ line, reason: 'The line has no dub words to tag.' });
      continue;
    }
    if (wordsOf(tagged) !== wordsOf(lineText(seg))) {
      skipped.push({ line, reason: 'The words must stay exactly the line\'s own; only [tags] may be added or removed. Use dhvani_app_edit_lines to change words.' });
      continue;
    }
    const heard = heardOf(tags, language, seg);
    entries[expressionLineKey(language, seg)] = { text: tagged, mine: true, ...(heard ? { heard } : {}) };
    changed.push({ line, tagged });
  }
  return { entries, changed, skipped };
};

/** A line's takes with how each would fit, by the line numbers Review shows. */
export const takesForAi = (job: BatchJob, lines: unknown) => {
  const base = job.syncBaseReport;
  const bank = job.syncBank;
  if (!base || !bank) throw new Error('This project has no dub yet. Run dhvani_app_dub_sync first.');
  const lineOf = new Map((job.segments || []).map((seg, i) => [String(seg.id), i + 1]));
  const wanted = new Set((Array.isArray(lines) ? lines : []).map(Number));
  if (!wanted.size) throw new Error('Give the line numbers, as dhvani_app_read_lines numbers them.');
  return base.units.flatMap((unit, n) => {
    const numbers = unit.cueIds.map((id) => lineOf.get(String(id))).filter((x): x is number => x !== undefined);
    if (!numbers.some((x) => wanted.has(x))) return [];
    const line = bank.lines.find((l) => l.key === unit.key);
    if (!line) return [];
    const lineTakes = takesOf(job.syncTakes, line, unit, bank.sampleRate);
    const firstWord = firstWordAt(line, job.syncEdits, bank.sampleRate);
    const nextStart = base.units[n + 1]?.srcStart ?? null;
    return [
      {
        lines: numbers,
        key: unit.key,
        playing: lineTakes.active,
        takes: lineTakes.takes.map((take, i) => {
          const fit = takeFit(take, unit, firstWord, nextStart, base.tolerance);
          return {
            takeId: take.id,
            number: i + 1,
            kind: take.kind,
            ...(take.direction ? { direction: take.direction } : {}),
            text: take.text,
            ...(take.phrase ? { phrase: take.phrase } : {}),
            seconds: round(take.speech),
            fit: fit.tone,
            fitLabel: fit.label,
            playing: take.id === lineTakes.active,
          };
        }),
      },
    ];
  });
};

/** The cue the user is typing in now, by the Review card that holds the caret. */
export const busyCueIds = (): Set<string> => {
  const el = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  const card = el?.closest?.('[id^="cue-card-"]');
  return new Set(card ? [card.id.slice('cue-card-'.length)] : []);
};

/* ------------------------------------------------------------ the loop -- */

export interface BridgeCommand {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  client: string;
}

const WAIT_MS = 25_000;

/** Sends a command's answer, again after a moment when it did not arrive: a command left unanswered is handed out once more. */
const sendAnswer = async (id: string, body: object, signal: AbortSignal) => {
  for (const wait of [0, 500, 2000, 5000]) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    // Tried once even when the loop has stopped meanwhile: the work is done, and the AI app waits for it.
    if (wait && signal.aborted) return;
    try {
      await apiJson(`/agent/app/reply/${encodeURIComponent(id)}`, { body, retry: false });
      return;
    } catch {}
  }
};

/**
 * Takes commands from the backend for as long as `live()` holds, one at a
 * time, and answers each. A backend that is not there (a browser away from
 * the machine, an old engine) is asked again much later.
 */
export const runBridgeLoop = async (
  run: (command: BridgeCommand) => Promise<unknown>,
  live: () => boolean,
  signal: AbortSignal
) => {
  let quietFor = 0;
  /** The last command and its answer: handed out again, it is answered again, never done twice. */
  let last: { id: string; answer: { ok: boolean; result?: unknown; error?: string } } | null = null;
  // Names this window to the backend, so a command lost on the way comes back to it.
  const windowId = Math.random().toString(36).slice(2, 12);
  // With two windows open on one backend, commands go only to the one the
  // user used last: say so whenever this one comes to the front.
  const used = () => {
    if (document.visibilityState === 'hidden') return;
    void apiJson(`/agent/app/used?window=${windowId}`, { retry: false }).catch(() => {});
  };
  // A reload or a close: without this the backend keeps handing commands to a window that is no longer there.
  const gone = (event?: PageTransitionEvent) => {
    // Kept by the browser to come back to (Back): the same window goes on then.
    if (event?.persisted) return;
    try {
      void fetch(`/api/agent/app/gone?window=${windowId}`, { method: 'POST', keepalive: true }).catch(() => {});
    } catch {}
  };
  window.addEventListener('focus', used);
  window.addEventListener('pagehide', gone);
  document.addEventListener('visibilitychange', used);
  signal.addEventListener('abort', () => {
    gone();
    window.removeEventListener('focus', used);
    window.removeEventListener('pagehide', gone);
    document.removeEventListener('visibilitychange', used);
  });
  while (live() && !signal.aborted) {
    let command: BridgeCommand | null = null;
    const front = document.hasFocus() ? '&used=1' : '';
    try {
      command = await apiGet<BridgeCommand | null>(`/agent/app/next?wait=${WAIT_MS}&window=${windowId}${front}`, { retry: false, signal });
      quietFor = 0;
    } catch {
      if (signal.aborted) return;
      quietFor = Math.min(60_000, quietFor ? quietFor * 2 : 3000);
      await new Promise((resolve) => setTimeout(resolve, quietFor));
      continue;
    }
    if (!command || typeof command !== 'object' || !command.id) continue;
    if (last?.id === command.id) {
      await sendAnswer(command.id, last.answer, signal);
      continue;
    }
    let answer: { ok: boolean; result?: unknown; error?: string };
    try {
      answer = { ok: true, result: await run(command) };
    } catch (err) {
      answer = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    last = { id: command.id, answer };
    await sendAnswer(command.id, answer, signal);
  }
};
