import React, { useEffect, useRef, useState } from 'react';
import { AlignHorizontalSpaceAround, ArrowRightToLine, ChevronRight, Info, Pause, RotateCcw, Settings2, SlidersHorizontal, Timer, Users } from 'lucide-react';
import { SYNC_SCREEN_OPTIONS, syncJoinPreset, type SpeakerRules, type SyncFitMode, type SyncJoinPreset, type SyncJoinSettings, type SyncOptions, type SyncPrecision, type SyncScreen, type SyncVoicing } from '../services/syncService';
import { JOIN_SETTING_RANGES } from '../server/lib/syncSettings.js';
import { isOwnCustom, lengthPresetOf } from '../services/syncAutoFit';
import { autoFixLimitsOf, DEFAULT_AUTO_FIX_LIMITS, MOVE_CHOICES, STRETCH_CHOICES } from '../services/autoDirector';
import { autoRetakeLimitsOf, CREDIT_CEILING_CHOICES, DEFAULT_AUTO_RETAKE, RETAKES_PER_LINE_CHOICES } from '../services/autoRetake';
import { fitsToVoice } from '../services/fitToVoice';
import { applyJoinPreset, AUTO_LENGTH_HINT, describeChange, isAutoLength, joinPresetLabel, joinPresetOf, pickAutoLength, pickLengthByHand, presetName, type SyncFitSource } from './SyncJoinSettings';
import { Select } from './Select';
import { FitCard } from './SyncFitCard';
import { SyncSettingsDiagram, type SyncPicture } from './SyncSettingsDiagram';

/**
 * The pages of the Sync settings window: seven, by what goes wrong with a line
 * rather than by the engine's parts. Each page is a list of rows, the name on
 * the left and the control on the right, and the three about a line's length
 * and place have a picture that follows them.
 *
 * Every setting is always listed (the user's rule: nothing left out). One that
 * does nothing with the others as they are is dimmed, under a line that says
 * what it needs.
 */

export type SyncPage = 'basics' | 'long' | 'early' | 'ends' | 'pauses' | 'speakers' | 'advanced';

type Length = Exclude<SyncJoinPreset, 'custom'>;
type JoinKey = keyof SyncJoinSettings;
type SetOptions = React.Dispatch<React.SetStateAction<SyncOptions>>;

export interface PageContext {
  options: SyncOptions;
  setOptions: SetOptions;
  disabled: boolean;
  /** The speakers of the project, when it has several. */
  speakers: string[];
  /** The length the last sync suits, and how much longer (+) or shorter its dub ran. */
  suggestion?: { preset: Length; change: number } | null;
  /** What Fit to this video measures from; its card is left out without it. */
  fitSource?: SyncFitSource;
  /** Lines Check word timing would send, one request each. */
  lineCount?: number;
}

const ms = (s: number) => `${s.toFixed(2)} s`;
const whole = (s: number) => `${Math.round(s)} s`;
const share = (v: number) => `${Math.round(v * 100)}%`;
const db = (v: number) => `${Math.round(v)} dB`;
const RANGES = JOIN_SETTING_RANGES as unknown as Record<string, [number, number]>;
const same = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b);

/** What the join settings count as changed from: the length's own values, or what Sync fitted by itself. */
const baseOf = (options: SyncOptions): SyncJoinSettings => {
  const fittedByAuto = options.preset === 'custom' && !isOwnCustom(options) && options.fitted;
  return fittedByAuto ? options.fitted!.join : syncJoinPreset(lengthPresetOf(options), options.screen ?? 'any');
};

/* ------------------------------------------------------------- Controls -- */

const Switch: React.FC<{ label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }> = ({ label, on, disabled, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className={`relative w-9 h-5 shrink-0 rounded-full transition-colors cursor-default ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}
  >
    <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-slate-50 transition-transform ${on ? 'translate-x-4' : ''}`} />
  </button>
);

const Choice = <T extends string>({ label, value, choices, disabled, onPick }: { label: string; value: T | null; choices: { id: T; label: string; hint?: string }[]; disabled?: boolean; onPick: (id: T) => void }) => (
  <span role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap rounded-[9px] border border-edge bg-slate-950 p-0.5">
    {choices.map((c) => (
      <button
        key={c.id}
        type="button"
        role="radio"
        aria-checked={value === c.id}
        aria-label={c.label}
        title={c.hint}
        disabled={disabled}
        onClick={() => onPick(c.id)}
        className={`h-[26px] px-2.5 rounded-[7px] text-[12.5px] whitespace-nowrap transition-colors cursor-default ${value === c.id ? 'bg-slate-700 text-slate-50' : 'text-slate-400 hover:text-slate-100'}`}
      >
        {c.label}
      </button>
    ))}
  </span>
);

const Slider: React.FC<{ label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; def: number; disabled?: boolean; onChange: (v: number) => void }> = ({ label, value, min, max, step, format, def, disabled, onChange }) => {
  const changed = !same(value, def);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(def)}
        disabled={disabled}
        tabIndex={changed ? 0 : -1}
        aria-label={`${label}: back to ${format(def)}`}
        title={`Back to ${format(def)}`}
        className={`w-6 h-6 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-100 hover:bg-slate-800 cursor-default ${changed ? '' : 'invisible'}`}
      >
        <RotateCcw className="w-3.5 h-3.5" />
      </button>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={format(value)}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="sync-range w-36 cursor-default"
        style={{ '--at': `${((value - min) / (max - min || 1)) * 100}%` } as React.CSSProperties}
      />
      <span className={`w-14 text-right text-[12.5px] tabular-nums ${changed ? 'text-amber-300' : 'text-slate-100'}`}>{format(value)}</span>
    </span>
  );
};

/* ----------------------------------------------------------------- Rows -- */

interface RowSpec {
  id: string;
  name: string;
  hint?: React.ReactNode;
  control?: React.ReactNode;
  /** Belongs to the row above it. */
  sub?: boolean;
  /** It does nothing as things are: dimmed, and out of reach. */
  off?: boolean;
  /** Other words a search finds it by. */
  terms?: string;
}

