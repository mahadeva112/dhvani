import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, CircleHelp, Download, Keyboard, ListFilter, Loader2, Minus, MoreHorizontal, Plus } from 'lucide-react';
import { togglePhonetic, usePhoneticSwitch } from './usePhoneticTyping';

/** Closes a small menu on a click outside it or on Escape. */
function useAwayClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A menu open inside this one (Show, the shortcuts in the ⋯) closes first, on its own.
      const own = ref.current?.querySelector('button');
      if ([...(ref.current?.querySelectorAll('[aria-expanded="true"]') ?? [])].some((el) => el !== own)) return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open, close]);
  return ref;
}

const menuPanel = 'absolute top-full z-50 mt-1.5 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-xl shadow-black/50';

/** A full-width row in Review's ⋯ menu: what it is on the left, its state on the right. */
export const menuRow =
  'w-full flex items-center justify-between gap-3 px-1.5 py-1.5 rounded-lg text-[13px] text-slate-300 hover:bg-slate-800/70 hover:text-slate-100 cursor-default';

/** A section name in Review's ⋯ menu. */
const MenuHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="px-1.5 pt-0.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">{children}</p>
);

/** An i beside a setting: what it means, on hover, so the menu stays short. */
const InfoTip: React.FC<{ title: string; detail: string }> = ({ title, detail }) => (
  <span className="group relative inline-flex">
    <span tabIndex={0} aria-label={`${title}: ${detail}`} className="w-[15px] h-[15px] rounded-full border border-slate-600 text-slate-400 text-[9.5px] font-bold flex items-center justify-center cursor-default">
      i
    </span>
    <span
      role="tooltip"
      className="pointer-events-none absolute left-0 top-full mt-1.5 z-50 w-60 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11.5px] leading-snug text-slate-300 shadow-xl shadow-black/50 invisible opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-hover:delay-200 group-focus-within:visible group-focus-within:opacity-100"
    >
      {detail}
    </span>
  </span>
);

/**
 * Review's toolbar is icons only (Mock B, 2026-11-27): each says what it is in
 * a tip under it on hover. Put it inside a `group relative` box with the button.
 */
export function ToolTip({ title, detail, keys, align = 'center' }: { title: React.ReactNode; detail?: React.ReactNode; keys?: string; align?: 'center' | 'right' }) {
  return (
    <span
      role="tooltip"
      className={`pointer-events-none absolute top-full mt-1.5 z-50 flex flex-col items-start gap-0.5 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11.5px] text-slate-300 shadow-xl shadow-black/50 invisible opacity-0 transition-opacity group-hover:visible group-hover:opacity-100 group-hover:delay-200 group-focus-within:visible group-focus-within:opacity-100 ${
        align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'
      }`}
    >
      <span className="flex items-center gap-1.5">
        <span className="font-semibold text-slate-100">{title}</span>
        {keys && <span className="font-mono text-[10px] text-slate-400 border border-slate-600 rounded px-1">{keys}</span>}
      </span>
      {detail && <span className="text-[11px] text-slate-400">{detail}</span>}
    </span>
  );
}

/** A toolbar icon button: grey, lit while on or open. */
export const toolIcon = (on: boolean) =>
  `relative w-[30px] h-7 rounded-[9px] flex items-center justify-center transition-colors cursor-default disabled:opacity-40 ${
    on ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
  }`;

/** A count in the corner of a toolbar icon: how many the choice on it shows. */
export const ToolCount: React.FC<{ n: number }> = ({ n }) => (
  <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-[3px] rounded-full bg-slate-600 text-slate-50 text-[9px] font-mono font-semibold leading-[14px] text-center tabular-nums">
    {n}
  </span>
);

/** Something to look at behind a toolbar icon (labels to check): one small amber dot. */
export const ToolDot: React.FC = () => <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-500/80" aria-hidden="true" />;

export interface ShowOption<T extends string> {
  id: T;
  label: string;
  count: number;
  /** Tailwind background for the option's dot; none for All. */
  dot?: string;
  /** A rule above this option. */
  divided?: boolean;
}

/**
 * Review's one filter: which lines the list shows, each choice with how many
 * lines it holds. The button is an icon: the lines' fit as a small grey bar,
 * a count in its corner while a choice other than All is on; the rest is in
 * its tip and its menu.
 */
