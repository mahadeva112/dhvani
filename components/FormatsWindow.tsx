import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, Copy, Film, FolderOpen, ImagePlus, Loader2, MessageSquare, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { BatchJob } from '../types';
import { DEFAULT_CAPTION_STYLE, drawCaption, normalizeCaptionStyle } from '../services/captionStyle';
import { reportError } from '../services/errorPopup';
import { FADE_HEIGHTS, FADE_STRENGTHS, FORMAT_ROWS, KEY_WORDS, LOGO_PLACES, LOGO_SIZES, SAID_LOOKS, cleanFormat, fitted, formatSummary, hasRow, logoPlace, partsOfSpec, rowText, withoutRows, type EditFormat, type FormatParts, type RowId } from '../services/formats';
import { FONT_LANGUAGES, fontFor, fontLanguage } from '../services/languageFonts';
import { changeFormats, deleteFormat, drawsLanguage, formatOfProject, formatsFile, loadFormats, paintFade, readFormatsFile, saveFormat, showFormatOnVideo, understandFormat, useFormats, withCard, withLogo } from '../services/formatStore';
import { projectName } from '../services/projects';
import { READY_FORMATS, aboutReady, isWideReady } from '../services/readyFormats';
import { drawTextItem, newTextItem } from '../services/textOverlay';
import { applyTextPreset } from '../services/textPresets';
import { lookMath, svgMatrixValues } from '../services/videoLooks';
import { ColorPicker } from './ColorPicker';
import { FontSelect } from './FontSelect';
import { Select } from './Select';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton, toolTextButton } from './ToolWindow';
import { StableLabel } from './StableLabel';

/*
 * Tools and settings › Formats (2026-12-26, docs/formats-mock.html): a whole
 * edit kept under one name. A new one is said in words or read from the open
 * project; either way what Dhvani understood is shown part by part, on a
 * picture of it, and nothing is kept before Save format.
 */

const field = 'h-8 rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400';
const iconButton = 'w-7 h-7 rounded-lg grid place-items-center text-slate-500 hover:bg-slate-800 hover:text-slate-100 cursor-default';
const EXAMPLE = 'ক্যাপশন নিচে হলুদ, এক লাইনে ৪ শব্দ, শুরুতে ৩ সেকেন্ড বড় টাইটেল, শেষে লোগো, মিউজিক আস্তে';

const Switch: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}>
    <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
  </button>
);