/** More about a setting, opened from its row. */
const TIPS: Record<string, string> = {
  length: "Within 5% of the original is Natural; over 5% shorter is Short; 5-15% longer is Long; more is Very long. Sync measures again once the lines are voiced, and may change it for the voice's real pace.",
  voicing: 'Line by line: any number of voices, and a retake matches the lines around it. One read: the script is read in one take, then each line is cut from it and placed; with several speakers, each reads their own lines in one take.',
  fitOnSync: 'The changes go in only when the preview has no fewer lines in sync, and Sync then shows what changed, with Undo. Settings you made yourself are left alone.',
  autoFix: "Each line that doesn't fit gets a take it already has, or a small move or stretch, and a line pushed late by the one before it goes back to its own time. Lines that fit still fit after. No words change and nothing is voiced. One Undo takes it all back.",
  autoFixRetakes: 'Retakes read a line again in the same words, faster or slower. They use credits, so Auto-fix shows what they may cost and waits for your yes.',
  chunkGapShare: 'A pause also grows where the original pauses longer.',
  tightenSilences: "Measures each line's own room tone, then takes silence from its end and from its pauses, longest first, until it fits.",
  tightMargin: "Left before and after every sound, so a word's start and its dying sound stay whole.",
  bestTakes: 'The same voice, settings and lines around it; the take that fits its slot is kept. Takes of one line differ by 5-10% on their own.',
  speedFit: "Only as much faster as the line needs. Multilingual v2 and Cartesia sonic-3 raise the voice's speed; Eleven v3 and v4 ignore speed and read with a calm pace direction instead (about 12% shorter). The audio is never stretched.",
  maxVoiceSpeed: "Of the voice's own speed, on voices that take speed. Capped at 1.10×.",
  maxRevoice: 'The longest lines first. Each costs its characters again for every take tried.',
  suggest: 'For lines too long for the time the original line had. Your script is never changed.',
  suggestLonger: 'For lines that end well before the original speaker stops: the same meaning, said in full. Your script is never changed.',
  maxLateStart: 'A line pushed later than this after its original line is listed for review.',
  timingProtection: 'Off, a late line is only listed. On, it is held, and never left out. Locked lines keep their place unless the lines before them need the room, and are flagged when they move.',
  preserveLongPauses: 'Also keeps long silence inside the dub. A line too long to finish before the pause is flagged in the results.',
  protectedPause: "Goes by the pause's length. It does not look for scene cuts in the video.",
  unitGap: 'Close cues by the same speaker are voiced as one line, so the voice flows across them.',
  maxSentence: 'Voiced in two halves, a sentence sounds finished in the middle. A lower value cuts long sentences sooner, and voices those lines again.',
  anchorWeight: 'The lines around it take up the difference.',
  endByVideo: "A long dub's extra time is shared across every line instead of piling up at the end. If it still can't, the last line is flagged.",
  matchSourcePauses: "A pause the original speaker never made is cut down, even when the line fits. Needs the original's word times.",
  joinSpokenChunks: "Where the original speaker doesn't pause, the dub doesn't either: those pieces play back to back at the shortest pause below. A line's first piece, and one after a pause the original has, still land on their own word.",
  cutAtSourcePauses: 'Between words, if the voice reads on. The next part follows the original speaker as closely as the timing allows.',
  minGap: 'However little the original speaker paused.',
  gapShare: 'Up to 0.6 s. A longer pause lends the rest of its time to a line that runs long.',
  breathClear: "A breath before a line's first word never plays over the end of the line before.",
  removeBreaths: 'Reduces the breaths it finds before, between and after words.',
  breathReduction: '0% keeps breaths. Lower values keep a softer breath.',
  chunkSync: "Splits each line where it goes quiet, as REAPER's Dynamic split does, and places every piece on the original's words, as Samanvaya does. The voice is never stretched; only silence between pieces is left out.",
  punctuationPriority: "A sentence end's pause shrinks only when the line still doesn't fit.",
  gateOpenDb: 'A piece starts when the voice rises above this.',
  gateHysteresisDb: "A piece ends only when the voice falls this far below the level above, so a word's dying sound stays in.",
  minSilenceLength: "A shorter silence doesn't split.",
  shortenPauses: 'Only silence between words is taken out.',
  checkCutWords: "No split and no tightened silence falls inside a word. A line whose words can't be timed is placed whole, and not tightened.",
  tailHold: 'Before the line counts as finished.',
  edgeFade: 'Off keeps a 3 ms fade, only where it is needed.',
  spliceCrossfade: 'Smooths room tone where a pause is shortened. Off keeps every sample as voiced.',
  flagJoin: "Silence between one line's last word and the next line's first.",
  verifyWords: 'The dub comes out the same with it on or off. One request for each line, Cartesia dubs too; needs an ElevenLabs key. Checks spoken timing and cue boundaries, not mouth movements.',
};

const FIT_MODES: { id: SyncFitMode; label: string; hint: string }[] = [
  { id: 'off', label: 'Off', hint: 'Nothing is voiced again.' },
  { id: 'ask', label: 'Ask', hint: 'The new take is kept aside; you choose in Review.' },
  { id: 'auto', label: 'Auto', hint: 'The new take is used at once; Review can put the first one back.' },
];

const PRECISIONS: { id: SyncPrecision; label: string; hint: string }[] = [
  { id: 'loose', label: 'Loose', hint: 'Within 0.30 s' },
  { id: 'phrase', label: 'Phrase', hint: 'Within 0.15 s' },
  { id: 'lipsync', label: 'Close-up', hint: 'Within 0.08 s' },
];

const LENGTHS: { id: Length; label: string }[] = [
  { id: 'short', label: 'Short' },
  { id: 'natural', label: 'Natural' },
  { id: 'long', label: 'Long' },
  { id: 'vlong', label: 'Very long' },
];

