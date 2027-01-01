/*
 * The user's own shortcuts (Studio step 2, 2026-12-30), as Resolve's Keyboard
 * Customization. Every part of the editor reads its keys itself, so nothing
 * there changes: a key the user gave to a command is turned into that
 * command's own key before anyone hears it, and a key a command no longer has
 * does nothing. Kept on this computer, for every project.
 */

export interface Command {
  id: string;
  group: string;
  name: string;
  /** Its key as Dhvani has it, which is Resolve's where Resolve has one: "Ctrl+Shift+B". */
  key: string;
}

const list = (group: string, rows: [string, string, string][]): Command[] => rows.map(([id, name, key]) => ({ id, group, name, key }));

export const COMMANDS: Command[] = [
  ...list('Playing', [
    ['play', 'Play or pause', 'Space'],
    ['back', 'Play backwards (again: faster)', 'J'],
    ['stop', 'Stop', 'K'],
    ['on', 'Play forwards (again: faster; a dub line picked: lock it)', 'L'],
    ['frameBack', 'A frame back, or the line before', 'Left'],
    ['frameOn', 'A frame on, or the line after', 'Right'],
    ['secondBack', 'A second back', 'Shift+Left'],
    ['secondOn', 'A second on', 'Shift+Right'],
    ['cutBack', 'To the cut before', 'Up'],
    ['cutOn', 'To the next cut', 'Down'],
    ['start', 'To the start', 'Home'],
    ['end', 'To the end', 'End'],
    ['fromLine', 'Play from the picked line', '/'],
    ['loop', 'Play In to Out over and over', 'Ctrl+/'],
    ['slower', 'Slower', '['],
    ['faster', 'Faster', ']'],
    ['normal', 'Back to 1×', '\\'],
    ['listenedBack', 'Back to where you were listening', 'Alt+Left'],
    ['listenedOn', 'Forward again', 'Alt+Right'],
    ['scrub', 'Sound while dragging the playhead', 'Shift+S'],
  ]),
  ...list('Cutting and trimming', [
    ['select', 'Select tool (a dub line picked: align it)', 'A'],
    ['blade', 'Blade tool', 'B'],
    ['cut', 'Cut the video at the playhead', 'Ctrl+B'],
    ['cutAll', 'Cut every track at the playhead', 'Ctrl+Shift+B'],
    ['split', 'Split what is picked', 'S'],
    ['join', 'Join with its other half', 'G'],
    ['trimMode', 'Trim mode (a dub line picked: Retake)', 'T'],
    ['trimStart', 'Start it at the playhead', 'Shift+['],
    ['trimEnd', 'End it at the playhead', 'Shift+]'],
    ['hold', 'Hold everything after the playhead', 'Y'],
    ['delete', 'Delete', 'Delete'],
    ['ripple', 'Ripple delete: what is after it moves up', 'Shift+Delete'],
    ['duplicate', 'Duplicate', 'Ctrl+D'],
    ['nudgeBack', 'Nudge back', ','],
    ['nudgeOn', 'Nudge on', '.'],
    ['nudgeBackMore', 'Nudge back, 10 steps', 'Shift+,'],
    ['nudgeOnMore', 'Nudge on, 10 steps', 'Shift+.'],
    ['swapBack', 'Swap with the one before', 'Ctrl+Shift+,'],
    ['swapOn', 'Swap with the one after', 'Ctrl+Shift+.'],
  ]),
  ...list('Putting clips in', [
    ['in', 'In here (a dub line picked: use the original)', 'I'],
    ['out', 'Out here', 'O'],
    ['clearRange', 'Clear In and Out', 'Alt+X'],
    ['insert', 'Insert', 'F9'],
    ['overwrite', 'Overwrite', 'F10'],
    ['replace', 'Replace', 'F11'],
    ['fit', 'Fit to Fill', 'Shift+F11'],
    ['top', 'Place on top', 'F12'],
    ['matchFrame', 'Match frame', 'F'],
    ['viewer', 'Source or Program viewer', 'Q'],
  ]),
  ...list('Clips', [
    ['switch', 'Clip off or on (a dub line picked: split at pauses)', 'D'],
    ['mute', 'Mute', 'M'],
    ['dissolve', 'Cross dissolve at the cut', 'Ctrl+T'],
    ['freeze', 'Freeze frame', 'Shift+R'],
    ['speed', 'Back to 100 % speed', 'Ctrl+R'],
    ['takes', 'Takes of the picked clip', 'Alt+T'],
    ['nest', 'What is picked on a timeline of its own', 'Ctrl+Shift+G'],
    ['generate', 'Generate at the playhead', 'Shift+G'],
  ]),
  ...list('Timeline', [
    ['snap', 'Snap', 'N'],
    ['link', 'Link: the dub and the captions go along', 'Ctrl+Shift+L'],
    ['zoomIn', 'Zoom in', '='],
    ['zoomOut', 'Zoom out', '-'],
    ['whole', 'Whole track, and back', 'Shift+Z'],
    ['marker', 'Marker at the playhead', 'Shift+M'],
    ['markerBack', 'Previous marker', 'Shift+Up'],
    ['markerOn', 'Next marker', 'Shift+Down'],
    ['captions', 'Captions panel', 'Shift+C'],
    ['onlyPicked', 'Only the picked tracks in sight, and back', 'Shift+H'],
    ['lines', 'Track volume lines', 'Alt+V'],
  ]),
  ...list('Color page', [
    ['nodeAfter', 'A node after the picked one', 'Alt+S'],
    ['nodeBeside', 'A node beside it (parallel)', 'Alt+P'],
    ['nodeOver', 'A node over it (layer)', 'Alt+L'],
    ['nodeOutside', 'A node for what is outside it', 'Alt+O'],
  ]),
];

