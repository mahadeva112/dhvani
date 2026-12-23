import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { SHUT, dropPage, leaveProject, openBehind, showPage, type ExportKind, type ExportView } from '../services/exportView';

export type { ExportKind };

/*
 * One Export window (Mock A, 2026-12-23, docs/export-mac-mock.html). Every way
 * a dub leaves the app (the MP4, DaVinci Resolve, subtitles, the audio, the cut
 * list, the project, the render queue) is a page of the same window, with its
 * tabs at the top. The window itself is ExportFrame.tsx, drawn once by App.
 *
 * Each page stays a component of its own, where its data is: the MP4 inside
 * Video edit, the audio on the Dub step, the queue in App. It draws itself into
 * the window through ExportPage. This file holds what they share: which page is
 * in view, which can be opened, and where in the window each one goes.
 */

export interface ExportNav {
  /** The project and its dub language, under the window's name. */
  title: string;
  /** Why a kind cannot be opened now; one left out can be. */
  off: Partial<Record<ExportKind, string>>;
  go: (kind: ExportKind) => void;
}

const CLOSE_MS = 340;

let nav: ExportNav | null = null;
let view: ExportView = SHUT;
/** Set as the window opens: opened with no dub on screen (from Tools), it is the render queue alone. */
let tabs = false;
let slots: Partial<Record<ExportKind, { page: HTMLElement; foot: HTMLElement }>> = {};
let shares: Partial<Record<ExportKind, number>> = {};
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

const setView = (next: ExportView) => {
  if (next === view) return;
  if (view.kind === null && next.kind !== null) tabs = nav !== null;
  view = next;
  clearTimeout(closeTimer);
  if (view.closing) closeTimer = setTimeout(() => setView(SHUT), CLOSE_MS);
  tell();
};

/** The Dub step sets this while it has a dub, and null when it goes. */
export const setExportNav = (next: ExportNav | null) => {
  nav = next;
  tell();
};
export const useExportNav = () => useSyncExternalStore(subscribe, () => nav);
export const useExportView = () => useSyncExternalStore(subscribe, () => view);
/** Whether the window was opened with a dub on screen, so its other pages are on offer. */
export const useExportTabs = () => useSyncExternalStore(subscribe, () => tabs);
export const useExportShares = () => useSyncExternalStore(subscribe, () => shares);

/** Opens the window on a page, or goes to it. */
export const showExport = (kind: ExportKind) => setView(showPage(view, kind));
/** Opens a page without leaving the one in view (the render queue making a file). */
export const openExportBehind = (kind: ExportKind) => setView(openBehind(view, kind));
/** A page is done with; the window goes too when it was the one in view. */
export const dropExport = (kind: ExportKind) => setView(dropPage(view, kind));
/** Another project or step: its pages go at once. */
export const leaveExport = () => setView(leaveProject(view));
/** Opens the render queue from anywhere. */
export const openRenderQueue = () => (nav ? nav.go('queue') : showExport('queue'));

/** What each open page says about closing: a question to ask first, and what to stop. */
const pages = new Map<ExportKind, { confirm: string | null; onClose?: () => void }>();

/** Shuts the window, after asking about a file still being made. False when the user stays. */
export const closeExport = (): boolean => {
  if (view.kind === null || view.closing) return true;
  const open = view.opened.flatMap((kind) => pages.get(kind) ?? []);
  for (const page of open) if (page.confirm && !window.confirm(page.confirm)) return false;
  open.forEach((page) => page.onClose?.());
  setView({ ...view, closing: true });
  return true;
};

/** The window hands each page its place as it is drawn. */
export const setExportSlot = (kind: ExportKind, slot: { page: HTMLElement; foot: HTMLElement } | null) => {
  const { [kind]: _was, ...rest } = slots;
  slots = slot ? { ...rest, [kind]: slot } : rest;
  tell();
};

/** Whether a page has its place in the window yet: for one that measures itself as it opens. */
export const useExportSlotReady = (kind: ExportKind) => useSyncExternalStore(subscribe, () => Boolean(slots[kind]));

/** One page of the Export window, drawn from wherever its data is. */
export const ExportPage: React.FC<{
  kind: ExportKind;
  /** The bar at the window's foot. */
  footer?: React.ReactNode;
  /** Asked before the window closes, such as while a file is being made. */
  confirmClose?: string | null;
  /** Runs as the window closes, after the question. */
  onClose?: () => void;
  /** How far a file being made is, 0 to 1: a ring on the page's tab. */
  share?: number | null;
  children: React.ReactNode;
}> = ({ kind, footer, confirmClose = null, onClose, share = null, children }) => {
  const slot = useSyncExternalStore(subscribe, () => slots[kind]);
  const latest = useRef(onClose);
  latest.current = onClose;
  useLayoutEffect(() => {
    pages.set(kind, { confirm: confirmClose, onClose: () => latest.current?.() });
    return () => {
      pages.delete(kind);
    };
  }, [kind, confirmClose]);
  useEffect(() => {
    if (share === null) return;
    shares = { ...shares, [kind]: share };
    tell();
    return () => {
      const { [kind]: _was, ...rest } = shares;
      shares = rest;
      tell();
    };
  }, [kind, share]);
  if (!slot) return null;
  return (
    <>
      {createPortal(children, slot.page)}
      {footer && createPortal(footer, slot.foot)}
    </>
  );
};