const rowsOf = (page: SyncPage, { options, setOptions, disabled, speakers, suggestion, lineCount }: PageContext): RowSpec[] => {
  const { join } = options;
  const base = baseOf(options);
  const patch = (change: Partial<SyncOptions>) => setOptions((o) => ({ ...o, ...change }));
  const setJoin = <K extends JoinKey>(key: K, value: SyncJoinSettings[K]) =>
    setOptions((o) => {
      const next = { ...o.join, [key]: value };
      return { ...o, join: next, preset: joinPresetOf(next, o.screen) };
    });
  const slide = (key: JoinKey, name: string, step: number, format: (v: number) => string, more: Partial<RowSpec> = {}): RowSpec => ({
    id: key,
    name,
    ...more,
    control: (
      <Slider label={name} value={join[key] as number} min={RANGES[key][0]} max={RANGES[key][1]} step={step} format={format} def={base[key] as number} disabled={disabled || more.off} onChange={(v) => setJoin(key, v as never)} />
    ),
  });
  const toggle = (key: JoinKey, name: string, more: Partial<RowSpec> = {}): RowSpec => ({
    id: key,
    name,
    ...more,
    control: <Switch label={name} on={join[key] as boolean} disabled={disabled || more.off} onChange={(v) => setJoin(key, v as never)} />,
  });
  const chunks = join.chunkSync;
  const limits = autoFixLimitsOf(options, fitsToVoice());
  const autoFix = options.autoFix !== false;
  const stretch = (hint: string): RowSpec => ({
    id: 'autoFixStretch',
    name: 'Stretch it, at most',
    hint: autoFix ? `${hint}${limits.maxFaster !== undefined && limits.maxFaster > limits.maxStretch ? `. A long line may go ${(1 + limits.maxFaster).toFixed(2)}×: Fit to the voice's speed is on` : ''}` : 'Auto-fix does this, and it is off in Basics',
    terms: 'faster slower speed pitch auto-fix',
    off: !autoFix,
    control: (
      <Select
        value={String(limits.maxStretch)}
        disabled={disabled || !autoFix}
        onChange={(v) => patch({ autoFixStretch: Number(v) })}
        options={STRETCH_CHOICES.map((v) => ({ value: String(v), label: v === 0 ? 'No stretch' : `±${Math.round(v * 100)}%`, ...(v === DEFAULT_AUTO_FIX_LIMITS.maxStretch && { hint: 'default' }) }))}
        ariaLabel="Stretch a line, at most"
        size="sm"
        className="w-32"
      />
    ),
  });

  const withoutChunks: RowSpec = {
    id: 'without-chunks',
    name: '',
    hint: chunks ? 'For lines placed whole: these work with Chunk sync off, in Advanced' : 'For lines placed whole',
  };

  switch (page) {
    case 'basics': {
      const auto = isAutoLength(options);
      const own = isOwnCustom(options);
      const now = presetName(lengthPresetOf(options)).replace(' dub', '');
      const retakes = autoRetakeLimitsOf(options);
      const screen = options.screen ?? 'any';
      return [
        {
          id: 'length',
          name: 'Dub length',
          terms: 'auto best settings fit this video preset custom short natural long',
          hint: auto ? (
            `${AUTO_LENGTH_HINT} Now ${now}.`
          ) : own ? (
            <>
              Your own settings, so Sync does not pick them.{' '}
              <button type="button" disabled={disabled} onClick={() => setOptions(pickAutoLength)} className="text-indigo-300 hover:text-indigo-200 underline underline-offset-2 cursor-default">
                Back to Auto
              </button>
            </>
          ) : suggestion && suggestion.preset !== lengthPresetOf(options) ? (
            <>
              The last dub ran {describeChange(suggestion.change)} than the original.{' '}
              <button type="button" disabled={disabled} onClick={() => setOptions((o) => pickLengthByHand(o, suggestion.preset))} className="text-indigo-300 hover:text-indigo-200 underline underline-offset-2 cursor-default">
                Use {presetName(suggestion.preset)}
              </button>
            </>
          ) : (
            `${now}, kept for this project. Auto picks it for each video.`
          ),
          control: (
            <Choice
              label="Dub length"
              value={auto ? 'auto' : own ? null : lengthPresetOf(options)}
              choices={[{ id: 'auto', label: 'Auto', hint: AUTO_LENGTH_HINT }, ...LENGTHS]}
              disabled={disabled}
              onPick={(id) => setOptions((o) => (id === 'auto' ? pickAutoLength(o) : pickLengthByHand(o, id as Length)))}
            />
          ),
        },
        {
          id: 'voicing',
          name: 'How to voice',
          terms: 'line by line continuous read',
          hint: options.voicing === 'lines' ? 'Each line for its own slot: the best timing' : speakers.length ? 'Each speaker in one take, then cut into lines: the most natural flow' : 'One take, then cut into lines: the most natural flow',
          control: <Choice<SyncVoicing> label="How to voice" value={options.voicing} choices={[{ id: 'lines', label: 'Line by line' }, { id: 'continuous', label: 'One read' }]} disabled={disabled} onPick={(voicing) => patch({ voicing })} />,
        },
        {
          id: 'precision',
          name: 'Timing',
          terms: 'precision close-up loose phrase',
          hint: `A line starts ${PRECISIONS.find((p) => p.id === options.precision)?.hint.toLowerCase() ?? ''} of the original`,
          control: <Choice label="Timing" value={options.precision} choices={PRECISIONS} disabled={disabled} onPick={(precision) => patch({ precision })} />,
        },
        {
          id: 'screen',
          name: 'On screen',
          terms: 'narration camera faces voice-over',
          hint: SYNC_SCREEN_OPTIONS.find((s) => s.id === screen)?.hint || 'No extra rule',
          control: (
            <Choice<SyncScreen>
              label="On screen"
              value={screen}
              choices={SYNC_SCREEN_OPTIONS.map((s) => ({ id: s.id, label: s.label }))}
              disabled={disabled}
              onPick={(next) => setOptions((o) => (isOwnCustom(o) ? { ...o, screen: next } : applyJoinPreset(o, lengthPresetOf(o), next)))}
            />
          ),
        },
        {
          id: 'fitOnSync',
          name: 'Fit to each video',
          terms: 'fit on sync measure gaps auto best settings',
          hint: 'Before a dub, Sync measures the original and sets the gaps and the length. No credits',
          control: <Switch label="Fit to each video" on={options.fitOnSync !== false} disabled={disabled} onChange={(on) => patch({ fitOnSync: on })} />,
        },
        {
          id: 'autoFix',
          name: 'Auto-fix after Sync',
          terms: 'move stretch',
          hint: 'Lines that do not fit get a small move or stretch. No words change, no credits',
          control: <Switch label="Auto-fix after Sync" on={autoFix} disabled={disabled} onChange={(on) => patch({ autoFix: on })} />,
        },
        {
          id: 'autoFixMove',
          name: 'Move a line, at most',
          sub: true,
          off: !autoFix,
          control: (
            <Select
              value={String(limits.maxMove)}
              disabled={disabled || !autoFix}
              onChange={(v) => patch({ autoFixMove: Number(v) })}
              options={MOVE_CHOICES.map((v) => ({ value: String(v), label: `±${v.toFixed(2)} s`, ...(v === DEFAULT_AUTO_FIX_LIMITS.maxMove && { hint: 'default' }) }))}
              ariaLabel="Move a line, at most"
              size="sm"
              className="w-32"
            />
          ),
        },
        {
          id: 'autoFixRetakes',
          name: 'Retakes a line may get',
          hint: 'Always asked first, with what they cost',
          terms: 'credits',
          sub: true,
          off: !autoFix,
          control: (
            <Select
              value={String(retakes.perLine)}
              disabled={disabled || !autoFix}
              onChange={(v) => patch({ autoFixRetakes: Number(v) })}
              options={RETAKES_PER_LINE_CHOICES.map((v) => ({ value: String(v), label: String(v), ...(v === DEFAULT_AUTO_RETAKE.perLine && { hint: 'default' }) }))}
              ariaLabel="Retakes a line may get"
              size="sm"
              className="w-32"
            />
          ),
        },
        {
          id: 'autoFixCredits',
          name: 'Credits retakes may spend',
          sub: true,
          off: !autoFix,
          control: (
            <Select
              value={String(retakes.ceiling)}
              disabled={disabled || !autoFix}
              onChange={(v) => patch({ autoFixCredits: Number(v) })}
              options={CREDIT_CEILING_CHOICES.map((v) => ({ value: String(v), label: v.toLocaleString(), ...(v === DEFAULT_AUTO_RETAKE.ceiling && { hint: 'default' }) }))}
              ariaLabel="Credits retakes may spend"
              size="sm"
              className="w-32"
            />
          ),
        },
      ];
    }
    case 'long': {
      // Lines cut from one read are never voiced on their own, so these two have nothing to work on.
      const oneRead = options.voicing === 'continuous';
      const voicedAgain = oneRead || !chunks;
      const mode = (key: 'bestTakes' | 'speedFit', name: string, hint: string): RowSpec => ({
        id: key,
        name,
        hint,
        off: voicedAgain,
        terms: 'credits voice again take speed',
        control: <Choice label={name} value={join[key]} choices={FIT_MODES} disabled={disabled || voicedAgain} onPick={(v) => setJoin(key, v)} />,
      });
      const again = join.bestTakes !== 'off' || join.speedFit !== 'off';
      return [
        slide('chunkGapShare', 'Shrink its pauses to', 0.05, share, { off: !chunks, hint: chunks ? 'Of what the voice left, only as far as the line needs' : 'Needs Chunk sync, in Advanced', terms: 'pause gap' }),
        toggle('tightenSilences', 'Tighten its silences', { hint: 'Takes room tone from its end and its pauses. Words are never cut', terms: 'room tone' }),
        slide('tightMinPause', 'Shortest pause left', 0.01, ms, { sub: true, off: !join.tightenSilences }),
        slide('tightMargin', 'Silence kept around words', 0.01, ms, { sub: true, off: !join.tightenSilences }),
        stretch('Pitch kept, and only as much as the line needs. Short lines too'),
        mode('bestTakes', 'Best of 3 takes', 'Voiced twice more, the same words. Uses credits'),
        mode('speedFit', 'Read faster', 'Voiced again at a quicker pace. Uses credits'),
        ...(voicedAgain
          ? [
              {
                id: 'needs-lines',
                name: '',
                hint: (
                  <span className="text-amber-300">
                    {oneRead ? 'These two need Line by line.' : 'These two need Chunk sync.'}{' '}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => (oneRead ? patch({ voicing: 'lines' }) : setJoin('chunkSync', true))}
                      className="ml-1 text-indigo-300 hover:text-indigo-200 underline underline-offset-2 cursor-default"
                    >
                      {oneRead ? 'Switch to Line by line' : 'Turn Chunk sync on'}
                    </button>
                  </span>
                ),
              },
            ]
          : []),
        slide('maxVoiceSpeed', 'Fastest read', 0.01, (v) => `${v.toFixed(2)}×`, { sub: true, off: voicedAgain || join.speedFit === 'off', hint: 'For Read faster' }),
        slide('maxRevoice', 'Lines voiced again, at most', 1, (v) => String(Math.round(v)), { sub: true, off: voicedAgain || !again, hint: 'For Best of 3 takes and Read faster' }),
        { id: 'suggest', name: 'Suggest a shorter wording', hint: 'Shown in Review, never applied by itself', control: <Switch label="Suggest a shorter wording" on={options.suggest} disabled={disabled} onChange={(suggest) => patch({ suggest })} /> },
      ];
    }
    case 'early':
      return [
        {
          id: 'voiceCommas',
          name: 'Commas before the dub',
          terms: 'comma pause voice short',
          hint: 'Same words. Only the voice gets the commas, on lines that would end early',
          control: <Switch label="Commas before the dub" on={options.voiceCommas !== false} disabled={disabled} onChange={(voiceCommas) => patch({ voiceCommas })} />,
        },
        toggle('spreadPauses', 'Open its pauses', { off: !chunks, hint: chunks ? 'Where the original pauses, so each part starts with its phrase' : 'Needs Chunk sync, in Advanced', terms: 'spread fill short' }),
        slide('fillUnder', 'Lines read in under', 0.05, share, { sub: true, off: !chunks || !join.spreadPauses, hint: 'Of the time the original takes' }),
        slide('spreadMax', 'Longer by, at most', 0.05, ms, { sub: true, off: !chunks || !join.spreadPauses }),
        stretch('Pitch kept, and only as much as the line needs. Long lines too'),
        {
          id: 'commaRetake',
          name: 'Retake with commas',
          terms: 'credits pause voice again',
          hint: 'The same words, with a comma where the original pauses. Uses credits, asked first',
          off: !autoFix,
          control: (
            <Choice
              label="Retake with commas"
              value={options.commaRetake === false ? 'off' : 'ask'}
              choices={[{ id: 'off', label: 'Off' }, { id: 'ask', label: 'Ask' }]}
              disabled={disabled || !autoFix}
              onPick={(v) => patch({ commaRetake: v !== 'off' })}
            />
          ),
        },
        { id: 'suggestLonger', name: 'Suggest a fuller wording', hint: 'Shown in Review, never applied by itself', control: <Switch label="Suggest a fuller wording" on={options.suggestLonger} disabled={disabled} onChange={(suggestLonger) => patch({ suggestLonger })} /> },
      ];
    case 'ends':
      return [
        slide('maxLateStart', 'Latest start', 0.01, ms, { hint: 'After the original line, before it is flagged', terms: 'late' }),
        {
          id: 'timingProtection',
          name: 'Hold every line to it',
          terms: 'strict warn protection',
          hint: 'A line that cannot is placed as early as it can go, and flagged',
          control: <Switch label="Hold every line to it" on={options.timingProtection === 'strict'} disabled={disabled} onChange={(on) => patch({ timingProtection: on ? 'strict' : 'warn' })} />,
        },
        toggle('preserveLongPauses', 'Keep long pauses clear', { hint: 'Lines on either side are voiced apart, and end before the pause', terms: 'protect paragraph' }),
        slide('protectedPause', 'Pauses from', 0.1, ms, { sub: true, off: !join.preserveLongPauses }),
        slide('protectedSlack', 'A line may run into one by', 0.05, ms, { sub: true, off: !join.preserveLongPauses, hint: 'No warning within this' }),
        slide('unitGap', 'Join cues closer than', 0.05, ms, { hint: 'Voiced as one line. A change here voices those lines again', terms: 'group grouping' }),
        slide('maxUnit', 'Longest joined line', 1, whole, { terms: 'group' }),
        slide('maxSentence', 'Longest unfinished sentence', 1, whole, { hint: 'Kept as one line up to this', terms: 'group' }),
        slide('anchorWeight', 'Pull after a long pause', 1, (v) => `${Math.round(v)}×`, { hint: 'How hard such a line, or a new speaker, keeps its start', terms: 'anchor' }),
        toggle('endByVideo', 'End with the original', { hint: 'The last line ends with the video', terms: 'must end by' }),
        slide('endSlack', 'May run past it by', 0.1, ms, { sub: true, off: !join.endByVideo }),
      ];
    case 'pauses':
      return [
        toggle('matchSourcePauses', 'Pause only where the original does', { terms: 'match source' }),
        slide('unmatchedPause', 'Cut other pauses to', 0.01, ms, { sub: true, off: !join.matchSourcePauses }),
        toggle('joinSpokenChunks', 'Close up what is said in one go', { off: !chunks, terms: 'chunks join' }),
        toggle('cutAtSourcePauses', 'Cut at the original’s pauses', { off: !chunks, hint: 'The part after the pause starts where the speaker starts again' }),
        slide('sourceCutMinPause', 'Pauses from', 0.05, ms, { sub: true, off: !chunks || !join.cutAtSourcePauses }),
        slide('sourceCutMaxInsert', 'Most silence a cut adds', 0.05, ms, { sub: true, off: !chunks || !join.cutAtSourcePauses }),
        slide('wordGap', 'Shortest pause between words', 0.01, ms, { off: !chunks }),
        slide('commaGap', 'Shortest pause at a comma', 0.01, ms, { off: !chunks }),
        slide('stopGap', 'Shortest pause at a sentence end', 0.01, ms, { off: !chunks }),
        slide('maxChunkGap', 'A pause need not stay over', 0.05, ms, { off: !chunks, terms: 'longest chunk wait' }),
        slide('speakerGap', 'Least silence at a new speaker', 0.01, ms),
        toggle('removeBreaths', 'Reduce breaths', { hint: 'Changes the sound' }),
        slide('breathReduction', 'Reduce them by', 0.05, share, { sub: true, off: !join.removeBreaths, hint: '100% removes them' }),
        withoutChunks,
        slide('minGap', 'Least silence between lines', 0.01, ms, { off: chunks, terms: 'minimum gap' }),
        slide('gapShare', 'Keep of the original’s pause', 0.05, share, { off: chunks }),
        toggle('breathClear', 'Keep breaths clear of the line before', { off: chunks }),
      ];
    case 'speakers':
      return speakers.map((name) => {
        const rule = options.speakerRules?.[name];
        const set = (change: Partial<SpeakerRules[string]>) =>
          setOptions((o) => {
            const next = { ...o.speakerRules?.[name], ...change };
            const rules = { ...o.speakerRules };
            if (next.precision || next.length) rules[name] = { ...(next.precision && { precision: next.precision }), ...(next.length && { length: next.length }) };
            else delete rules[name];
            const { speakerRules: _was, ...rest } = o;
            return Object.keys(rules).length ? { ...rest, speakerRules: rules } : rest;
          });
        return {
          id: `speaker-${name}`,
          name,
          off: !chunks,
          control: (
            <span className="flex flex-wrap justify-end gap-2">
              <Select
                value={rule?.precision ?? 'all'}
                disabled={disabled || !chunks}
                onChange={(v) => set({ precision: v === 'all' ? undefined : (v as SyncPrecision) })}
                options={[{ value: 'all', label: 'Timing as all' }, ...PRECISIONS.map((p) => ({ value: p.id, label: p.label, hint: p.hint }))]}
                ariaLabel={`Timing of ${name}`}
                size="sm"
                className="w-40"
              />
              <Select
                value={rule?.length ?? 'all'}
                disabled={disabled || !chunks}
                onChange={(v) => set({ length: v === 'all' ? undefined : (v as Length) })}
                options={[{ value: 'all', label: 'Length as all' }, ...LENGTHS.map((l) => ({ value: l.id, label: l.label }))]}
                ariaLabel={`Dub length of ${name}`}
                size="sm"
                className="w-40"
              />
            </span>
          ),
        };
      });
    case 'advanced':
      return [
        toggle('chunkSync', 'Chunk sync', { hint: chunks ? 'Each line is placed in pieces, between its pauses' : 'Each line is placed whole', terms: 'chunks' }),
        toggle('punctuationPriority', 'Shrink word pauses first', { sub: true, off: !chunks, hint: 'Then commas, then sentence ends', terms: 'punctuation order' }),
        slide('gateOpenDb', 'Split below', 1, db, { sub: true, off: !chunks, terms: 'threshold gate reaper' }),
        slide('gateHysteresisDb', 'End a piece lower by', 1, db, { sub: true, off: !chunks, terms: 'hysteresis' }),
        slide('minSilenceLength', 'Shortest silence that splits', 0.01, ms, { sub: true, off: !chunks }),
        slide('minSliceLength', 'Shortest piece', 0.01, ms, { sub: true, off: !chunks, terms: 'slice' }),
        slide('leadPad', 'Kept before a piece', 0.005, (v) => `${v.toFixed(3)} s`, { sub: true, off: !chunks, terms: 'leading pad' }),
        slide('trailPad', 'Kept after a piece', 0.005, (v) => `${v.toFixed(3)} s`, { sub: true, off: !chunks, terms: 'trailing pad' }),
        toggle('checkCutWords', 'Never cut inside a word', { hint: 'Times the words with ElevenLabs alignment, one request a line', terms: 'forced alignment word timing' }),
        slide('tailFloorDb', 'A line’s tail ends below', 5, db, { terms: 'decay' }),
        slide('tailHold', 'Silence kept after it', 0.005, (v) => `${v.toFixed(3)} s`, { sub: true, terms: 'tail hold' }),
        slide('edgeFade', 'Fade a line that stops abruptly', 0.01, (v) => (v === 0 ? 'Off' : ms(v)), { hint: 'Changes the sound' }),
        slide('spliceCrossfade', 'Crossfade where a pause is cut', 0.001, (v) => (v === 0 ? 'Off' : `${v.toFixed(3)} s`), { hint: 'Changes the sound', terms: 'splice' }),
        slide('flagJoin', 'Flag joins tighter than', 0.01, (v) => (v === 0 ? 'Off' : ms(v))),
        {
          id: 'verifyWords',
          name: 'Check word timing after Sync',
          hint: `A check only, uses ElevenLabs alignment${lineCount ? `: about ${lineCount} requests` : ''}`,
          terms: 'verify',
          control: <Switch label="Check word timing after Sync" on={Boolean(options.verifyWords)} disabled={disabled} onChange={(verifyWords) => patch({ verifyWords })} />,
        },
        withoutChunks,
        toggle('shortenPauses', 'Shorten pauses when a line runs long', { off: chunks }),
        slide('minInnerPause', 'Shortest pause kept', 0.01, ms, { sub: true, off: chunks || !join.shortenPauses }),
        slide('maxPauseTake', 'Most taken from one pause', 0.05, share, { sub: true, off: chunks || !join.shortenPauses }),
      ];
  }
};

