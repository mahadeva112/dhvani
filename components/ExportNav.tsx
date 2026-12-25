import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { LIST_KINDS, SHUT, dropPage, isListed, leaveProject, openBehind, openTicked, showPage, type ExportKind, type ExportView, type ListKind } from '../services/exportView';
import { flipKind, flipPick, forNextTime, keepTicks, picksOf, readTicks, type Ticks } from '../services/exportTicks';
import { clearRun, currentRun, startRun, stopRun, subscribeRun, type ExportJob, type Made } from '../services/exportRun';
import { exportPlace, keepFolder, startPlace, type MakeAt } from '../services/exportPlace';

export type { ExportKind, ListKind };

/*
 * One Export window (docs/export-one-page-mock.html, 2026-12-24). At its left,
 * everything the dub can be saved as, with a tick each: the video, the
 * subtitles, the dub's sound, DaVinci Resolve, the project, the script, the cut
 * list. Beside it, the settings of the one in view. One name, one folder and
 * one Export button for all that is ticked. The window itself is
 * ExportFrame.tsx, drawn once by App.
 *
 * Each of them stays a component of its own, where its data is: the MP4 inside
 * Video edit, the others on the Dub step, the queue in App. It draws its
 * settings into the window through ExportPage, and says there which files it
 * can make. This file holds what they share: which is in view, what is ticked,
 * and which files that makes.
 */

export interface ExportNav {
  /** The project and its dub language, under the window's name. */
  title: string;
  /** What its files are called, without a type: "talk - Hindi". */
  name: string;
  /** Why a kind cannot be exported now; one left out can be. */
  off: Partial<Record<ExportKind, string>>;
}

/** One file a kind can make. */
export interface ExportFile {
  id: string;
  /** Its format: "WAV". */
  tag: string;
  title: string;
  hint?: string;
  /** A speaker's colour. */
  dot?: string;
  tip?: string;
  /** Its name, with its type, from the one given at the window's foot. */
  name: (base: string) => string;
  /** How many files it is, when it is a folder of them. */
  count?: number;
  make: (at: MakeAt) => Promise<Made>;
}

/** What a kind says of itself while it is open. */
interface Offer {
  files: ExportFile[];
  /** One line under its name in the list. */
  about: string | null;
  /** Why its files cannot be made yet. */
  blocked: string | null;
  /** Puts its files in the render queue instead, and answers what to say of it. */
  queue?: () => string;
}

const CLOSE_MS = 340;
const NO_TICKS: Ticks = { on: [], picks: {} };

let nav: ExportNav | null = null;
let view: ExportView = SHUT;
/** A dub is on screen, or came while the window was open (the queue opens its projects): there is a list to export from. Without one, from Tools, it is the render queue alone. */
let withDub = false;
let ticks: Ticks = NO_TICKS;
/** The ticks are last time's, not touched yet. */
let lastTime = false;
/** Opened for one kind only (the DaVinci button, Save the dub): that is not what Export starts with next time. */
let onlyKind: ListKind | null = null;
let slots: Partial<Record<ExportKind, { page: HTMLElement; foot: HTMLElement | null }>> = {};
let offers: Partial<Record<ListKind, Offer>> = {};
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

const canExport = (kind: ListKind) => !nav?.off[kind];

const setView = (next: ExportView) => {
  // The ticked ones are opened with the list: only they know their files.
  const whole = isListed(next.kind) && withDub ? openTicked(next, ticks.on.filter(canExport)) : next;
  if (whole === view) return;
  view = whole;
  clearTimeout(closeTimer);
  if (view.closing) closeTimer = setTimeout(() => setView(SHUT), CLOSE_MS);
  if (view.kind === null) clearRun();
  tell();
};

/** The Dub step sets this while it has a dub, and null when it goes. */
export const setExportNav = (next: ExportNav | null) => {
  nav = next;
  if (nav) withDub = true;
  tell();
};
export const useExportNav = () => useSyncExternalStore(subscribe, () => nav);
export const useExportView = () => useSyncExternalStore(subscribe, () => view);
/** Whether the window was opened with a dub on screen, so there is a list to export from. */
export const useExportWithDub = () => useSyncExternalStore(subscribe, () => withDub);
export const useExportTicks = () => useSyncExternalStore(subscribe, () => ticks);
export const useTicksFromLastTime = () => useSyncExternalStore(subscribe, () => lastTime);
export const useExportOffers = () => useSyncExternalStore(subscribe, () => offers);
export const useExportRun = () => useSyncExternalStore(subscribeRun, currentRun);

