/** What a new own style can be made from: the projects with a script in the language, and what the language learned before. */
import type { BatchJob } from '../types';
import { bare, plain } from '../server/lib/wordSwaps.js';
import { scriptToTeach } from './learnedLines.ts';
import type { OwnStyles } from './ownStyles.ts';
import { projectScripts } from './sampleScripts.ts';

export interface StyleSource {
  key: string;
  name: string;
  /** Lines of its script, or sentences learned from it. */
  size: number;
  /** Lines the user changed: their words, and in their own script their punctuation too (teachingPairs). */
  corrected: number;
  job?: BatchJob;
}

const correctedIn = (job: BatchJob): number => {
  const { cues, written, all } = scriptToTeach(job.segments ?? [], job);
  const first = new Map(written.map((cue) => [cue.id, cue.line]));
  return cues.filter(({ id, text, line }) => {
    const was = first.get(id) ?? '';
    return bare(was) && bare(line) && bare(was) !== bare(text) && (all ? plain(was) !== plain(line) : bare(was) !== bare(line));
  }).length;
};

/** The last worked on first; a project the language learned from that is here too is one source, its script as it is now. */
export const styleSources = (projects: BatchJob[], language: string, nameOf: (job: BatchJob) => string, learned: OwnStyles['common']['projects'] = []): StyleSource[] => {
  const here = projectScripts(projects, language).map(({ job, lines }): StyleSource => ({ key: `project:${job.id}`, name: nameOf(job), size: lines, corrected: correctedIn(job), job }));
  const names = new Set(here.map((s) => s.name));
  return [...here, ...learned.filter(({ project }) => !names.has(project)).map(({ project, sentences }): StyleSource => ({ key: `learned:${project}`, name: project, size: sentences, corrected: 0 }))];
};

/** The picked sources as POST /translation/styles/make takes them. The sample is the script with the most corrections, else the first. */
export const styleFrom = (picked: StyleSource[], language: string) => {
  const jobs = picked.filter((s) => s.job).sort((a, b) => b.corrected - a.corrected);
  const best = jobs[0];
  const text = best ? projectScripts([best.job!], language)[0]?.text : null;
  return {
    scripts: picked.flatMap((s) => (s.job ? [{ ...scriptToTeach(s.job.segments ?? [], s.job), project: s.name }] : [])),
    learned: picked.filter((s) => !s.job).map((s) => s.name),
    sample: best && text ? { name: best.name, text } : null,
  };
};