/* ---------------------------------------------------------------- Pages -- */

/** The settings each page holds that are not join settings, with their defaults. */
const OWN_DEFAULTS: Record<SyncPage, Partial<Record<keyof SyncOptions, unknown>>> = {
  basics: { voicing: 'lines', precision: 'phrase', screen: 'any', fitOnSync: true, lengthAuto: true, autoFix: true, autoFixMove: DEFAULT_AUTO_FIX_LIMITS.maxMove, autoFixRetakes: DEFAULT_AUTO_RETAKE.perLine, autoFixCredits: DEFAULT_AUTO_RETAKE.ceiling },
  long: { suggest: false, autoFixStretch: DEFAULT_AUTO_FIX_LIMITS.maxStretch },
  early: { voiceCommas: true, suggestLonger: false, commaRetake: true },
  ends: { timingProtection: 'warn' },
  pauses: {},
  speakers: {},
  advanced: { verifyWords: false },
};

const JOIN_KEYS: Record<SyncPage, JoinKey[]> = {
  basics: [],
  long: ['chunkGapShare', 'tightenSilences', 'tightMinPause', 'tightMargin', 'bestTakes', 'speedFit', 'maxVoiceSpeed', 'maxRevoice'],
  early: ['spreadPauses', 'fillUnder', 'spreadMax'],
  ends: ['maxLateStart', 'preserveLongPauses', 'protectedPause', 'protectedSlack', 'unitGap', 'maxUnit', 'maxSentence', 'anchorWeight', 'endByVideo', 'endSlack'],
  pauses: ['matchSourcePauses', 'unmatchedPause', 'joinSpokenChunks', 'cutAtSourcePauses', 'sourceCutMinPause', 'sourceCutMaxInsert', 'wordGap', 'commaGap', 'stopGap', 'maxChunkGap', 'minGap', 'gapShare', 'breathClear', 'speakerGap', 'removeBreaths', 'breathReduction'],
  speakers: [],
  advanced: ['chunkSync', 'punctuationPriority', 'gateOpenDb', 'gateHysteresisDb', 'minSilenceLength', 'minSliceLength', 'leadPad', 'trailPad', 'shortenPauses', 'minInnerPause', 'maxPauseTake', 'checkCutWords', 'tailFloorDb', 'tailHold', 'edgeFade', 'spliceCrossfade', 'flagJoin'],
};