/** How the format looks: its colour on a plain picture, the title, a caption and the logo. */
export const FormatPicture: React.FC<{ parts: FormatParts; tall?: boolean; className?: string; /** The dub language its words are shown in. */ language?: string }> = ({ parts: format, tall = false, className = '', language = 'English' }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const parts = useMemo(() => fitted(format, { language, aspect: tall ? 9 / 16 : 16 / 9 }), [format, language, tall]);
  const [logo, setLogo] = useState<HTMLImageElement | null>(null);
  const data = parts.logo?.data ?? '';
  useEffect(() => {
    setLogo(null);
    if (!data) return;
    const img = new Image();
    img.onload = () => setLogo(img);
    img.src = data;
    return () => void (img.onload = null);
  }, [data]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !canvas.clientWidth) return;
    const ratio = window.devicePixelRatio || 1;
    const [w, h] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
    [canvas.width, canvas.height] = [w, h];
    const words = Math.max(1, Math.min(8, parts.cues?.words ?? 4));
    const latin = language === 'English';
    const draw = () => {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#6f87a8');
      sky.addColorStop(0.6, '#a9a28f');
      sky.addColorStop(1, '#4d5a48');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
    };
    draw();
    if (parts.fade) paintFade(ctx, parts.fade.height, parts.fade.strength, w, h);
    // As in the video: the colour is on the picture and the fade, not on the logo, the title and the captions.
    if (parts.look) {
      const m = svgMatrixValues(lookMath(parts.look)).split(' ').map(Number);
      const picture = ctx.getImageData(0, 0, w, h);
      const d = picture.data;
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
        for (let c = 0; c < 3; c++) d[i + c] = 255 * (m[c * 5] * r + m[c * 5 + 1] * g + m[c * 5 + 2] * b + m[c * 5 + 4]);
      }
      ctx.putImageData(picture, 0, 0);
    }
    const zoom = parts.logo?.transform?.zoom ?? 1;
    // An end card has the picture to itself, after all of this.
    if (logo && (parts.logo?.all || zoom < 0.9)) {
      const fit = Math.min(w / logo.width, h / logo.height) * zoom;
      ctx.globalAlpha = parts.logo?.opacity ?? 1;
      ctx.drawImage(logo, w / 2 + (parts.logo?.transform?.x ?? 0) * w - (logo.width * fit) / 2, h / 2 + (parts.logo?.transform?.y ?? 0) * h - (logo.height * fit) / 2, logo.width * fit, logo.height * fit);
      ctx.globalAlpha = 1;
    }
    if (parts.title) {
      const item = applyTextPreset({ ...newTextItem(0, 10, 'p'), text: latin ? 'Your title' : FONT_LANGUAGES[language].own, x: parts.title.x, y: parts.title.y }, parts.title.look);
      if (parts.fonts) item.font = fontFor(parts.fonts, 'title', language, drawsLanguage).font;
      ctx.save();
      drawTextItem(ctx, item, w, h);
      ctx.restore();
    }
    const style = normalizeCaptionStyle({ ...DEFAULT_CAPTION_STYLE, ...parts.captions, ...(parts.caps && { shade: { ...parts.captions?.shade, textCase: 'upper' } }), ...(parts.fonts && { font: fontFor(parts.fonts, 'captions', language, drawsLanguage).font }) });
    const line = (latin ? 'The river never asks the way to the sea' : FONT_LANGUAGES[language].words).split(' ').slice(0, words);
    const key = style.autoWord === 'longest' ? line.reduce((best, x, i) => (x.length > line[best].length ? i : best), 0) : style.autoWord === 'last' ? line.length - 1 : style.highlight ? Math.min(1, line.length - 1) : -1;
    ctx.save();
    drawCaption(ctx, line.join(' '), { ...style, highlight: key >= 0, animIn: 'none', animOut: 'none' }, w, h, key);
    ctx.restore();
  }, [parts, logo, tall, language]);
  return <canvas ref={ref} aria-hidden="true" className={`block rounded-lg bg-slate-800 ${tall ? 'aspect-[9/16]' : 'aspect-video'} ${className}`} />;
};

/** What a part starts as when it is switched on without ever being said. */
const START: Partial<Record<RowId, unknown>> = {
  place: { captions: { place: 'bottom' } },
  color: { captions: { color: '#ffffff' } },
  key: { captions: { keyWord: 'longest', keyColor: '#fcd34d' } },
  letters: { captions: { weight: 'bold', size: 5.2 } },
  caps: { captions: { capitals: true } },
  behind: { captions: { behind: 'box' } },
  motion: { captions: { comesIn: 'fade' } },
  cues: { captions: { words: 5, lines: 1 } },
  title: { title: { seconds: 3 } },
  fonts: { fonts: {} },
  fit: { fit: true },
  logo: { logo: { seconds: 2 } },
  fade: { fade: {} },
  card: { card: {} },
  pace: { zoomCutEvery: 5 },
  look: { look: 'warm' },
  music: { musicDb: -14 },
};
const PLACES: Record<keyof typeof LOGO_PLACES, string> = { center: 'Centre', topRight: 'Top right', topLeft: 'Top left', bottomRight: 'Bottom right', bottomLeft: 'Bottom left' };
const options = (list: Record<string, string>, own?: string | null) => [...(own ? [{ value: '', label: own }] : []), ...Object.entries(list).map(([value, label]) => ({ value, label }))];

