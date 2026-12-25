import type { BatchJob } from '../types';

/** The date a project's row shows: when it was last worked on, else when it was made. */
const shownDate = (job: BatchJob) => job.updatedAt ?? job.createdAt ?? 0;

/** The projects by the date their rows show. Those saved before dates were kept count as the oldest. */
export const projectsByDate = (jobs: BatchJob[], order: 'newest' | 'oldest' = 'newest'): BatchJob[] =>
  [...jobs].sort((a, b) => (order === 'newest' ? shownDate(b) - shownDate(a) : shownDate(a) - shownDate(b)));