/** True while a page still holds a value Sync fitted to this video. */
export const fittedOn = (page: SyncPage, options: SyncOptions) => {
  const { fitted } = options;
  if (!fitted || isOwnCustom(options)) return false;
  const preset = syncJoinPreset(fitted.preset, options.screen ?? 'any');
  return JOIN_KEYS[page].some((key) => !same(fitted.join[key], preset[key]) && same(options.join[key], fitted.join[key]));
};

export const SYNC_PAGES: { id: SyncPage; title: string; about: string; icon: React.ComponentType<{ className?: string }>; summary: (o: SyncOptions) => string }[] = [
  { id: 'basics', title: 'Basics', about: 'How the dub is voiced and how close it has to be', icon: Settings2, summary: (o) => `${isAutoLength(o) ? 'Auto' : isOwnCustom(o) ? 'Your own' : presetName(lengthPresetOf(o)).replace(' dub', '')} · ${o.voicing === 'lines' ? 'Line by line' : 'One read'}` },
  { id: 'long', title: 'Line runs long', about: 'More words than the original leaves time for', icon: ArrowRightToLine, summary: (o) => (o.join.chunkSync ? `Pauses down to ${share(o.join.chunkGapShare)}` : 'Silences tightened') },
  { id: 'early', title: 'Line ends early', about: 'The dub stops while the original still speaks', icon: AlignHorizontalSpaceAround, summary: (o) => (o.join.chunkSync && o.join.spreadPauses ? 'Pauses open up' : 'Left as voiced') },
  { id: 'ends', title: 'Start and end', about: 'How far a line may be from the original', icon: Timer, summary: (o) => `Up to ${ms(o.join.maxLateStart)} late` },
  { id: 'pauses', title: 'Pauses', about: 'Where the dub stops, and for how long', icon: Pause, summary: (o) => (o.join.matchSourcePauses ? 'As the original' : 'As voiced') },
  { id: 'speakers', title: 'Speakers', about: 'Rules of their own for a fast or slow speaker', icon: Users, summary: (o) => { const n = Object.keys(o.speakerRules ?? {}).length; return n ? `${n} with their own` : 'All the same'; } },
  { id: 'advanced', title: 'Advanced', about: 'Rarely needed', icon: SlidersHorizontal, summary: (o) => (o.join.chunkSync ? 'Chunk sync on' : 'Chunk sync off') },
];