const byId = new Map(COMMANDS.map((c) => [c.id, c]));
export const commandOf = (id: string) => byId.get(id);

/** Command → key where it is not Dhvani's own; null: it has none. */
export type OwnKeys = Record<string, string | null>;

/* ---------- Keys written down ---------- */

/** Keys that print a sign: their place on the keyboard, the sign, and the one with Shift. */
const SIGNS: [string, string, string][] = [
  ['Backquote', '`', '~'], ['Minus', '-', '_'], ['Equal', '=', '+'], ['BracketLeft', '[', '{'], ['BracketRight', ']', '}'], ['Backslash', '\\', '|'],
  ['Semicolon', ';', ':'], ['Quote', "'", '"'], ['Comma', ',', '<'], ['Period', '.', '>'], ['Slash', '/', '?'],
];
const DIGITS = ')!@#$%^&*(';
const NAMED: Record<string, string> = { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down' };
const ORDER = ['Ctrl', 'Alt', 'Shift'];

type KeyLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/** The key of an event as it is written here; null for a Ctrl, Shift or Alt alone and for a key nobody can name. */
export const chordOf = (e: KeyLike): string | null => {
  const base = /^Key[A-Z]$/.test(e.code)
    ? /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : e.code[3]
    : /^Digit\d$/.test(e.code)
      ? e.code[5]
      : SIGNS.find(([code]) => code === e.code)?.[1] ?? NAMED[e.key] ?? (/^(F\d{1,2}|Home|End|PageUp|PageDown|Insert|Delete|Backspace|Tab|Enter|Escape)$/.test(e.key) ? e.key : null);
  if (!base) return null;
  return [...((e.ctrlKey || e.metaKey) ? ['Ctrl'] : []), ...(e.altKey ? ['Alt'] : []), ...(e.shiftKey ? ['Shift'] : []), base].join('+');
};

const partsOf = (chord: string) => {
  const mods = ORDER.filter((m) => chord.startsWith(`${m}+`) || chord.includes(`+${m}+`));
  return { mods, base: chord.slice(mods.reduce((n, m) => n + m.length + 1, 0)) };
};

/** What a press of `chord` tells a page: what the editor's own handlers look at. */
export const eventOf = (chord: string): Pick<KeyboardEventInit, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey'> => {
  const { mods, base } = partsOf(chord);
  const shiftKey = mods.includes('Shift');
  const sign = SIGNS.find(([, plain]) => plain === base);
  const named = Object.entries(NAMED).find(([, name]) => name === base)?.[0];
  const [key, code] = /^[A-Z]$/.test(base)
    ? [shiftKey ? base : base.toLowerCase(), `Key${base}`]
    : /^\d$/.test(base)
      ? [shiftKey ? DIGITS[Number(base)] : base, `Digit${base}`]
      : sign
        ? [sign[shiftKey ? 2 : 1], sign[0]]
        : [named ?? base, base === 'Space' ? 'Space' : named ?? base];
  return { key, code, ctrlKey: mods.includes('Ctrl'), altKey: mods.includes('Alt'), shiftKey };
};

const SHOWN: Record<string, string> = { Left: '←', Right: '→', Up: '↑', Down: '↓', Delete: 'Del', '-': '−' };
/** As the user reads it: "Ctrl + Shift + B". */
export const showChord = (chord: string): string => {
  const { mods, base } = partsOf(chord);
  return [...mods, SHOWN[base] ?? base].join(' + ');
};

/* ---------- Which key is whose ---------- */