/**
 * Opens the window on a kind, or goes to it. `only`: opened for that kind (the
 * DaVinci button, Save the dub), so it alone is ticked; without it the ticks
 * are last time's.
 */
export const showExport = (kind: ExportKind, { only = false }: { only?: boolean } = {}) => {
  if (view.kind === null || view.closing) {
    withDub = nav !== null;
    const last = readTicks();
    const first = isListed(kind) ? [kind] : kind === 'cues' ? (['srt'] as ListKind[]) : [];
    // An MP4 an AI app is having made goes on without the window: it is shown, not stopped.
    onlyKind = only ? first[0] ?? null : null;
    // Last time's, when this project can make any of it.
    lastTime = !only && last !== null && last.on.some(canExport);
    ticks = lastTime ? last! : { on: first, picks: last?.picks ?? {} };
    if (!currentRun()?.going) clearRun();
    startPlace(nav?.name ?? '');
  }
  setView(showPage(view, kind));
};
/** The Export button: on last time's first tick, or on `first` when nothing was exported yet. */
export const showExportAgain = (first: ListKind) => showExport(readTicks()?.on.find(canExport) ?? first);
/** Opens one without leaving what is in view (the render queue making a file). */
export const openExportBehind = (kind: ListKind) => (view.kind === null || view.closing ? showExport(kind, { only: true }) : setView(openBehind(view, kind)));
/** One is done with; the window goes too when it was the one in view. */
export const dropExport = (kind: ExportKind) => setView(dropPage(view, kind));
/** Another project or step: its files go at once. */
export const leaveExport = () => setView(leaveProject(view));
/** Opens the render queue from anywhere. */
export const openRenderQueue = () => showExport('queue');

/* Ticks */

const setTicks = (next: Ticks) => {
  ticks = next;
  lastTime = false;
  if (isListed(view.kind) && !view.closing) view = openTicked(view, ticks.on.filter(canExport));
  tell();
};
/** Ticks a kind, or takes its tick off. */
export const flipListed = (kind: ListKind) => setTicks(flipKind(ticks, kind));
/** Ticks one file of a kind, or takes its tick off. `there`: every file it can make. */
export const flipFile = (kind: ListKind, id: string, there: string[]) => setTicks(flipPick(ticks, kind, id, there));
/** Which files are picked, set outright (Video's presets follow its settings). */
export const pickFiles = (kind: ListKind, ids: string[]) => {
  const now = ticks.picks[kind];
  if (now && now.length === ids.length && now.every((id, i) => id === ids[i])) return;
  ticks = { ...ticks, picks: { ...ticks.picks, [kind]: ids } };
  tell();
};

/** The files a kind makes as it is ticked now; none when it is not. */
export const pickedFiles = (kind: ListKind, of: Ticks, offer: Offer | undefined): ExportFile[] => {
  if (!of.on.includes(kind) || !offer) return [];
  const ids = picksOf(of, kind, offer.files.map((f) => f.id));
  return offer.files.filter((f) => ids.includes(f.id));
};

/** Makes everything that is ticked, one after another. */
export const startExport = () => {
  const kinds = ticks.on.filter(canExport);
  const base = exportPlace().name.trim();
  const folder = exportPlace().folder.trim();
  const jobs: ExportJob[] = kinds.flatMap((kind) =>
    pickedFiles(kind, ticks, offers[kind]).map((file) => {
      const name = file.name(base);
      return { kind, name, count: file.count, make: (ctx) => file.make({ ...ctx, name, folder }) };
    })
  );
  const there = Object.fromEntries(kinds.map((kind) => [kind, offers[kind]?.files.map((f) => f.id)]));
  const next = forNextTime(ticks, there);
  // One this project cannot make keeps its tick for the next that can. Opened for one kind only, the rest stay as they were.
  const forOne = onlyKind !== null && ticks.on.length === 1 && ticks.on[0] === onlyKind;
  keepTicks(forOne ? { on: readTicks()?.on ?? [], picks: next.picks } : next);
  keepFolder();
  // The memory looks at what is made of each project (components/useAppMemory.ts).
  if (!forOne) window.dispatchEvent(new CustomEvent('dhvani:exported', { detail: { ticks: next, files: kinds.flatMap((kind) => pickedFiles(kind, ticks, offers[kind]).map((f) => f.title)) } }));
  return startRun(jobs);
};