const PAGE_OF = new Map(SYNC_PAGES.map((p) => [p.id, p]));

/** How many of a page's settings differ from the default. */
export const changedOn = (page: SyncPage, options: SyncOptions) => {
  const base = baseOf(options);
  const own = Object.entries(OWN_DEFAULTS[page]).filter(([key, def]) => (options[key as keyof SyncOptions] ?? def) !== def).length;
  return own + JOIN_KEYS[page].filter((key) => !same(options.join[key], base[key])).length + (page === 'speakers' ? Object.keys(options.speakerRules ?? {}).length : 0);
};

/** A page's settings back on their defaults, the others as they are. */
export const resetPage = (page: SyncPage, o: SyncOptions): SyncOptions => {
  const base = baseOf(o);
  const next = { ...o, ...OWN_DEFAULTS[page] } as SyncOptions;
  if (page === 'speakers') delete next.speakerRules;
  if (page === 'basics') return pickAutoLength({ ...applyJoinPreset(next, lengthPresetOf(o), 'any'), voicing: 'lines' });
  const join = { ...o.join, ...Object.fromEntries(JOIN_KEYS[page].map((key) => [key, base[key]])) } as SyncJoinSettings;
  return { ...next, join, preset: joinPresetOf(join, o.screen) };
};

const wordsOf = (row: RowSpec) => `${row.name} ${typeof row.hint === 'string' ? row.hint : ''} ${TIPS[row.id] ?? ''} ${row.terms ?? ''}`.toLowerCase();

/** The pages with a setting `needle` finds, or every page. */
export const pagesFound = (needle: string, context: PageContext): SyncPage[] =>
  SYNC_PAGES.filter((p) => p.id !== 'speakers' || context.speakers.length > 0)
    .filter((p) => !needle || p.title.toLowerCase().includes(needle) || rowsOf(p.id, context).some((row) => wordsOf(row).includes(needle)))
    .map((p) => p.id);

/* -------------------------------------------------------------- Picture -- */