/** Keys that stay what they are: the whole app's, and those the browser or Windows keeps. */
const KEPT: Record<string, string> = {
  'Ctrl+Z': 'Undo', 'Ctrl+Shift+Z': 'Redo', 'Ctrl+Y': 'Redo', 'Ctrl+C': 'Copy', 'Ctrl+X': 'Cut', 'Ctrl+V': 'Paste', 'Ctrl+A': 'Pick everything', 'Ctrl+K': 'the tools list', 'Ctrl+F': 'Find',
  'Ctrl+1': 'a page of the app', 'Ctrl+2': 'a page of the app', 'Ctrl+3': 'a page of the app', Escape: 'Let go or close', Enter: 'OK', Tab: 'the next box', F2: 'Rename', F5: 'Reload', 'Shift+F10': 'the right-click menu',
  'Ctrl+W': 'the browser', 'Ctrl+N': 'the browser', 'Ctrl+Shift+N': 'the browser', 'Ctrl+Shift+T': 'the browser', 'Ctrl+Tab': 'the browser', 'Ctrl+Shift+W': 'the browser', 'Alt+Tab': 'Windows', 'Alt+F4': 'Windows', 'Ctrl+Alt+Delete': 'Windows',
};
export const keptFor = (chord: string): string | null => KEPT[chord] ?? null;

export const keyOf = (id: string, own: OwnKeys): string | null => (id in own ? own[id] : byId.get(id)?.key ?? null);
/** Whose key it is now. */
export const commandAt = (chord: string, own: OwnKeys): Command | null => COMMANDS.find((c) => keyOf(c.id, own) === chord) ?? null;

/** `id` given `chord` (null: none); the command that had it goes without. */
export const giveKey = (own: OwnKeys, id: string, chord: string | null): { own: OwnKeys; from: Command | null } => {
  const next = { ...own };
  const from = chord ? commandAt(chord, own) : null;
  if (from && from.id !== id) next[from.id] = null;
  next[id] = chord;
  for (const c of COMMANDS) if (next[c.id] === c.key) delete next[c.id];
  return { own: next, from: from && from.id !== id ? from : null };
};

/** Saved keys made safe: commands there are, keys that can be written, no key twice. */
export const cleanOwnKeys = (raw: unknown): OwnKeys => {
  let own: OwnKeys = {};
  if (!raw || typeof raw !== 'object') return own;
  for (const [id, chord] of Object.entries(raw as Record<string, unknown>)) {
    if (!byId.has(id) || (chord !== null && (typeof chord !== 'string' || keptFor(chord) || chordOf({ metaKey: false, ...eventOf(chord) } as KeyLike) !== chord))) continue;
    own = giveKey(own, id, chord as string | null).own;
  }
  return own;
};

/** Another editor's keys, for hands that know them. Only what differs from Resolve's. */
export const KEY_SETS: { id: string; name: string; own: OwnKeys }[] = [
  { id: 'resolve', name: 'DaVinci Resolve', own: {} },
  {
    id: 'premiere',
    name: 'Premiere Pro',
    own: {
      select: 'V', blade: 'C', cut: 'Ctrl+Shift+K', cutAll: 'Ctrl+Alt+K', trimMode: 'Shift+T', trimStart: 'Q', trimEnd: 'W', insert: ',', overwrite: '.', snap: 'S', split: 'Alt+S', viewer: 'Alt+Q',
      nudgeBack: 'Alt+,', nudgeOn: 'Alt+.', dissolve: 'Ctrl+D', duplicate: 'Ctrl+Shift+/', link: 'Ctrl+L', whole: '\\', normal: 'Alt+\\', marker: 'M', mute: 'Alt+M', markerBack: 'Ctrl+Shift+M', markerOn: 'Shift+M',
      switch: 'Shift+E', clearRange: 'Ctrl+Shift+X', speed: 'Alt+R', nodeAfter: 'Alt+N', start: 'Home', end: 'End',
    },
  },
  {
    id: 'final',
    name: 'Final Cut Pro',
    own: { insert: 'W', overwrite: 'D', top: 'Q', viewer: 'Alt+Q', switch: 'V', trimMode: 'T', blade: 'B', select: 'A', whole: 'Shift+Z', marker: 'M', mute: 'Alt+M', nest: 'Alt+G', trimStart: 'Alt+[', trimEnd: 'Alt+]', ripple: 'Delete', delete: 'Shift+Delete' },
  },
];
/** Which of them the keys are now; null when they are the user's own. */
export const keySetOf = (own: OwnKeys): string | null => {
  const same = (a: OwnKeys, b: OwnKeys) => COMMANDS.every((c) => keyOf(c.id, a) === keyOf(c.id, b));
  return KEY_SETS.find((s) => same(cleanOwnKeys(s.own), own))?.id ?? null;
};

