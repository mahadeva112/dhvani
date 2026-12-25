import { apiJson } from './apiClient.ts';
import type { AudioSegment, ScriptCheck, ScriptFinding, ScriptFindingKind } from '../types';
import { findPhraseBreaks } from '../server/lib/phraseBreaks.js';

/**
 * Check meaning & flow (server/lib/scriptCheck.js) as the app keeps it: which
 * lines were read against the original, in which words, and what was found.
 *
 * A line counts as checked only while it says what was read. Any later change,
 * by hand, by an AI app or by a new translation, makes it "Not checked" again
 * without anyone having to remember to say so. The one exception is a fix
 * offered here: it was read a second time before it was shown.
 */

type Gender = 'woman' | 'man';

const dubText = (seg: AudioSegment) => String(seg.textTarget || seg.targetText || '').trim();
const sourceText = (seg: AudioSegment) => String(seg.textSource || seg.originalText || '').trim();

/** A short name for a line as it was read: its original, its dub words and the language. */
export const lineKey = (source: string, dub: string, language: string): string => {
  let a = 0x811c9dc5;
  let b = 5381;
  for (const ch of `${language}\u0000${source.trim()}\u0000${dub.trim()}`) {
    const code = ch.codePointAt(0) as number;
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = (Math.imul(b, 33) + code) >>> 0;
  }
  return a.toString(36) + b.toString(36);
};

/** What became of a finding: `open`, `fixed` (its fix is in the script), `dismissed` (the user said it is right), or `gone` (the lines were changed some other way). */
export type FindingState = 'open' | 'fixed' | 'dismissed' | 'gone';

export const findingState = (finding: ScriptFinding, textOf: (id: string) => string | null): FindingState => {
  const now = finding.lines.map((l) => textOf(l.id)?.trim() ?? null);
  const fixable = finding.lines.some((l) => l.after !== undefined);
  if (fixable && finding.lines.every((l, i) => now[i] === (l.after ?? l.before).trim())) return 'fixed';
  if (!finding.lines.every((l, i) => now[i] === l.before.trim())) return 'gone';
  return finding.dismissed ? 'dismissed' : 'open';
};

const textsOf = (segments: AudioSegment[]) => {
  const byId = new Map(segments.map((seg) => [String(seg.id), dubText(seg)]));
  return (id: string) => byId.get(id) ?? null;
};

/** The findings still open on the script as it is now. */
export const openFindings = (check: ScriptCheck | null | undefined, segments: AudioSegment[], language: string): ScriptFinding[] => {
  if (!check || check.language !== language) return [];
  const textOf = textsOf(segments);
  return check.findings.filter((f) => findingState(f, textOf) === 'open');
};

/** The ids of the dub lines that were read as they are now. */
export const checkedLines = (check: ScriptCheck | null | undefined, segments: AudioSegment[], language: string): Set<string> => {
  const done = new Set<string>();
  if (!check || check.language !== language) return done;
  const textOf = textsOf(segments);
  for (const finding of check.findings) if (findingState(finding, textOf) === 'fixed') for (const line of finding.lines) done.add(line.id);
  for (const seg of segments) {
    const id = String(seg.id);
    const text = dubText(seg);
    if (text && check.checked[id]?.split(' ').includes(lineKey(sourceText(seg), text, language))) done.add(id);
  }
  return done;
};

/**
 * `check` after lines changed: where words only moved between neighbours (a
 * pause fix), the sentence says what it said, so lines that were checked stay
 * checked. The earlier words are kept too, so taking the move back needs no
 * new check. Returns `check` itself when nothing of the kind happened.
 */
