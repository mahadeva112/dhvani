import type { BatchJob } from '../types';

/*
 * The projects opened since Dhvani started, as DaVinci's open projects: the
 * project's name lists them, and one gone back to is as it was left, on the
 * same page with the playhead, the zoom and what was picked where they were.
 * Kept while the app runs; a project closed here stays in Your projects.
 */

/** Where a project was when another was opened. */
export interface Place {
  time: number;
  /** Video edit was open. */
  video: boolean;
}

export const withOpen = (open: string[], id: string): string[] => (open.includes(id) ? open : [...open, id]);

/** The newest first, by when they were last worked on. */
const newest = (a: BatchJob, b: BatchJob) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0);

/** What the name's menu lists: the open projects in the order they were opened, then the ones last worked on. Fewer than two open is one list, as it always was. */
export const projectGroups = (projects: BatchJob[], open: string[], most = 6): { open: BatchJob[]; recent: BatchJob[] } => {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const opened = open.flatMap((id) => byId.get(id) ?? []);
  if (opened.length < 2) return { open: [], recent: [...projects].sort(newest).slice(0, most) };
  const ids = new Set(open);
  return { open: opened, recent: projects.filter((p) => !ids.has(p.id)).sort(newest).slice(0, Math.max(3, most - opened.length)) };
};

/** A timeline as it was left: the stretch on screen and what was picked. */
export interface TimelineView {
  start?: number;
  seconds?: number;
  picks: string[];
}
const views = new Map<string, TimelineView>();
const audioEdit = new Set<string>();
/** The project being gone back to, until its page is on screen. */
let back: string | null = null;

export const keepView = (projectId: string, page: string, view: TimelineView) => void views.set(`${projectId}/${page}`, view);
/** How to open `page` of a project gone back to; undefined for one opened otherwise, which opens as it always did. */
export const viewToRestore = (projectId: string | undefined, page: string): TimelineView | undefined => (projectId && back === projectId ? views.get(`${projectId}/${page}`) : undefined);
export const goingBackTo = (projectId: string | null) => {
  back = projectId;
};

/** Audio edit open on a project's Dub page. */
export const noteAudioEdit = (projectId: string, open: boolean) => void (open ? audioEdit.add(projectId) : audioEdit.delete(projectId));
export const leftInAudioEdit = (projectId: string) => audioEdit.has(projectId);
export const wasInAudioEdit = (projectId: string) => back === projectId && audioEdit.has(projectId);

/** Closed from the menu: opened again, it opens as any project does. */
export const forgetPlace = (projectId: string) => {
  for (const key of [...views.keys()]) if (key.startsWith(`${projectId}/`)) views.delete(key);
  audioEdit.delete(projectId);
  if (back === projectId) back = null;
};