/** The line every picture shows: three phrases of the original, and where the next line starts. */
const ORIGINAL: [number, number][] = [[0, 1.3], [1.9, 3.2], [3.8, 5.4]];
const END = 5.4;

export const examplePlan = (page: 'long' | 'early' | 'ends', options: SyncOptions): { parts: [number, number][]; next: number; fits: boolean; say: string; room: number; held: boolean } => {
  const { join } = options;
  const stretch = options.autoFix === false ? 0 : autoFixLimitsOf(options).maxStretch;
  if (page === 'early') {
    const reads = [0.95, 0.85, 1.1];
    const gap = 0.2;
    const was = Math.round((3.3 / END) * 100);
    const early = join.chunkSync && 3.3 < END * join.fillUnder;
    const opens = join.chunkSync && join.cutAtSourcePauses ? (early && join.spreadPauses ? Math.max(join.spreadMax, join.sourceCutMaxInsert) : join.sourceCutMaxInsert) : 0;
    let at = 0;
    const parts = reads.map((read, i): [number, number] => {
      const start = i === 0 ? 0 : Math.max(at + gap, Math.min(ORIGINAL[i][0], at + gap + opens));
      at = start + read * (1 + stretch);
      return [start, at];
    });
    const now = Math.round((at / END) * 100);
    return { parts, next: 6.4, room: 0, held: false, fits: now >= 85, say: `Covers ${now}% of the original's time, ${was}% as read.${now < 85 && options.commaRetake !== false && options.autoFix !== false ? ' Auto-fix offers a retake with commas.' : ''}` };
  }
  if (page === 'long') {
    const reads = [1.95, 1.85, 2.1];
    const gap = join.chunkSync ? Math.max(join.wordGap, 0.4 * join.chunkGapShare) : 0.4;
    const until = 6.4 - Math.max(join.stopGap, join.chunkSync ? join.chunkGapShare : join.gapShare);
    const at = (rate: number) => {
      let end = 0;
      return reads.map((read, i): [number, number] => {
        const start = i === 0 ? 0 : Math.max(ORIGINAL[i][0], end + gap);
        end = start + read / rate;
        return [start, end];
      });
    };
    let rate = 1;
    while (at(rate)[2][1] > until + 1e-6 && rate < 1 + stretch - 1e-6) rate += 0.01;
    const parts = at(rate);
    const over = parts[2][1] - until;
    return {
      parts,
      next: 6.4,
      room: until - END,
      held: false,
      fits: over <= 1e-6,
      say: over <= 1e-6 ? `Fits${rate > 1.001 ? `, ${Math.round((rate - 1) * 100)}% faster` : ' with shorter pauses'}, before the next line.` : `Still ${over.toFixed(2)} s too long.${options.suggest ? ' A shorter wording is suggested.' : ''}`,
    };
  }
  const next = 6.9;
  const held = join.preserveLongPauses && next - END >= join.protectedPause;
  const past = 0.18;
  const fits = !held || past <= join.protectedSlack + 1e-9;
  const late = 0.12;
  return {
    parts: [[late, 1.45], [1.9, 3.3], [3.85, END + past]],
    next,
    held,
    room: held ? join.protectedSlack : 0,
    fits: fits && late <= join.maxLateStart + 1e-9,
    say: late > join.maxLateStart ? `Starts ${late.toFixed(2)} s late: flagged.` : held ? `Ends ${past.toFixed(2)} s into the long pause: ${fits ? 'allowed' : 'flagged'}.` : 'Starts and ends within the limits.',
  };
};

const Picture: React.FC<{ page: 'long' | 'early' | 'ends'; options: SyncOptions }> = ({ page, options }) => {
  const plan = examplePlan(page, options);
  const x = (t: number) => 62 + t * 76;
  const block = (from: number, to: number, y: number, tone: string, key: string) => <rect key={key} x={x(from)} y={y} width={Math.max(2, (to - from) * 76)} height={22} rx={4} className={tone} />;
  return (
    <figure className="mb-3 rounded-xl border border-edge bg-slate-950 px-3 py-2.5">
      <svg viewBox="0 0 640 74" className="block w-full h-[74px]" preserveAspectRatio="xMinYMid meet" role="img" aria-label={`An example line. ${plan.say}`}>
        <text x={0} y={23} className="fill-slate-400 text-[12px]">Original</text>
        <text x={0} y={57} className="fill-slate-400 text-[12px]">Dub</text>
        {plan.held && <rect x={x(END)} y={3} width={(plan.next - END) * 76} height={66} className="fill-amber-400/10" />}
        {plan.room > 0 && <rect x={x(END)} y={40} width={plan.room * 76} height={26} className="fill-indigo-500/25" />}
        {ORIGINAL.map(([a, b], i) => block(a, b, 8, 'fill-slate-600', `o${i}`))}
        {block(plan.next, 7.55, 8, 'fill-slate-600/50', 'on')}
        {plan.parts.map(([a, b], i) => block(a, b, 42, 'fill-indigo-400', `d${i}`))}
        {block(plan.next, 7.55, 42, 'fill-indigo-400/35', 'dn')}
        <line x1={x(END)} x2={x(END)} y1={2} y2={72} strokeDasharray="3 3" className="stroke-slate-300/60" />
      </svg>
      <figcaption className="mt-1.5 flex items-center gap-2 text-[12.5px] text-slate-200">
        <span aria-hidden="true" className={`w-2 h-2 shrink-0 rounded-full ${plan.fits ? 'bg-emerald-400' : 'bg-amber-400'}`} />
        {plan.say}
        <span className="ml-auto text-[11.5px] text-slate-500">Example line</span>
      </figcaption>
    </figure>
  );
};

/** Something more, folded away until asked for. */
const Fold: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <details className="group border-b border-edge">
    <summary className="flex items-center gap-2 min-h-11 list-none cursor-default text-[13px] text-slate-300 hover:text-slate-100 [&::-webkit-details-marker]:hidden">
      <ChevronRight className="w-3.5 h-3.5 transition-transform group-open:rotate-90" />
      {title}
    </summary>
    <div className="pb-3">{children}</div>
  </details>
);