export const withMovedWords = (check: ScriptCheck | null | undefined, before: AudioSegment[], after: AudioSegment[], language: string): ScriptCheck | null | undefined => {
  if (!check || check.language !== language || before.length !== after.length) return check;
  const read = checkedLines(check, before, language);
  const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
  let checked: Record<string, string> | null = null;
  const same = (i: number) => dubText(before[i]) === dubText(after[i]);
  for (let i = 0; i < before.length; i += 1) {
    if (same(i)) continue;
    let to = i;
    while (to + 1 < before.length && !same(to + 1)) to += 1;
    const run = (list: AudioSegment[]) => squash(list.slice(i, to + 1).map(dubText).join(' '));
    if (to > i && run(before) === run(after) && before.slice(i, to + 1).every((seg, n) => read.has(String(seg.id)) && String(after[i + n].id) === String(seg.id))) {
      checked ??= { ...check.checked };
      for (const seg of [...before.slice(i, to + 1), ...after.slice(i, to + 1)]) {
        const key = lineKey(sourceText(seg), dubText(seg), language);
        const known = checked[String(seg.id)]?.split(' ') ?? [];
        if (!known.includes(key)) checked[String(seg.id)] = [...known, key].slice(-4).join(' ');
      }
    }
    i = to;
  }
  return checked ? { ...check, checked } : check;
};

/** The dub lines that can be checked: those with words on both sides. */
export const checkableLines = (segments: AudioSegment[]) => segments.filter((seg) => dubText(seg) && sourceText(seg));

/** Where the speaker's stop cuts a dub phrase in two (server/lib/phraseBreaks.js): free, worked out at once. */
export const pauseFindings = (segments: AudioSegment[], language: string, { maxCps }: { maxCps?: number } = {}): ScriptFinding[] => {
  const cues = segments.map((seg) => ({ id: String(seg.id), text: seg.textTarget || seg.targetText || '', start: seg.startTime, end: seg.endTime, speaker: seg.speaker || null }));
  const textOf = new Map(cues.map((c) => [c.id, c.text]));
  return findPhraseBreaks(cues, language, maxCps ? { maxCps } : {}).map((found) => ({
    id: `pause:${found.id}`,
    problems: [
      {
        kind: 'pause' as const,
        what:
          found.kind === 'date'
            ? `The voice stops ${found.gap.toFixed(1)} s between a day and its month.`
            : found.kind === 'cling'
              ? `The voice stops ${found.gap.toFixed(1)} s before “${found.word}”, which belongs to the word before it.`
              : `The voice stops ${found.gap.toFixed(1)} s after “${found.word}”, which is still waiting for its word.`,
      },
    ],
    lines: [
      { id: found.id, before: textOf.get(found.id) as string, ...(found.fix && { after: found.fix.before }) },
      { id: found.nextId, before: textOf.get(found.nextId) as string, ...(found.fix && { after: found.fix.after }) },
    ],
  }));
};

/**
 * Everything open: what the check found, then the stops found in code that no
 * check finding on the same lines already speaks of. `dismissed` pause
 * findings are kept in the check, by their id and words.
 */
export const allFindings = (check: ScriptCheck | null | undefined, segments: AudioSegment[], language: string, options: { maxCps?: number } = {}): ScriptFinding[] => {
  const open = openFindings(check, segments, language);
  const spoken = new Set(open.filter((f) => f.problems.some((p) => p.kind === 'pause')).flatMap((f) => f.lines.slice(0, -1).map((l) => l.id)));
  const waved = new Set(check && check.language === language ? check.pausesRight ?? [] : []);
  const pauses = pauseFindings(segments, language, options).filter((f) => !spoken.has(f.lines[0].id) && !waved.has(pauseName(f)));
  const order = new Map(segments.map((seg, n) => [String(seg.id), n]));
  return [...open, ...pauses].sort((a, b) => (order.get(a.lines[0].id) ?? 0) - (order.get(b.lines[0].id) ?? 0));
};

/** A pause finding by its lines and their words, so "looks right" holds only while they stay. */
export const pauseName = (finding: ScriptFinding) => finding.lines.map((l) => `${l.id}=${lineKey('', l.before, '')}`).join('|');