/* ---------- Kept, and heard ---------- */

const STORE = 'dhvani.ownKeys';
let now: OwnKeys | null = null;
const heard = new Set<() => void>();
export const ownKeys = (): OwnKeys => {
  if (!now) {
    try {
      now = cleanOwnKeys(JSON.parse(localStorage.getItem(STORE) ?? '{}'));
    } catch {
      now = {};
    }
  }
  return now;
};
export const setOwnKeys = (own: OwnKeys) => {
  now = cleanOwnKeys(own);
  try {
    if (Object.keys(now).length > 0) localStorage.setItem(STORE, JSON.stringify(now));
    else localStorage.removeItem(STORE);
  } catch {
    // Not kept: they last until Dhvani closes.
  }
  heard.forEach((f) => f());
};
export const onOwnKeys = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** What a press means now: the command's own key to press instead, `off` when the key is nobody's any more, null to let it be. */
export const translate = (chord: string, own: OwnKeys): string | 'off' | null => {
  if (Object.keys(own).length === 0) return null;
  const to = commandAt(chord, own);
  if (to) return to.key === chord ? null : to.key;
  return COMMANDS.some((c) => c.key === chord) ? 'off' : null;
};

/** A hint's key ("Ctrl B", "Shift + [") as it is now. */
export const ownHint = (hint: string | undefined): string | undefined => {
  if (!hint) return hint;
  const own = ownKeys();
  if (Object.keys(own).length === 0) return hint;
  const plain = (s: string) => s.replace(/[\s+]+/g, ' ').toLowerCase();
  const c = COMMANDS.find((x) => plain(showChord(x.key)) === plain(hint) || plain(x.key) === plain(hint));
  if (!c || !(c.id in own)) return hint;
  const key = own[c.id];
  return key ? showChord(key) : undefined;
};

const made = new WeakSet<Event>();
/** A key press made here from the user's own key: as much theirs as the press itself. */
export const isOwnKey = (e: Event | undefined | null): boolean => Boolean(e && made.has(e));

let users = 0;
let stop: (() => void) | null = null;
const typing = (t: HTMLElement | null) => Boolean(t && (t.tagName === 'INPUT' ? (t as HTMLInputElement).type !== 'range' && (t as HTMLInputElement).type !== 'checkbox' : t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable));

/**
 * The keys are the user's own while a timeline is on screen: call it when one
 * comes, and the function it gives when it goes. Heard on the way down to the
 * window, before every reader inside it.
 */
export const hearOwnKeys = (): (() => void) => {
  users++;
  if (!stop) {
    const down = new Map<string, string>();
    const send = (type: 'keydown' | 'keyup', e: KeyboardEvent, chord: string) => {
      const next = new KeyboardEvent(type, { ...eventOf(chord), repeat: e.repeat, bubbles: true, cancelable: true, composed: true });
      made.add(next);
      (e.target ?? document.body).dispatchEvent(next);
    };
    const press = (e: KeyboardEvent) => {
      if (made.has(e) || !e.isTrusted || typing(e.target as HTMLElement | null)) return;
      // Motion has keys of its own, and an open window waits for its answer.
      if (document.querySelector('.ms-root') || document.querySelector('[role="dialog"][aria-modal="true"]:not([aria-label="Video edit"])')) return;
      const chord = chordOf(e);
      const to = chord && translate(chord, ownKeys());
      if (!to) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (to === 'off') return;
      down.set(e.code, to);
      send('keydown', e, to);
    };
    const lift = (e: KeyboardEvent) => {
      const to = down.get(e.code);
      if (made.has(e) || !to) return;
      down.delete(e.code);
      send('keyup', e, to);
    };
    // On the document's own window but before the page's readers: they are on the window too, so this one is put there first (index.tsx).
    presses.add(press);
    lifts.add(lift);
    stop = () => {
      presses.delete(press);
      lifts.delete(lift);
    };
  }
  let left = false;
  return () => {
    if (left) return;
    left = true;
    if (--users === 0) {
      stop?.();
      stop = null;
    }
  };
};
const presses = new Set<(e: KeyboardEvent) => void>();
const lifts = new Set<(e: KeyboardEvent) => void>();
/** Put on the window before the app draws anything, so that these come before every other reader of keys. */
export const firstOnKeys = (w: Window = window) => {
  w.addEventListener('keydown', (e) => presses.forEach((f) => f(e)), true);
  w.addEventListener('keyup', (e) => lifts.forEach((f) => f(e)), true);
};