/** Every value a preset, or the settings as they are, puts in. */
const Sets: React.FC<{ options: SyncOptions }> = ({ options }) => {
  const { join } = options;
  const mode = { off: 'Off', ask: 'Ask', auto: 'Auto' };
  const rows: [string, string][] = [
    ['Shrink a pause to', share(join.chunkGapShare)],
    ['Shortest pause: word, comma, sentence end', `${ms(join.wordGap)}, ${ms(join.commaGap)}, ${ms(join.stopGap)}`],
    ['A pause need not stay over', ms(join.maxChunkGap)],
    ['Most silence a cut adds', ms(join.sourceCutMaxInsert)],
    ['A short line opens its pauses', join.spreadPauses ? `Under ${share(join.fillUnder)}, by up to ${ms(join.spreadMax)}` : 'No'],
    ['Best of 3 takes', mode[join.bestTakes]],
    ['Read faster', join.speedFit === 'off' ? 'Off' : `${mode[join.speedFit]}, up to ${join.maxVoiceSpeed.toFixed(2)}×`],
    ['Ends with the original', join.endByVideo ? `Yes, within ${ms(join.endSlack)}` : 'No'],
    ['Long pauses kept clear', join.preserveLongPauses ? `From ${ms(join.protectedPause)}` : 'No'],
    ['Pull after a long pause or a new speaker', `${Math.round(join.anchorWeight)}×`],
    ['A line starting late', options.timingProtection === 'strict' ? `Held within ${ms(join.maxLateStart)}` : `Flagged past ${ms(join.maxLateStart)}`],
    ['Wordings suggested', [options.suggest && 'shorter', options.suggestLonger && 'fuller'].filter(Boolean).join(' and ') || 'None'],
  ];
  return (
    <dl className="grid gap-y-1 text-[12.5px]">
      {rows.map(([what, value]) => (
        <div key={what} className="flex justify-between gap-4">
          <dt className="text-slate-400">{what}</dt>
          <dd className="text-slate-100 text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
};

const PICTURES: Partial<Record<SyncPage, (join: SyncJoinSettings) => SyncPicture[]>> = {
  ends: () => ['fit', 'grouping'],
  pauses: (join) => (join.chunkSync ? ['pauses'] : ['pauses', 'gaps']),
  advanced: () => ['chunks', 'edges', 'review'],
};

/** What Sync does with a line that doesn't fit, and what it never does. */
const LongLines: React.FC = () => (
  <div className="text-[12.5px] text-slate-300 flex flex-col gap-2">
    <ol className="list-decimal pl-5 flex flex-col gap-0.5">
      <li>Its pauses are shortened, then its silences tightened.</li>
      <li>The lines around it move, never over each other.</li>
      <li>Best of 3 takes, then Read faster, if they are on.</li>
      <li>Auto-fix moves or stretches it a little, within its limits.</li>
      <li>What is left is flagged, with a shorter wording if you asked for one.</li>
    </ol>
    <ul className="list-disc pl-5 flex flex-col gap-0.5 text-slate-400">
      <li>Locked lines, takes you picked and takes you chose or kept are never voiced again.</li>
      <li>A new take whose voice sits more than 6% higher or lower than the one it would replace is not used; with Even out loudness off, nor one more than 2 dB louder or softer.</li>
      <li>A new take must finish every word, and with Never cut inside a word on, every word is found where it should be.</li>
    </ul>
  </div>
);

/** Fit to this video, applied: onto a preset it stays Fit's, so Sync may fit it again; the user's own settings stay theirs. */
const withFit = (o: SyncOptions, changes: Partial<SyncJoinSettings>): SyncOptions => {
  const next = { ...o.join, ...changes };
  const preset = joinPresetOf(next, o.screen);
  return { ...o, join: next, preset, fitted: preset === 'custom' && !isOwnCustom(o) ? { preset: lengthPresetOf(o), join: next } : undefined };
};

const RowView: React.FC<{ row: RowSpec; found: boolean }> = ({ row, found }) => {
  const [open, setOpen] = useState(false);
  const tip = TIPS[row.id];
  return (
    <div
      data-found={found ? '' : undefined}
      className={`flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-edge py-2 min-h-11 ${row.sub ? 'pl-5' : ''} ${found ? 'bg-indigo-500/10 shadow-[inset_2px_0_0_var(--color-indigo-500)] pl-2.5' : ''}`}
    >
      <span className="flex-1 min-w-[12rem]">
        {row.name && (
          <span className={`flex items-center gap-1 text-[13px] ${row.off ? 'text-slate-500' : 'text-slate-200'}`}>
            {row.name}
            {tip && (
              <button type="button" aria-expanded={open} aria-label={`About ${row.name}`} title={tip} onClick={() => setOpen(!open)} className={`w-6 h-6 -my-1 inline-flex items-center justify-center rounded-md hover:bg-slate-800 hover:text-slate-200 cursor-default ${open ? 'text-indigo-300' : 'text-slate-600'}`}>
                <Info className="w-3.5 h-3.5" />
              </button>
            )}
          </span>
        )}
        {row.hint && <span className={`block text-[12px] ${row.off ? 'text-slate-500' : 'text-slate-400'}`}>{row.hint}</span>}
      </span>
      {row.control && <span className={row.off ? 'opacity-45' : ''}>{row.control}</span>}
      {tip && open && <p className="basis-full max-w-[42rem] text-[12px] text-slate-300">{tip}</p>}
    </div>
  );
};

/** One page: its picture, if it has one, and its rows. `needle` marks the rows a search found. */
export const SyncSettingsPage: React.FC<{ page: SyncPage; context: PageContext; needle?: string }> = ({ page, context, needle = '' }) => {
  const { options, setOptions, disabled, suggestion, fitSource } = context;
  const box = useRef<HTMLDivElement>(null);
  // The first row a search finds may be below the fold.
  useEffect(() => {
    if (needle) box.current?.querySelector('[data-found]')?.scrollIntoView({ block: 'center' });
  }, [needle, page]);
  const pictures = (PICTURES[page]?.(options.join) ?? []).map((name) => <SyncSettingsDiagram key={name} section={name} options={options} />);
  return (
    <>
      {page === 'basics' && fitSource && (
        <div className="mb-3">
          <FitCard source={fitSource} join={options.join} disabled={disabled} suggestion={suggestion} fitOnSync={isAutoLength(options)} onApply={(changes) => setOptions((o) => withFit(o, changes))} />
        </div>
      )}
      {(page === 'long' || page === 'early' || page === 'ends') && <Picture page={page} options={options} />}
      {page === 'pauses' && <div className="mb-3 flex flex-col gap-2">{pictures}</div>}
      <div ref={box} className="border-t border-edge">
        {rowsOf(page, context).map((row) => (
          <RowView key={row.id} row={row} found={Boolean(needle) && wordsOf(row).includes(needle)} />
        ))}
        {page === 'basics' && (
          <Fold title={`What ${joinPresetLabel(options)} sets`}>
            <Sets options={options} />
          </Fold>
        )}
        {page === 'long' && (
          <Fold title="What Sync tries, in order">
            <LongLines />
          </Fold>
        )}
        {(page === 'ends' || page === 'advanced') && (
          <Fold title="See what these set">
            <div className="flex flex-col gap-2">{pictures}</div>
          </Fold>
        )}
      </div>
    </>
  );
};

export const pageOf = (id: SyncPage) => PAGE_OF.get(id)!;