export function ShowLinesMenu<T extends string>({
  value,
  options,
  onChange,
  bar,
  loading = false,
  footer,
  row = false,
}: {
  value: T;
  options: ShowOption<T>[];
  onChange: (id: T) => void;
  /** The colour bar on the button, once the fit is worked out. */
  bar?: React.ReactNode;
  /** The fit is being worked out: a spinner on the button in place of the bar. */
  loading?: boolean;
  /** Under the choices: how the fit was estimated, and what to do about it. */
  footer?: React.ReactNode;
  /** A full-width row (Review's ⋯ menu, Mock A 2026-12-07): "Show", then the choice and its count. */
  row?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useAwayClose(open, () => setOpen(false));
  const current = options.find((o) => o.id === value) ?? options[0];
  const filtered = value !== options[0].id;
  // The other problem choices with lines in them, for the tip.
  const others = options.slice(1).filter((o) => o.id !== value && o.count > 0 && o.dot);
  return (
    <div ref={ref} className="group relative">
      {row ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="true"
          aria-expanded={open}
          aria-label={`Show: ${current.label}, ${current.count}`}
          className={`${menuRow} ${open ? 'bg-slate-800 text-slate-100' : ''}`}
        >
          <span className="flex items-center gap-2">
            <ListFilter className="w-4 h-4 text-slate-400" /> Show
          </span>
          <span className="flex items-center gap-1.5">
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" aria-label="Working out the fit" /> : bar}
            {current.dot && <span className={`w-1.5 h-1.5 rounded-full ${current.dot}`} />}
            <span className={filtered ? 'text-slate-100' : ''}>{current.label}</span>
            <span className="font-mono text-[12px] text-slate-500 tabular-nums">{current.count}</span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="true"
          aria-expanded={open}
          aria-label={`Show: ${current.label}, ${current.count}`}
          className={toolIcon(open || filtered)}
        >
          {bar ?? (loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-label="Working out the fit" /> : <ListFilter className="w-4 h-4" />)}
          {filtered && <ToolCount n={current.count} />}
        </button>
      )}
      {!open && !row && (
        <ToolTip
          title="Show"
          detail={
            <>
              <span className="text-slate-200">
                {current.label} · {current.count}
              </span>
              {others.length > 0 && <span className="block">{others.map((o) => `${o.label} ${o.count}`).join(' · ')}</span>}
            </>
          }
        />
      )}
      {open && (
        <div className={`${menuPanel} right-0 w-72`} role="menu">
          {options.map((o) => (
            <React.Fragment key={o.id}>
              {o.divided && <div className="my-1 border-t border-edge" />}
              <button
                type="button"
                role="menuitemradio"
                aria-checked={o.id === value}
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] text-left cursor-default ${
                  o.id === value ? 'bg-slate-800 text-slate-100' : 'text-slate-300 hover:bg-slate-800/70'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${o.dot || 'bg-transparent'}`} />
                <span className="flex-1">{o.label}</span>
                <span className="font-mono text-[12px] text-slate-400 tabular-nums">{o.count}</span>
              </button>
            </React.Fragment>
          ))}
          {footer && (
            <>
              <div className="my-1 border-t border-edge" />
              {footer}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Two to four choices side by side, the one in use lit. */
function Choice<T extends string | number>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <span role="group" aria-label={label} className="inline-flex rounded-lg border border-edge overflow-hidden shrink-0">
      {options.map((o) => (
        <button
          key={String(o.id)}
          type="button"
          aria-pressed={o.id === value}
          onClick={() => onChange(o.id)}
          className={`px-2.5 py-1 text-[12.5px] cursor-default ${o.id === value ? 'bg-slate-100 text-slate-950 font-medium' : 'text-slate-300 hover:bg-slate-800'}`}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}

const Row: React.FC<{ label: string; info?: string; children: React.ReactNode }> = ({ label, info, children }) => (
  <div className="flex items-center justify-between gap-3 px-1.5 py-1.5">
    <span className="flex items-center gap-1.5 text-[13px] text-slate-300">
      {label}
      {info && <InfoTip title={label} detail={info} />}
    </span>
    {children}
  </div>
);

/** The Cues list's keys, as the hints button lists them: keys, what they do. */
const REVIEW_KEYS: { group: string; keys: [string[], string][] }[] = [
  {
    group: 'Cues',
    keys: [
      [['↵'], 'Typing a line: split it at the cursor'],
      [['Shift', '↵'], 'Typing a line: a new row in it'],
      [['Ctrl', '↵'], 'Split before the picked word (or at the playhead)'],
      [['Ctrl', 'B'], 'Adjust the cut with the next cue'],
      [['Alt', '← →'], 'Move the picked cut one word'],
      [['H'], 'Hear the picked cut'],
      [['Ctrl', 'M'], 'Join with the next cue'],
      [['Esc'], 'Let go of the picked cut'],
    ],
  },
  {
    group: 'Lines',
    keys: [
      [['Alt', '↓ ↑'], 'Next or previous line to fix'],
      [['Alt', '1 2'], 'Use that wording of the line'],
      [['Ctrl', 'G'], 'Phonetic typing on or off'],
    ],
  },
  {
    group: 'Script view',
    keys: [
      [['Ctrl', 'Space'], 'Play this line, or pause'],
      [['↵'], 'Go to the next line'],
      [['Alt', 'Shift', '↑↓'], 'Move the line up or down'],
      [['Ctrl', 'X', 'V'], 'Cut a line and paste it between two others'],
      [['Ctrl', 'drag'], 'Copy what is selected (drag alone moves it)'],
    ],
  },
  {
    group: 'List',
    keys: [
      [['Ctrl', 'F'], 'Find'],
      [['Ctrl', 'Z'], 'Undo'],
      [['Ctrl', 'Y'], 'Redo'],
    ],
  },
];

/**
 * Review's ? (2026-11-29): the list's keyboard shortcuts, kept out of the rows
 * until asked for (the user didn't want them drawn between the cues).
 */
/** Playing, for the ? when the video holds the play buttons and the player's own bar is gone. */
const PLAY_KEYS: { group: string; keys: [string[], string][] } = {
  group: 'Playing',
  keys: [
    [['Space'], 'Play or pause'],
    [['←', '→'], '5 s back or forward'],
    [[',', '.'], 'Previous or next cue'],
    [['L'], 'Loop the cue'],
    [['S'], 'Split the cue at the playhead'],
  ],
};

export function ReviewKeysHints({
  playing = false,
  label = false,
}: {
  /** Add the play keys: the player's own ? is not on screen. */
  playing?: boolean;
  /** "? Shortcuts" at the foot of Review's ⋯, opening upward (Mock A, 2026-12-07). */
  label?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const groups = playing ? [PLAY_KEYS, ...REVIEW_KEYS] : REVIEW_KEYS;
  const ref = useAwayClose(open, () => setOpen(false));
  return (
    <div ref={ref} className="group relative">
      {label ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className={`h-7 px-2.5 flex items-center gap-1.5 rounded-lg text-[12px] cursor-default ${open ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'}`}
        >
          <CircleHelp className="w-3.5 h-3.5" /> Shortcuts
        </button>
      ) : (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open} aria-label="Keyboard shortcuts" className={toolIcon(open)}>
          <CircleHelp className="w-4 h-4" />
        </button>
      )}
      {!open && !label && <ToolTip align="right" title="Keyboard shortcuts" />}
      {open && (
        <div
          role="dialog"
          aria-label="Keyboard shortcuts"
          className={`${label ? 'absolute bottom-full mb-1.5 z-50 max-h-[min(34rem,70vh)] overflow-y-auto custom-scrollbar rounded-xl border border-slate-700 bg-slate-900 shadow-xl shadow-black/50' : menuPanel} right-0 w-[22rem] max-w-[calc(100vw-2rem)] p-3`}
        >
          {groups.map(({ group, keys }, i) => (
            <div key={group} className={i > 0 ? 'mt-2.5 pt-2.5 border-t border-edge' : ''}>
              <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{group}</p>
              <div className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5 text-[12px]">
                {keys.map(([caps, does]) => (
                  <React.Fragment key={does}>
                    <span className="flex items-center gap-1">
                      {caps.map((k) => (
                        <kbd key={k} className="font-mono text-[10.5px] leading-none px-1.5 py-[3px] rounded border border-slate-600 text-slate-300 bg-slate-800/60">
                          {k}
                        </kbd>
                      ))}
                    </span>
                    <span className="text-slate-300">{does}</span>
                  </React.Fragment>
                ))}
              </div>
            </div>
          ))}
          <p className="mt-2.5 pt-2.5 border-t border-edge text-[11px] leading-snug text-slate-500">
            H works while you are not typing in a line; so do S (split) and M (join).{' '}
            {playing ? 'With the Timeline on, its bar has a ? for the mouse on the lanes.' : 'The player has its own keys under its ? button.'}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Review's ⋯ (Mock A, 2026-12-07): Find and Show at the top, the edit
 * buttons as named tiles, then View and Typing as short rows (what a setting
 * means is behind its i), and Save script and the shortcuts at the foot.
 */
export function ReviewViewMenu(props: {
  detailed: boolean;
  onDetailed: (on: boolean) => void;
  /** Cues view: each cue on one line, or stacked (speaker left; time, dub, original under each other). None hides the switch. */
  stacked?: boolean;
  onStacked?: (on: boolean) => void;
  fontPx: number;
  fontMin: number;
  fontMax: number;
  fontDefault: number;
  onFontPx: (px: number) => void;
  /** The Quick | Expert switch, as the Dub step shows it. */
  estimate?: React.ReactNode;
  /** The Wave | Blocks | Bars switch. */
  lanes?: React.ReactNode;
  onOpenKeyboard?: () => void;
  /** The dub language's own name, for the phonetic typing switch; none hides the switch. */
  phoneticName?: string;
  /** Save script…: the script's formats, in their window. */
  onSaveScript?: () => void;
  /** Find, Show and Speakers, as rows at the top. A click on something marked data-menu-close shuts the menu. */
  top?: React.ReactNode;
  /**
   * The Edit section: a slot the player puts its edit tiles in. While given,
   * the menu stays mounted when shut, so the tiles keep their place.
   */
  edit?: React.ReactNode;
  /** At the foot, right: the keyboard shortcuts. */
  shortcuts?: React.ReactNode;
  /** A dot on the ⋯: something in it is on (a Show filter). */
  dot?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useAwayClose(open, () => setOpen(false));
  const phoneticOn = usePhoneticSwitch();
  const p = props;
  const typing = p.phoneticName || p.onOpenKeyboard;
  return (
    // The menu is not inside the ⋯'s hover group: hovering it would light every tip in it at once.
    <div ref={ref} className="relative">
      <div className="group relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="true"
          aria-expanded={open}
          aria-label="More: tools and view options"
          className={toolIcon(open)}
        >
          <MoreHorizontal className="w-4 h-4" />
          {p.dot && <ToolDot />}
        </button>
        {!open && (
          <ToolTip
            align="right"
            title="More"
            detail={`${p.top ? 'find, show, ' : ''}${p.edit ? 'split, undo, history, ' : ''}${p.onSaveScript ? 'save script, ' : ''}text size${p.phoneticName ? ', phonetic typing' : ''}`}
          />
        )}
      </div>
      {(open || p.edit) && (
        <div
          className={`${menuPanel} right-0 w-[21rem] max-w-[calc(100vw-2rem)] p-2 ${open ? '' : 'hidden'}`}
          onClick={(e) => {
            if ((e.target as Element).closest('[data-menu-close]')) setOpen(false);
          }}
        >
          {p.top && (
            <>
              <div className="flex flex-col gap-0.5">{p.top}</div>
              <div className="my-1.5 border-t border-edge" />
            </>
          )}
          {p.edit && (
            <>
              <MenuHead>Edit</MenuHead>
              {/* The tiles' tips open upward, over Find and Show, not over the rows under them */}
              <div className="[&_[role=tooltip]]:top-auto [&_[role=tooltip]]:bottom-full [&_[role=tooltip]]:mt-0 [&_[role=tooltip]]:mb-1">{p.edit}</div>
              <div className="my-1.5 border-t border-edge" />
            </>
          )}
          <MenuHead>View</MenuHead>
          {p.onStacked && (
            <Row label="Cue rows" info="Stacked puts the speaker on the left, the time on top, the dub line large and the original under it.">
              <Choice
                label="Cue rows"
                value={p.stacked ? 'stacked' : 'line'}
                onChange={(v) => p.onStacked?.(v === 'stacked')}
                options={[
                  { id: 'line', label: 'One line' },
                  { id: 'stacked', label: 'Stacked' },
                ]}
              />
            </Row>
          )}
          <Row label="Line details" info="Simple shows counts and the fit only on the line you are in. Detailed shows them on every line.">
            <Choice
              label="Line details"
              value={p.detailed ? 'detailed' : 'simple'}
              onChange={(v) => p.onDetailed(v === 'detailed')}
              options={[
                { id: 'simple', label: 'Simple' },
                { id: 'detailed', label: 'Detailed' },
              ]}
            />
          </Row>
          <Row label="Text size">
            <span className="inline-flex items-center h-7 rounded-lg border border-edge">
              <button
                type="button"
                onClick={() => p.onFontPx(Math.max(p.fontMin, p.fontPx - 1))}
                disabled={p.fontPx <= p.fontMin}
                className="w-8 h-full flex items-center justify-center text-slate-300 hover:text-slate-100 disabled:opacity-30 cursor-default"
                aria-label="Smaller text"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => p.onFontPx(p.fontDefault)}
                className="min-w-[2.75rem] h-full font-mono text-[12px] text-slate-200 tabular-nums cursor-default"
                title={`Reset to ${p.fontDefault}px`}
              >
                {p.fontPx}px
              </button>
              <button
                type="button"
                onClick={() => p.onFontPx(Math.min(p.fontMax, p.fontPx + 1))}
                disabled={p.fontPx >= p.fontMax}
                className="w-8 h-full flex items-center justify-center text-slate-300 hover:text-slate-100 disabled:opacity-30 cursor-default"
                aria-label="Larger text"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </span>
          </Row>
          {p.estimate && (
            <Row label="Estimate" info="How each dub line's length is guessed before it is read. Quick: characters at the voice's rate. Expert: syllables, pauses, a fast to slow range and where the lips close.">
              {p.estimate}
            </Row>
          )}
          {p.lanes && <Row label="Lanes">{p.lanes}</Row>}
          {typing && (
            <>
              <div className="my-1.5 border-t border-edge" />
              <MenuHead>Typing</MenuHead>
            </>
          )}
          {p.phoneticName && (
            <button
              type="button"
              role="switch"
              aria-checked={phoneticOn}
              onClick={togglePhonetic}
              title={`Type Roman letters and get ${p.phoneticName} as you go`}
              className="w-full flex items-center gap-2 px-1.5 py-1.5 rounded-lg text-[13px] text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 cursor-default"
            >
              <Keyboard className="w-4 h-4 text-slate-400" />
              <span className="flex-1 text-left">
                Phonetic typing <span className="text-slate-500">· {p.phoneticName}</span>
              </span>
              <span className="font-mono text-[10.5px] text-slate-500 border border-slate-700 rounded px-1">Ctrl G</span>
              <span className={`relative w-7 h-4 rounded-full transition-colors ${phoneticOn ? 'bg-indigo-500' : 'bg-slate-700'}`}>
                <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-slate-100 transition-all ${phoneticOn ? 'left-[14px]' : 'left-0.5'}`} />
              </span>
            </button>
          )}
          {p.onOpenKeyboard && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                p.onOpenKeyboard?.();
              }}
              className="w-full flex items-center gap-2 px-1.5 py-1.5 rounded-lg text-[13px] text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 cursor-default"
            >
              <Keyboard className="w-4 h-4 text-slate-400" /> Indic phonetic keyboard
            </button>
          )}
          {(p.onSaveScript || p.shortcuts) && (
            <div className="-mx-2 -mb-2 mt-2 px-2 py-2 flex items-center gap-2 border-t border-edge bg-slate-950/40 rounded-b-xl">
              {p.onSaveScript && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    p.onSaveScript?.();
                  }}
                  aria-haspopup="dialog"
                  title="Script file, text, Word or spreadsheet"
                  className="h-7 px-2.5 flex items-center gap-1.5 rounded-lg border border-edge bg-slate-900 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default"
                >
                  <Download className="w-3.5 h-3.5" /> Save script…
                </button>
              )}
              <span className="flex-1" />
              {p.shortcuts}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