/** `check` with a finding marked as right by the user (or put back). */
export const withDismissed = (check: ScriptCheck | null | undefined, finding: ScriptFinding, language: string, dismissed = true): ScriptCheck => {
  const base = check && check.language === language ? check : emptyCheck(language);
  if (finding.id.startsWith('pause:')) {
    const rest = (base.pausesRight ?? []).filter((name) => name !== pauseName(finding));
    return { ...base, pausesRight: dismissed ? [...rest, pauseName(finding)] : rest };
  }
  return { ...base, findings: base.findings.map((f) => (f.id === finding.id ? { ...f, dismissed: dismissed || undefined } : f)) };
};

export const emptyCheck = (language: string): ScriptCheck => ({ language, checked: {}, findings: [] });

/** How many findings hold each kind of problem. */
export const kindCounts = (findings: ScriptFinding[]): Record<ScriptFindingKind, number> => {
  const counts = { meaning: 0, flow: 0, pause: 0 };
  for (const f of findings) for (const kind of new Set(f.problems.map((p) => p.kind))) counts[kind] += 1;
  return counts;
};

/* ------------------------------------------------------------ the run -- */

/** About how many lines go to the text model at once; a part always ends where a sentence does. */
const PART_LINES = 24;
const MAX_PART_LINES = 40;
/** Rows read along on each side, so a part's first and last sentence are understood. */
const CONTEXT_LINES = 2;
const PARALLEL = 3;

