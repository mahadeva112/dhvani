/*
 * The one Export window (docs/export-one-page-mock.html, 2026-12-24): a list of
 * what the dub can be saved as, ticked, with the settings of the one in view
 * beside it. This is the rule of which is in view and which are opened: one
 * opened stays until the window closes, so what is picked in it is kept, and a
 * ticked one is opened too, since only it knows its files.
 */

/** What can be ticked, in the list's order. */
export type ListKind = 'video' | 'srt' | 'audio' | 'davinci' | 'project' | 'script' | 'edl';
/** `cues`: the subtitles large, to check and edit. `queue`: the videos to make later. Both take the whole window. */
export type ExportKind = ListKind | 'cues' | 'queue';

export const LIST_KINDS: ListKind[] = ['video', 'srt', 'audio', 'davinci', 'project', 'script', 'edl'];
export const isListed = (kind: ExportKind | null): kind is ListKind => kind !== null && (LIST_KINDS as string[]).includes(kind);

export interface ExportView {
  /** What is in view; null while the window is shut. */
  kind: ExportKind | null;
  /** The one of the list that was in view last: where Back goes from `cues` and `queue`. Null when they were opened on their own. */
  from: ListKind | null;
  /** Everything opened since the window was, the one in view among them. */
  opened: ExportKind[];
  /** The window is on its way out: what is open stays until it is gone. */
  closing: boolean;
}

export const SHUT: ExportView = { kind: null, from: null, opened: [], closing: false };

/** The one asked for, in view; the others opened before stay as they are. */
export const showPage = (view: ExportView, kind: ExportKind): ExportView => {
  // Opened again while the last one was still going: a fresh window.
  const before = view.closing ? SHUT : view;
  const opened = before.opened.includes(kind) ? before.opened : [...before.opened, kind];
  return { kind, from: isListed(kind) ? kind : before.from, opened, closing: false };
};

/** Opens the ticked ones behind the one in view, so their files are known. */
export const openTicked = (view: ExportView, kinds: ListKind[]): ExportView => {
  const more = kinds.filter((k) => !view.opened.includes(k));
  return view.kind === null || view.closing || more.length === 0 ? view : { ...view, opened: [...view.opened, ...more] };
};

/**
 * One opened behind the one in view: the render queue makes a file on Video
 * while its own list stays. With the window shut it is simply shown.
 */
export const openBehind = (view: ExportView, kind: ExportKind): ExportView => {
  if (view.kind === null || view.closing) return showPage(view, kind);
  return view.opened.includes(kind) ? view : { ...view, opened: [...view.opened, kind] };
};

/** One is done with. The window goes when it was the one in view. */
export const dropPage = (view: ExportView, kind: ExportKind): ExportView => {
  if (!view.opened.includes(kind)) return view;
  if (view.kind === kind) return { ...view, closing: true };
  return { ...view, from: view.from === kind ? null : view.from, opened: view.opened.filter((k) => k !== kind) };
};

/** Another project, or another step: everything of the last one goes. The render queue is of no project, so it stays. */
export const leaveProject = (view: ExportView): ExportView => {
  if (view.kind === null) return view;
  if (view.kind === 'queue' && !view.closing) return view.opened.length === 1 && view.from === null ? view : { ...view, from: null, opened: ['queue'] };
  return SHUT;
};

/** The one `step` places on from `from` in the list that can be opened, round the ends; `from` itself when no other can. */
export const nextKind = (from: ListKind, step: 1 | -1, off: Partial<Record<ExportKind, string>>): ListKind => {
  const at = LIST_KINDS.indexOf(from);
  for (let n = 1; n < LIST_KINDS.length; n++) {
    const kind = LIST_KINDS[(at + step * n + LIST_KINDS.length * n) % LIST_KINDS.length];
    if (!off[kind]) return kind;
  }
  return from;
};