/* The parts of the window */

/** What an open one does as the window closes. */
const closers = new Map<ExportKind, () => void>();

/** Shuts the window, after asking about files still being made. False when the user stays. */
export const closeExport = (): boolean => {
  if (view.kind === null || view.closing) return true;
  if (currentRun()?.going) {
    if (!window.confirm('Stop making the files?')) return false;
    stopRun();
  }
  for (const kind of view.opened) closers.get(kind)?.();
  setView({ ...view, closing: true });
  return true;
};

/** The window hands each its place as it is drawn. */
export const setExportSlot = (kind: ExportKind, slot: { page: HTMLElement; foot: HTMLElement | null } | null) => {
  const { [kind]: _was, ...rest } = slots;
  slots = slot ? { ...rest, [kind]: slot } : rest;
  tell();
};

/** Whether one has its place in the window yet: for one that measures itself as it opens. */
export const useExportSlotReady = (kind: ExportKind) => useSyncExternalStore(subscribe, () => Boolean(slots[kind]));

const sameOffer = (a: Offer | undefined, b: Offer) =>
  a !== undefined &&
  a.about === b.about &&
  a.blocked === b.blocked &&
  Boolean(a.queue) === Boolean(b.queue) &&
  a.files.length === b.files.length &&
  a.files.every((f, i) => f.id === b.files[i].id && f.title === b.files[i].title && f.count === b.files[i].count);

/** Says which files a kind can make, for as long as it is open. */
const useOffer = (kind: ListKind | null, offer: Offer) => {
  // Every drawing leaves its newest `make`; the window is only told when what it shows changed.
  useLayoutEffect(() => {
    if (!kind) return;
    if (sameOffer(offers[kind], offer)) {
      offers[kind] = offer;
      return;
    }
    offers = { ...offers, [kind]: offer };
    tell();
  });
  useLayoutEffect(() => {
    if (!kind) return;
    return () => {
      const { [kind]: _was, ...rest } = offers;
      offers = rest;
      tell();
    };
  }, [kind]);
};

/** One line on the files ticked of a kind: the one there is, or how many. */
export const useAbout = (kind: ListKind, files: ExportFile[]): string | null => {
  const picked = pickedFiles(kind, useExportTicks(), { files, about: null, blocked: null });
  return picked.length === 0 ? null : picked.length === 1 ? `${picked[0].title} · ${picked[0].tag}` : `${picked.length} files`;
};

const NO_FILES: ExportFile[] = [];

/** One part of the Export window, drawn from wherever its data is. */
export const ExportPage: React.FC<{
  kind: ExportKind;
  /** What it can make: which of them are made is up to the ticks. */
  files?: ExportFile[];
  /** One line on what it makes, under its name in the list. */
  about?: string | null;
  /** Why it cannot make them yet. */
  blocked?: string | null;
  /** Puts its files in the render queue instead, and answers what to say of it. */
  queue?: () => string;
  /** The bar at the window's foot, for one that takes the whole window. */
  footer?: React.ReactNode;
  /** Runs as the window closes. */
  onClose?: () => void;
  children?: React.ReactNode;
}> = ({ kind, files = NO_FILES, about = null, blocked = null, queue, footer, onClose, children }) => {
  const slot = useSyncExternalStore(subscribe, () => slots[kind]);
  useOffer(isListed(kind) ? kind : null, { files, about, blocked, queue });
  const latest = useRef(onClose);
  latest.current = onClose;
  useLayoutEffect(() => {
    closers.set(kind, () => latest.current?.());
    return () => {
      closers.delete(kind);
    };
  }, [kind]);
  if (!slot) return null;
  return (
    <>
      {createPortal(children, slot.page)}
      {footer && slot.foot && createPortal(footer, slot.foot)}
    </>
  );
};

/** Every kind ticked that this project can make. */
export const tickedHere = (of: Ticks, here: ExportNav | null) => LIST_KINDS.filter((k) => of.on.includes(k) && !here?.off[k]);