const ENDS = /[.!?।॥|…。！？؟]["'”’»)\]]*$/u;

export interface CheckLine {
  id: string;
  text: string;
  sourceText: string;
  pauseAfter: number;
  speaker?: Gender;
  context?: true;
}

/**
 * The parts sent for `ids`: whole sentences of the original, so a line picked
 * in the middle of one is read with the rest of it, and two rows on each side
 * for context.
 */
export const checkParts = (segments: AudioSegment[], ids: ReadonlySet<string>, genderOf: (seg: AudioSegment) => Gender | undefined = () => undefined): CheckLine[][] => {
  const rows = segments
    .map((seg, i) => {
      const next = segments[i + 1];
      const gender = genderOf(seg);
      return {
        id: String(seg.id),
        text: dubText(seg),
        sourceText: sourceText(seg),
        pauseAfter: next && (next.speaker || null) === (seg.speaker || null) ? Math.max(0, next.startTime - seg.endTime) : 0,
        ...(gender && { speaker: gender }),
      };
    })
    .filter((row) => row.text && row.sourceText);
  const sentences: { from: number; to: number }[] = [];
  let from = 0;
  rows.forEach((row, i) => {
    // A transcript with no full stops is still cut now and then.
    if (ENDS.test(row.sourceText) || i === rows.length - 1 || i - from >= 11) {
      sentences.push({ from, to: i });
      from = i + 1;
    }
  });
  const wanted = sentences.filter((s) => rows.slice(s.from, s.to + 1).some((row) => ids.has(row.id)));
  const parts: { from: number; to: number }[] = [];
  for (const s of wanted) {
    const last = parts.at(-1);
    const size = last ? last.to - last.from + 1 : 0;
    if (last && last.to + 1 === s.from && size < PART_LINES && s.to - last.from + 1 <= MAX_PART_LINES) last.to = s.to;
    else parts.push({ ...s });
  }
  return parts.map((part) => [
    ...rows.slice(Math.max(0, part.from - CONTEXT_LINES), part.from).map((row) => ({ ...row, context: true as const })),
    ...rows.slice(part.from, part.to + 1),
    ...rows.slice(part.to + 1, part.to + 1 + CONTEXT_LINES).map((row) => ({ ...row, context: true as const })),
  ]);
};

interface PartAnswer {
  checked?: string[];
  findings?: { ids: string[]; says?: string; problems: { kind: ScriptFindingKind; what: string }[]; lines: { id: string; text: string }[] | null }[];
  unread?: number;
}

/** `check` with one part's answer in it: what the part was asked about before is replaced. */
export const withPartAnswer = (check: ScriptCheck, part: CheckLine[], answer: PartAnswer): ScriptCheck => {
  const asked = new Map(part.filter((l) => !l.context).map((l) => [l.id, l]));
  const read = new Set((answer.checked ?? []).map(String).filter((id) => asked.has(id)));
  const checked = { ...check.checked };
  for (const id of asked.keys()) delete checked[id];
  for (const id of read) checked[id] = lineKey((asked.get(id) as CheckLine).sourceText, (asked.get(id) as CheckLine).text, check.language);
  const fresh = (answer.findings ?? []).flatMap((f): ScriptFinding[] => {
    const ids = f.ids.map(String).filter((id) => asked.has(id));
    if (!ids.length || !f.problems?.length) return [];
    const next = new Map((f.lines ?? []).map((l) => [String(l.id), l.text]));
    return [
      {
        id: `check:${ids[0]}:${lineKey('', ids.map((id) => asked.get(id)?.text).join('|'), '')}`,
        ...(f.says && { says: f.says }),
        problems: f.problems,
        lines: ids.map((id) => ({ id, before: (asked.get(id) as CheckLine).text, ...(next.has(id) && { after: next.get(id) as string }) })),
      },
    ];
  });
  // A sentence whose answer could not be read keeps what was known of it.
  const kept = check.findings.filter((f) => !f.lines.some((l) => read.has(l.id)));
  return { ...check, checked, findings: [...kept, ...fresh], at: Date.now() };
};

/**
 * Reads the lines `ids` with the text model, three parts at a time.
 * `onPart` hears the check so far after each part, so nothing read is lost
 * when it is stopped or a later part fails. Stops at the first error.
 */
export const runScriptCheck = async (
  segments: AudioSegment[],
  ids: ReadonlySet<string>,
  {
    language,
    sourceLanguage = '',
    keep = [],
    from,
    genderOf,
    onPart,
    signal,
    ask = (body, stop) => apiJson<PartAnswer>('/translation/check-script', { body, signal: stop }),
  }: {
    language: string;
    sourceLanguage?: string;
    /** The glossary's own dub words, always right. */
    keep?: string[];
    /** The check so far. */
    from?: ScriptCheck | null;
    genderOf?: (seg: AudioSegment) => Gender | undefined;
    onPart?: (check: ScriptCheck, progress: { done: number; of: number; unread: number }) => void;
    signal?: AbortSignal;
    ask?: (body: unknown, signal?: AbortSignal) => Promise<PartAnswer>;
  }
): Promise<{ check: ScriptCheck; lines: number; unread: number }> => {
  let check = from && from.language === language ? from : emptyCheck(language);
  const parts = checkParts(segments, ids, genderOf);
  const own = (part: CheckLine[]) => part.filter((l) => !l.context).length;
  const of = parts.reduce((sum, part) => sum + own(part), 0);
  let done = 0;
  let unread = 0;
  let next = 0;
  let failed: unknown = null;
  const worker = async () => {
    while (next < parts.length && !failed && !signal?.aborted) {
      const part = parts[next++];
      try {
        const answer = await ask({ lines: part, language, sourceLanguage, keep }, signal);
        if (signal?.aborted) return;
        check = withPartAnswer(check, part, answer);
        unread += Number(answer.unread) || 0;
        done += own(part);
        onPart?.(check, { done, of, unread });
      } catch (err) {
        failed ??= err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, parts.length) }, worker));
  if (failed && !signal?.aborted) throw failed;
  return { check, lines: done, unread };
};

/** The glossary's dub words for a language: a check never calls them wrong. */
export const chosenWords = (terms: { source: string; target?: string; language?: string }[], language: string): string[] =>
  terms.filter((t) => !t.language?.trim() || t.language.trim().toLowerCase() === language.trim().toLowerCase()).map((t) => (t.target || t.source || '').trim()).filter(Boolean);
