/*
 * The one Export window (docs/export-mac-mock.html, Mock A, 2026-12-23): which
 * of its seven pages is in view, and which have been opened since the window
 * was. A page opened once stays until the window closes, so what is typed or
 * picked on it is kept and a file being made goes on while another is looked at.
 */

export type ExportKind = 'video' | 'davinci' | 'srt' | 'audio' | 'edl' | 'project' | 'queue';

export const EXPORT_KINDS: ExportKind[] = ['video', 'davinci', 'srt', 'audio', 'edl', 'project', 'queue'];

export interface ExportView {
  /** The page in view; null while the window is shut. */
  kind: ExportKind | null;
  /** Every page opened since the window was, the one in view among them. */
  opened: ExportKind[];
  /** The window is on its way out: the pages stay until it is gone. */
  closing: boolean;
}

export const SHUT: ExportView = { kind: null, opened: [], closing: false };

/** The page asked for, in view; the others opened before stay as they are. */
export const showPage = (view: ExportView, kind: ExportKind): ExportView => {
  // Opened again while the last one was still going: a fresh window.
  const before = view.closing ? [] : view.opened;
  return { kind, opened: before.includes(kind) ? before : [...before, kind], closing: false };
};

/**
 * A page opened behind the one in view: the render queue makes a file on Video
 * while its own list stays. With the window shut it is simply shown.
 */
export const openBehind = (view: ExportView, kind: ExportKind): ExportView => {
  if (view.kind === null || view.closing) return showPage(view, kind);
  return view.opened.includes(kind) ? view : { ...view, opened: [...view.opened, kind] };
};

/** One page is done with. The window goes when it was the one in view. */
export const dropPage = (view: ExportView, kind: ExportKind): ExportView => {
  if (!view.opened.includes(kind)) return view;
  if (view.kind === kind) return { ...view, closing: true };
  return { ...view, opened: view.opened.filter((k) => k !== kind) };
};

/** Another project, or another step: every page of the last one goes. The render queue is of no project, so it stays. */
export const leaveProject = (view: ExportView): ExportView => {
  if (view.kind === null) return view;
  if (view.kind === 'queue' && !view.closing) return view.opened.length === 1 ? view : { ...view, opened: ['queue'] };
  return SHUT;
};

/** The tab `step` places on from `from` that can be opened, round the ends; `from` itself when no other can. */
export const nextTab = (from: ExportKind, step: 1 | -1, off: Partial<Record<ExportKind, string>>): ExportKind => {
  const at = EXPORT_KINDS.indexOf(from);
  for (let n = 1; n < EXPORT_KINDS.length; n++) {
    const kind = EXPORT_KINDS[(at + step * n + EXPORT_KINDS.length * n) % EXPORT_KINDS.length];
    if (!off[kind]) return kind;
  }
  return from;
};