const Seconds: React.FC<{ value: number; label: string; min?: number; max?: number; onChange: (s: number) => void }> = ({ value, label, min = 0.5, max = 30, onChange }) => (
  <span className="flex items-center gap-1.5 text-[12px] text-slate-400">
    <input
      type="number"
      min={min}
      max={max}
      step={0.5}
      defaultValue={value}
      key={value}
      aria-label={label}
      onBlur={(e) => {
        const n = Number(e.target.value);
        if (n >= min && n <= max) onChange(n);
        else e.target.value = String(value);
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={`${field} w-[4.5rem] tabular-nums`}
    />
    s
  </span>
);

/** One part's own controls. What cannot be set here (a font, an own animation) is said in words. */
const Controls: React.FC<{ id: RowId; parts: FormatParts; onSay: (spec: unknown) => void; onFile: (row: 'logo' | 'card') => void }> = ({ id, parts, onSay, onFile }) => {
  const c = parts.captions ?? {};
  const pick = (value: string, list: ReturnType<typeof options>, label: string, onChange: (v: string) => void) => (
    <Select size="sm" className="min-w-[6.5rem]" searchable={false} ariaLabel={label} value={value} options={list} onChange={(v) => v && onChange(v)} />
  );
  const picture = (row: 'logo' | 'card', data: string, has: boolean, add: string) => (
    <>
      {data && <img src={data} alt="" className="h-7 max-w-[3.5rem] object-contain rounded" />}
      <button type="button" onClick={() => onFile(row)} className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default">
        <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
        {has ? 'Change' : add}
      </button>
    </>
  );
  /** The name whose number is this one; '' for one set by hand. */
  const named = (list: Record<string, number>, n: number) => Object.entries(list).find(([, v]) => Math.abs(v - n) < 0.01)?.[0] ?? '';
  switch (id) {
    case 'place':
      return pick(c.place ?? 'bottom', options({ bottom: 'Bottom', middle: 'Middle', top: 'Top' }), 'Where captions are', (place) => onSay({ captions: { place } }));
    case 'color':
      return <ColorPicker value={c.color ?? '#ffffff'} onChange={(color) => onSay({ captions: { color } })} label="Caption colour" />;
    case 'key':
      return (
        <>
          {pick(c.highlight ? 'said' : (c.autoWord ?? 'off'), options({ ...KEY_WORDS, said: 'The word being said' }), 'Which word stands out', (keyWord) => onSay({ captions: { keyWord } }))}
          {(c.highlight || (c.autoWord && c.autoWord !== 'off')) && <ColorPicker value={c.highlightColor ?? '#fcd34d'} onChange={(keyColor) => onSay({ captions: { keyColor } })} label="That word’s colour" />}
        </>
      );
    case 'letters':
      return pick(c.weight ?? 'bold', options({ regular: 'Regular', bold: 'Bold', black: 'Extra bold' }), 'How heavy the letters are', (weight) => onSay({ captions: { weight } }));
    case 'behind':
      return pick(c.background ?? 'box', options({ none: 'No box', box: 'A box', strip: 'A strip' }), 'What is behind the letters', (behind) => onSay({ captions: { behind } }));
    case 'motion': {
      const own = c.smart?.on || c.motion || c.pattern?.ids.length ? rowText(parts, 'motion') : null;
      return pick(own ? '' : (c.animIn ?? 'none'), options({ none: 'None', fade: 'Fade', pop: 'Pop', slide: 'Slide', words: 'Word by word' }, own), 'How captions come in', (comesIn) => onSay({ captions: { comesIn } }));
    }
    case 'cues':
      return (
        <>
          {pick(String(parts.cues?.words ?? 5), Array.from({ length: 15 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} ${i ? 'words' : 'word'}` })), 'Most words in a line', (n) => onSay({ captions: { words: Number(n) } }))}
          {pick(String(parts.cues?.lines ?? 1), options({ 1: '1 line', 2: '2 lines', 3: '3 lines' }), 'Lines at once', (n) => onSay({ captions: { lines: Number(n) } }))}
        </>
      );
    case 'title':
      return <Seconds value={parts.title!.seconds} label="How long the title stays" onChange={(seconds) => onSay({ title: { seconds } })} />;
    case 'logo': {
      const size = named(LOGO_SIZES, parts.logo!.transform?.zoom ?? 1);
      return (
        <>
          {picture('logo', parts.logo!.data, Boolean(parts.logo!.data), 'Add the picture')}
          {pick(parts.logo!.all ? 'all' : 'end', options({ end: 'At the end', all: 'Whole video' }), 'When the logo shows', (where) => onSay({ logo: { where } }))}
          {pick(size, options({ small: 'Small', medium: 'Medium', large: 'Large', full: 'Full' }, size ? null : 'Its own size'), 'How big the logo is', (s) => onSay({ logo: { size: s } }))}
          {pick(logoPlace(parts.logo!.transform) ?? '', options(PLACES, logoPlace(parts.logo!.transform) ? null : 'Its own place'), 'Where the logo is', (place) => onSay({ logo: { place } }))}
          {!parts.logo!.all && <Seconds value={parts.logo!.seconds} label="How long the logo stays" onChange={(seconds) => onSay({ logo: { seconds } })} />}
        </>
      );
    }
    case 'fade': {
      const [height, strength] = [named(FADE_HEIGHTS, parts.fade!.height), named(FADE_STRENGTHS, parts.fade!.strength)];
      return (
        <>
          {pick(height, options({ low: 'Low', medium: 'Medium', high: 'High' }, height ? null : 'Its own height'), 'How high the fade goes', (v) => onSay({ fade: { height: v } }))}
          {pick(strength, options({ soft: 'Soft', medium: 'Darker', dark: 'Black' }, strength ? null : 'Its own strength'), 'How dark the fade is', (v) => onSay({ fade: { strength: v } }))}
        </>
      );
    }
    case 'card':
      return (
        <>
          {picture('card', parts.card!.data, Boolean(parts.card!.file), 'Add a picture or video')}
          <Seconds value={Math.round(parts.card!.seconds * 10) / 10} max={parts.card!.duration ? Math.ceil(parts.card!.duration * 10) / 10 : 30} label="How long the end card stays" onChange={(seconds) => onSay({ card: { seconds } })} />
        </>
      );
    case 'pace':
      return <Seconds value={parts.pace!.seconds} min={1} label="Seconds between zoom cuts" onChange={(zoomCutEvery) => onSay({ zoomCutEvery })} />;
    case 'look':
      return pick(SAID_LOOKS.some((l) => l.id === parts.look!.look) ? parts.look!.look : '', options(Object.fromEntries(SAID_LOOKS.map((l) => [l.id, l.label])), parts.look!.look === 'grade' ? 'Its own colour' : null), 'The picture’s colour', (look) => onSay({ look }));
    case 'music': {
      const db = parts.music!.gainDb;
      const known: Record<string, string> = { '-20': 'Soft', '-14': 'Medium', '-8': 'Loud' };
      return pick(known[String(db)] ? String(db) : '', options(known, known[String(db)] ? null : rowText(parts, 'music')), 'How loud the music is', (v) => onSay({ musicDb: Number(v) }));
    }
  }
};

const HINTS: Partial<Record<RowId, string>> = {
  cues: 'For this format’s videos; other projects keep the app’s own',
  title: 'Its words are asked for with each video',
  fit: 'Letter size, line spacing and words a line that suit each language',
  caps: 'English and other Latin letters; Indian scripts have none',
  fade: 'Black from the bottom, under the captions and the logo',
  card: 'After the video ends, so nothing is covered',
  pace: 'V1 goes a little nearer and back, where a line starts',
  music: 'Of the music a project has; none is added',
};

/** A language's two fonts: what is used, picked by hand or the best there is. */
const LanguageFontRows: React.FC<{ parts: FormatParts; language: string; onLanguage: (l: string) => void; onSay: (spec: unknown) => void }> = ({ parts, language, onLanguage, onSay }) => {
  const fonts = parts.fonts!;
  return (
    <div className="basis-full flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1 text-[11.5px] text-slate-500">
        Language
        <Select size="sm" className="w-[9.5rem]" ariaLabel="The language the fonts are for" value={language} onChange={onLanguage} options={Object.entries(FONT_LANGUAGES).map(([l, { own }]) => ({ value: l, label: l, hint: own === l ? undefined : own }))} />
      </label>
      {(['title', 'captions'] as const).map((use) => {
        const { font, missing } = fontFor(fonts, use, language, drawsLanguage);
        const picked = fonts[use][language];
        return (
          <div key={use} className="flex flex-col gap-1 text-[11.5px] text-slate-500 min-w-0">
            <span className="flex items-center gap-1.5">
              {use === 'title' ? 'Title' : 'Captions'}
              {picked && (
                <button type="button" onClick={() => onSay({ fonts: { [language]: { [use]: null } } })} title={`Back to the best font for ${language}`} aria-label={`${use === 'title' ? 'Title' : 'Captions'}: back to the best font for ${language}`} className="text-slate-500 hover:text-slate-200 cursor-default">
                  <RotateCcw size={11} />
                </button>
              )}
            </span>
            <FontSelect value={font} sample={FONT_LANGUAGES[language].words} ariaLabel={`${use === 'title' ? 'Title' : 'Caption'} font for ${language}`} className="w-[11rem]" onChange={(f) => onSay({ fonts: { [language]: { [use]: f } } })} />
            {missing && <span className="text-amber-200/80">{missing} is not on this computer</span>}
          </div>
        );
      })}
    </div>
  );
};

interface Draft {
  id: string | null;
  name: string;
  from: EditFormat['from'];
  source: string;
  parts: FormatParts;
  off: Set<RowId>;
  rules: string;
  uses: string;
  ask: string;
}

export const FormatsWindow: React.FC<{
  project: BatchJob | null;
  /** How long the open project's timeline is. */
  length: number;
  start: 'list' | 'project';
  /** Video edit can be opened on the open project. */
  canUse: boolean;
  onClose: () => void;
}> = ({ project, length, start, canUse, onClose }) => {
  const formats = useFormats();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [making, setMaking] = useState(false);
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [language, setLanguage] = useState(() => fontLanguage(project?.language) ?? 'Hindi');
  const [tall, setTall] = useState(project?.videoFrame?.ratio === '9:16');
  const asking = useRef<AbortController | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const cardInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => asking.current?.abort(), []);
  const fail = (err: unknown, title: string) => reportError(err, { title, safe: 'Your saved formats are unchanged.' });
  useEffect(() => {
    void loadFormats().catch((err) => fail(err, 'The formats could not be read'));
    if (start === 'project') void readProject();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const back = () => {
    asking.current?.abort();
    setDraft(null);
    setMaking(false);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.stopPropagation();
      if (draft || making) back();
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draft, making, onClose]);

  const readProject = async () => {
    if (!project) return;
    setBusy(true);
    try {
      const parts = await formatOfProject(project, length);
      setDraft({ id: null, name: '', from: 'project', source: projectName(project), parts, off: new Set(), rules: '', uses: '', ask: '' });
    } catch (err) {
      fail(err, 'The project’s format could not be read');
    } finally {
      setBusy(false);
    }
  };
  /** A new one from what was said, or the open draft changed by it. */
  const read = async () => {
    if (!say.trim() || busy) return;
    const ctrl = new AbortController();
    asking.current = ctrl;
    setBusy(true);
    try {
      const said = await understandFormat(say.trim(), draft, ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (draft) setDraft({ ...draft, parts: said.parts, rules: said.rules, uses: said.uses, ask: said.ask, off: new Set([...draft.off].filter((id) => rowText(said.parts, id) === rowText(draft.parts, id))) });
      else setDraft({ id: null, name: said.name, from: 'said', source: '', parts: said.parts, off: new Set(), rules: said.rules, uses: said.uses, ask: said.ask });
      setSay('');
    } catch (err) {
      if (!ctrl.signal.aborted) fail(err, 'Dhvani could not read that');
    } finally {
      if (asking.current === ctrl) {
        asking.current = null;
        setBusy(false);
      }
    }
  };
  /** One that comes with Dhvani stays as it is: what is changed is a copy. */
  const copy = (f: EditFormat) => {
    setTall(!isWideReady(f.id));
    setDraft({ id: null, name: freeName(f.name), from: 'said', source: '', parts: f.parts, off: new Set(), rules: f.rules, uses: f.uses, ask: '' });
  };
  const freeName = (name: string) => {
    const has = new Set(formats.map((f) => f.name.toLowerCase()));
    for (let n = 1; ; n++) {
      const free = n === 1 ? `My ${name}` : `My ${name} ${n}`;
      if (!has.has(free.toLowerCase())) return free;
    }
  };
  const edit = (f: EditFormat) => setDraft({ id: f.id, name: f.name, from: f.from, source: f.source, parts: f.parts, off: new Set(), rules: f.rules, uses: f.uses, ask: '' });
  const change = (spec: unknown) => setDraft((d) => d && { ...d, parts: partsOfSpec(spec, d.parts) });
  const turn = (id: RowId, on: boolean) =>
    setDraft((d) => {
      if (!d) return d;
      const off = new Set(d.off);
      if (!on) off.add(id);
      else off.delete(id);
      return { ...d, off, parts: on && !hasRow(d.parts, id) ? partsOfSpec(START[id], d.parts) : d.parts };
    });
  const shown = useMemo(() => (draft ? withoutRows(draft.parts, draft.off) : {}), [draft]);
  const taken = draft && formats.some((f) => f.id !== draft.id && f.name.toLowerCase() === draft.name.trim().toLowerCase());
  const ready = draft && !taken ? cleanFormat({ id: draft.id ?? 'new', name: draft.name, from: draft.from, source: draft.source, parts: shown, rules: draft.rules, uses: draft.uses }) : null;
  const save = async () => {
    if (!ready) return;
    try {
      await saveFormat({ ...ready, id: draft!.id ?? crypto.randomUUID(), at: Date.now() });
      setNote(`${ready.name} is saved`);
      back();
    } catch (err) {
      fail(err, 'The format could not be saved');
    }
  };
  const takeFile = async (row: 'logo' | 'card', file: File | undefined) => {
    if (!file) return;
    try {
      const read = await (row === 'logo' ? withLogo : withCard)(draft?.parts ?? {}, file);
      setDraft((d) => (d?.parts[row] ? { ...d, parts: { ...d.parts, [row]: read[row] } } : d));
    } catch (err) {
      fail(err, row === 'logo' ? 'The logo could not be added' : 'The end card could not be added');
    }
  };
  const saveFile = async () => {
    const { name, text } = await formatsFile(formats);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const openFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const found = await readFormatsFile(await file.text(), () => crypto.randomUUID());
      const has = new Set(formats.map((f) => f.name.toLowerCase()));
      const fresh = found.filter((f) => !has.has(f.name.toLowerCase()));
      if (fresh.length) await changeFormats((now) => [...fresh, ...now]);
      const left = found.length - fresh.length;
      setNote([fresh.length ? `${fresh.length} added from ${file.name}` : '', left ? `${left} left out: a format of that name is here already` : ''].filter(Boolean).join('. ') || 'There was no format in that file');
    } catch (err) {
      fail(err, 'That file could not be opened');
    }
  };

  const sayBox = (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void read();
      }}
    >
      <textarea
        value={say}
        rows={draft ? 2 : 3}
        maxLength={1500}
        autoFocus={!draft}
        onChange={(e) => setSay(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void read();
        }}
        placeholder={draft ? 'Change it in words' : 'Say how such a video is edited, in any language'}
        aria-label={draft ? 'Change the format in words' : 'Say how the video is edited'}
        className={`${field} flex-1 min-w-0 !h-auto py-2 leading-relaxed resize-none`}
      />
      <button type="submit" disabled={!say.trim() || busy} title="Uses your AI key; nothing is kept before you save" className={`${toolPrimaryButton} self-end`}>
        <StableLabel at={busy ? 1 : 0} className="gap-2">
          <>{draft ? 'Change' : 'Read it'}</>
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> Reading…
          </>
        </StableLabel>
      </button>
    </form>
  );

  const way = (Icon: React.ComponentType<{ className?: string }>, title: string, text: string, body: React.ReactNode) => (
    <section className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <Icon className="w-4 h-4 mt-0.5 text-indigo-300 shrink-0" />
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold text-slate-100">{title}</h3>
          <p className="text-[12px] leading-relaxed text-slate-400">{text}</p>
        </div>
      </div>
      {body}
    </section>
  );

  return (
    <ToolWindow
      onClose={onClose}
      title={draft ? (draft.id ? draft.name || 'Format' : 'New format') : making ? 'New format' : 'Formats'}
      subtitle={draft ? (draft.source ? `Read from ${draft.source}. Turn off what is only that video’s` : 'What Dhvani understood. Turn off what each video should keep its own way') : 'How a whole video is edited, under one name, for any video later'}
      icon={ClipboardList}
      tone="indigo"
      widthClassName="max-w-[58rem]"
      heightClassName="h-[42rem]"
      bodyScrolls={false}
      closeOnBackdrop={!draft}
      footer={
        draft ? (
          <>
            <button type="button" onClick={back} className={toolTextButton}>
              Back
            </button>
            <span className="flex-1 min-w-0 text-right text-[12px] text-amber-300 truncate">{taken ? 'Another format has this name' : ''}</span>
            <button type="button" onClick={() => void save()} disabled={!ready} className={toolPrimaryButton}>
              Save format
            </button>
          </>
        ) : making ? (
          <>
            <button type="button" onClick={back} className={toolTextButton}>
              Back
            </button>
            <span className="flex-1" />
          </>
        ) : (
          <>
            <span role="status" className="flex-1 min-w-0 text-[12.5px] text-slate-400 truncate">
              {note ?? 'Kept on this computer. Chat in Video edit and AI apps use them by name, or by what they are for.'}
            </span>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" onClick={() => fileInput.current?.click()} title="Add a colleague’s formats beside yours" className={toolSecondaryButton}>
              Open a file
            </button>
            <button type="button" disabled={!formats.length} onClick={() => void saveFile().catch((err) => fail(err, 'The file could not be made'))} title="A file to give your team" className={toolSecondaryButton}>
              Save as a file
            </button>
            <button type="button" onClick={onClose} className={toolPrimaryButton}>
              Done
            </button>
          </>
        )
      }
    >
      {draft ? (
        <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_17rem] max-md:grid-cols-1 max-md:overflow-y-auto">
          <div className="min-h-0 md:overflow-y-auto custom-scrollbar p-5 flex flex-col gap-3 [&>*]:shrink-0">
            <label className="flex flex-col gap-1 text-[12px] text-slate-400">
              Name
              <input value={draft.name} maxLength={60} placeholder="Sadhguru Reel" onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={`${field} h-9 text-[13px]`} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-slate-400">
              For which videos
              <input value={draft.uses} maxLength={300} placeholder="প্রশ্নোত্তরের রিল, যেখানে কেউ সদগুরুকে প্রশ্ন করেন" onChange={(e) => setDraft({ ...draft, uses: e.target.value })} className={`${field} h-9 text-[13px]`} />
              <span className="text-[11.5px] text-slate-500">When you give no name, Chat and AI apps pick the format by this. When they are not sure, they ask you.</span>
            </label>
            <div className="flex flex-col divide-y divide-slate-800 rounded-xl border border-slate-800">
              {FORMAT_ROWS.map(({ id, label }) => {
                const on = hasRow(shown, id);
                return (
                  <div key={id} data-row={id} className="min-h-[2.9rem] px-3 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <Switch on={on} onChange={(v) => turn(id, v)} label={label} />
                    <div className={`flex-1 min-w-[9rem] ${on ? '' : 'opacity-60'}`}>
                      <p className="text-[12.5px] font-medium text-slate-100">{label}</p>
                      <p className="text-[11.5px] text-slate-500 truncate" title={on ? HINTS[id] : undefined}>
                        {on ? (HINTS[id] ?? rowText(shown, id)) : 'Each video keeps its own'}
                      </p>
                    </div>
                    {on && id === 'fonts' && <LanguageFontRows parts={shown} language={language} onLanguage={setLanguage} onSay={change} />}
                    {on && id !== 'fonts' && (
                      <div className="ml-auto flex items-center justify-end gap-2 shrink-0">
                        <Controls id={id} parts={shown} onSay={change} onFile={(row) => (row === 'logo' ? logoInput : cardInput).current?.click()} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void takeFile('logo', e.target.files?.[0]); e.target.value = ''; }} />
            <input ref={cardInput} type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm,.m4v" hidden onChange={(e) => { void takeFile('card', e.target.files?.[0]); e.target.value = ''; }} />
            <label className="flex flex-col gap-1 text-[12px] text-slate-400">
              Anything else, in words
              <textarea value={draft.rules} maxLength={2000} rows={3} onChange={(e) => setDraft({ ...draft, rules: e.target.value })} placeholder="One yellow word in a reel, never more" className={`${field} !h-auto py-2 leading-relaxed resize-none`} />
              <span className="text-[11.5px] text-slate-500">AI apps such as Claude and Codex follow this. Dhvani itself only does the parts above.</span>
            </label>
          </div>
          <div className="min-h-0 border-l border-slate-800 p-4 flex flex-col gap-3 max-md:border-l-0 max-md:border-t">
            <div className="flex-1 min-h-0 flex items-start justify-center">
              <FormatPicture parts={shown} tall={tall} language={shown.fonts || shown.fit ? language : undefined} className={tall ? 'h-full max-h-[24rem]' : 'w-full'} />
            </div>
            <Select size="sm" searchable={false} ariaLabel="The preview’s shape" value={tall ? 'tall' : 'wide'} onChange={(v) => setTall(v === 'tall')} options={[{ value: 'wide', label: 'On a wide video' }, { value: 'tall', label: 'On a reel (9:16)' }]} />
            {/* Its question, over the box it is answered in: at the head of the rows it pushed them all down */}
            {draft.ask && (
              <p role="status" className="rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-[12.5px] leading-relaxed text-amber-200">
                {draft.ask}
              </p>
            )}
            {sayBox}
          </div>
        </div>
      ) : making ? (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-5 flex flex-col gap-3 [&>*]:shrink-0">
          {way(
            MessageSquare,
            'Say it',
            'Only what you say goes in; every video keeps its own of the rest.',
            <>
              {sayBox}
              <button type="button" onClick={() => setSay(EXAMPLE)} className="self-start border-l-2 border-slate-700 hover:border-indigo-400 pl-2 text-left text-[12px] leading-relaxed !whitespace-normal text-slate-400 hover:text-slate-100 cursor-default">
                {EXAMPLE}
              </button>
            </>
          )}
          {way(
            FolderOpen,
            'From the open project',
            project ? `Reads how ${projectName(project)} is edited, exactly as it is. No AI is used.` : 'Open a project that is edited the way you like first.',
            <button type="button" onClick={() => void readProject()} disabled={!project || busy} className={`${toolSecondaryButton} self-start`}>
              Read this project
            </button>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-5 flex flex-col gap-3 [&>*]:shrink-0">
          <button type="button" onClick={() => { setNote(null); setMaking(true); }} className={`${toolSecondaryButton} self-start`}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            New format
          </button>
          {formats.length > 0 && <h3 className="text-[12.5px] font-semibold text-slate-300">Yours</h3>}
          {formats.map((f) => (
            <article key={f.id} data-format={f.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 flex items-center gap-3.5">
              <FormatPicture parts={f.parts} className="w-36 shrink-0" />
              <div className="flex-1 min-w-0">
                <h3 className="text-[13.5px] font-semibold text-slate-100 truncate">{f.name}</h3>
                <p className="text-[12px] leading-relaxed text-slate-400">{formatSummary(f)}</p>
                {f.uses && <p className="text-[12px] leading-relaxed text-slate-300 truncate" title={f.uses}>For: {f.uses}</p>}
                {f.rules && <p className="text-[12px] text-slate-500 truncate" title={f.rules}>{f.rules}</p>}
              </div>
              {asked === f.id ? (
                <div className="flex items-center gap-2">
                  <span className="text-[12px] text-slate-300">Delete it?</span>
                  <button type="button" onClick={() => setAsked(null)} className={toolTextButton}>Keep</button>
                  <button
                    type="button"
                    onClick={() => {
                      setAsked(null);
                      void deleteFormat(f.id).then(() => setNote(`${f.name} is deleted`), (err) => fail(err, 'The format could not be deleted'));
                    }}
                    className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-[12.5px] font-semibold text-white cursor-default"
                  >
                    Delete
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1">
                  {canUse && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        showFormatOnVideo(f.id);
                      }}
                      className={toolSecondaryButton}
                    >
                      <Film className="w-3.5 h-3.5" aria-hidden="true" />
                      Use on this video
                    </button>
                  )}
                  <button type="button" onClick={() => edit(f)} title="Change it" aria-label={`Change ${f.name}`} className={iconButton}>
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => setAsked(f.id)} title="Delete it" aria-label={`Delete ${f.name}`} className={iconButton}>
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </article>
          ))}
          <div className={`flex items-center justify-between gap-3 ${formats.length ? 'pt-3' : ''}`}>
            <h3 className="text-[12.5px] font-semibold text-slate-300">Ready-made</h3>
            <Select size="sm" className="w-[9.5rem]" ariaLabel="The language the ready-made formats are shown in" value={language} onChange={setLanguage} options={Object.entries(FONT_LANGUAGES).map(([l, { own }]) => ({ value: l, label: l, hint: own === l ? undefined : own }))} />
          </div>
          <div className="grid grid-cols-2 max-md:grid-cols-1 gap-3">
            {READY_FORMATS.map((f) => (
              <article key={f.id} data-format={f.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 flex gap-3.5">
                <FormatPicture parts={f.parts} tall={!isWideReady(f.id)} language={language} className={isWideReady(f.id) ? 'w-40 self-center shrink-0' : 'w-[6.5rem] shrink-0'} />
                <div className="flex-1 min-w-0 flex flex-col">
                  <h4 className="text-[13.5px] font-semibold text-slate-100 truncate">{f.name}</h4>
                  <p className="text-[12px] leading-relaxed text-slate-400">{aboutReady(f.id)}</p>
                  <div className="mt-auto pt-2 flex flex-wrap items-center gap-1.5">
                    {canUse && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          showFormatOnVideo(f.id);
                        }}
                        className={toolSecondaryButton}
                      >
                        <Film className="w-3.5 h-3.5" aria-hidden="true" />
                        Use
                      </button>
                    )}
                    <button type="button" onClick={() => copy(f)} title="Make it yours: add the logo, change anything" className={toolSecondaryButton}>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy and change
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </ToolWindow>
  );
};
