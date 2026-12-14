import { apiGet, apiJson } from './apiClient.ts';
import type { AudioSegment, BatchJob } from '../types';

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
  'edit_lines', 'import_media', 'transcribe', 'open_project', 'set_voices', 'mark_pauses', 'paste_script', 'dub_sync',
  'retake_lines', 'add_music', 'add_video', 'set_caption_style', 'add_text', 'remove_text', 'export_project', 'export_video',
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

/** Why this access refuses the tool, or null when it may run. */
export const accessRefusal = (access: AiAccess, tool: string): string | null => {
  if (access === 'off') return 'AI apps are turned off in DHVANI (Tools → Use from AI apps). Ask the user to allow them there.';
  if (access === 'read' && CHANGING_TOOLS.has(tool)) {
    return 'DHVANI lets AI apps only look at projects (Tools → Use from AI apps → Look only). Ask the user to allow changes there.';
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
  // Names this window to the backend, so a command lost on the way comes back to it.
  const windowId = Math.random().toString(36).slice(2, 12);
  // With two windows open on one backend, commands go only to the one the
  // user used last: say so whenever this one comes to the front.
  const used = () => {
    if (document.visibilityState === 'hidden') return;
    void apiJson(`/agent/app/used?window=${windowId}`, { retry: false }).catch(() => {});
  };
  window.addEventListener('focus', used);
  document.addEventListener('visibilitychange', used);
  signal.addEventListener('abort', () => {
    window.removeEventListener('focus', used);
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
    let answer: { ok: boolean; result?: unknown; error?: string };
    try {
      answer = { ok: true, result: await run(command) };
    } catch (err) {
      answer = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    await apiJson(`/agent/app/reply/${encodeURIComponent(command.id)}`, { body: answer, retry: false }).catch(() => {});
  }
};
