import React, { useEffect, useRef, useState } from 'react';
import { Check, Highlighter, Loader2, MapPin, Plus, RotateCcw, TriangleAlert, Waves, X } from 'lucide-react';
import {
  CAPTION_PRESETS,
  DEFAULT_CAPTION_STYLE,
  captionFont,
  captionLayers,
  captionWeight,
  drawCaption,
  type CaptionStyle,
} from '../services/captionStyle';
import type { WordTimingState } from './CaptionLook';
import { InspectorCard as Card, InspectorRange as Range, InspectorRow as Row, InspectorToggle as Toggle, Segmented, Swatches } from './InspectorCard';
import { FavouriteStar, startCardDrag, type LibraryMarks } from './LibraryMarks';
import { LookChoice, LookSlider, TextLookSections } from './TextLookSections';


/*
 * Video edit's Style tab: ready looks drawn as they really look, and the
 * style in cards. The Program beside it shows the captions on the video
 * itself; the looks are drawn with the same drawing as it and the MP4.
 */

const SAMPLE = 'यहाँ की हर ढलान कहती है';
const SAVED_KEY = 'dhvani.captionPresets.v1';

type Saved = { id: string; label: string; style: CaptionStyle };
export const loadSaved = (): Saved[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string' && p.style) : [];
  } catch {
    return [];
  }
};

/*
 * The saved looks, shared: the Inspector and the Effects Library each show
 * them, so a look saved in one shows in the other at once.
 */
const SAVED_EVENT = 'dhvani-caption-looks';
export const storeSaved = (next: Saved[]) => {
  localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(SAVED_EVENT));
};
const useSavedLooks = () => {
  const [saved, setSaved] = useState<Saved[]>(loadSaved);
  useEffect(() => {
    const reload = () => setSaved(loadSaved());
    window.addEventListener(SAVED_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => {
      window.removeEventListener(SAVED_EVENT, reload);
      window.removeEventListener('storage', reload);
    };
  }, []);
  return saved;
};

/**
 * The Save tile: a click turns it into a name box in place (Enter saves, Esc
 * lets go). The app draws the box itself: the desktop app never opens the
 * browser's own window.prompt, so asking with that saved nothing.
 */
const SaveLookTile: React.FC<{ small: boolean; taken: (name: string) => boolean; onSave: (name: string) => void }> = ({ small, taken, onSave }) => {
  const [name, setName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (name !== null) input.current?.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name !== null]);
  const height = small ? 'min-h-[62px]' : 'min-h-[84px]';
  if (name === null)
    return (
      <button
        type="button"
        onClick={() => setName('My look')}
        title="Save this look: keep it as it is now (font too), to pick again in any project"
        aria-label="Save this look"
        className={`${height} rounded-xl border border-dashed border-slate-600 hover:border-violet-400 text-slate-400 hover:text-violet-200 flex items-center justify-center cursor-default`}
      >
        <Plus className={small ? 'w-4 h-4' : 'w-5 h-5'} />
      </button>
    );
  const clean = name.trim().slice(0, 40);
  const clash = clean !== '' && taken(clean);
  const save = () => {
    if (!clean || clash) return;
    onSave(clean);
    setName(null);
  };
  return (
    <div className={`${height} col-span-2 rounded-xl border border-violet-400 bg-[#121316] p-1.5 flex flex-col justify-center gap-1.5`}>
      <input
        ref={input}
        autoFocus
        value={name}
        maxLength={40}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') setName(null);
        }}
        aria-label="Name for this look"
        placeholder="Name this look"
        className={`w-full rounded-md bg-slate-950 border ${clash ? 'border-amber-400/70' : 'border-slate-600 focus:border-violet-400'} px-1.5 py-1 text-[11.5px] text-slate-100 outline-none`}
      />
      <div className="flex items-center gap-1.5">
        {clash ? <span className="flex-1 min-w-0 truncate text-[10.5px] text-amber-300" title="A saved look already has this name">Name taken</span> : <span className="flex-1" />}
        <button type="button" onClick={() => setName(null)} className="px-2 py-0.5 rounded-md border border-slate-600 text-[10.5px] text-slate-300 hover:text-white cursor-default">
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!clean || clash}
          className="px-2 py-0.5 rounded-md bg-violet-500 hover:bg-violet-400 disabled:opacity-40 text-[10.5px] text-white cursor-default"
        >
          Save
        </button>
      </div>
    </div>
  );
};

/** Draws a caption over a still (or a dark frame) on a canvas sized to its box. */
const useStillCanvas = (
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  still: string | null,
  deps: unknown[]
) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!still) return setImg(null);
    const image = new Image();
    image.onload = () => setImg(image);
    image.src = still;
  }, [still]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (img) {
      // Cover the canvas with the still, cropped not stretched.
      const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    } else {
      // A plain dark card, a little lighter at the top: the look alone, crisp, as a text template shows it.
      const g = ctx.createRadialGradient(canvas.width / 2, 0, 0, canvas.width / 2, 0, Math.max(canvas.width, canvas.height) * 1.1);
      g.addColorStop(0, '#2a2c33');
      g.addColorStop(0.6, '#17181c');
      g.addColorStop(1, '#121316');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    draw(ctx, canvas.width, canvas.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, ...deps]);
  return ref;
};

const PresetTile: React.FC<{ label: string; style: CaptionStyle; on: boolean; onPick: () => void; onRemove?: () => void; small?: boolean; star?: React.ReactNode; onPreview?: (on: boolean) => void; card?: string }> = ({ label, style, on, onPick, onRemove, small = false, star, onPreview, card }) => {
  const ref = useStillCanvas((ctx, w, h) => drawCaption(ctx, 'हर ढलान', { ...style, size: 27, place: 'middle', margin: 0, animIn: 'none', animOut: 'none' }, w, h, style.highlight ? 1 : -1), null, [style]);
  return (
    <div className="group relative min-w-0">
      <button
        type="button"
        data-lib-card={card}
        draggable={Boolean(card)}
        onDragStart={(e) => card && startCardDrag(e, card)}
        onClick={() => {
          onPreview?.(false);
          onPick();
        }}
        onPointerEnter={() => onPreview?.(true)}
        onPointerLeave={() => onPreview?.(false)}
        onFocus={() => onPreview?.(true)}
        onBlur={() => onPreview?.(false)}
        className="block w-full text-left cursor-default"
      >
        <span className={`relative block rounded-lg overflow-hidden border ${on ? 'border-white' : 'border-edge group-hover:border-slate-500'}`}>
          <canvas ref={ref} className={`block w-full ${small ? 'h-[40px]' : 'aspect-video'}`} aria-hidden="true" />
          {on && (
            <span className="absolute right-1.5 top-1.5 w-4 h-4 rounded-full bg-violet-500 flex items-center justify-center">
              <Check className="w-2.5 h-2.5" />
            </span>
          )}
          {star}
        </span>
        <span className={`block mt-1 px-0.5 text-[11px] truncate ${on ? 'text-white' : 'text-slate-400 group-hover:text-slate-100'}`}>{label}</span>
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${label}`}
          title="Remove this saved look"
          className="absolute left-1 top-1 w-5 h-5 rounded bg-black/60 text-slate-300 hover:text-white items-center justify-center hidden group-hover:flex cursor-default"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
};

/** The ready caption looks a search finds (the Effects Library's one search). */
export const findCaptionLooks = (query: string) => {
  const q = query.trim().toLowerCase();
  return CAPTION_PRESETS.filter((p) => !q || p.label.toLowerCase().includes(q)).map((p) => p.id);
};

export const StylePanel: React.FC<{
  style: CaptionStyle;
  onChange: (style: CaptionStyle) => void;
  wordTiming: WordTimingState;
  /** The caption whose font is loaded first; a sample line without one. */
  sample?: string;
  /** Only the ready looks ('looks', the Effects Library), or only the settings ('settings', the Inspector); both when left out. */
  part?: 'looks' | 'settings';
  /** The looks as small tiles, four across, over the settings (the Inspector). */
  compactLooks?: boolean;
  /** How many captions the style is for, said once at the top. */
  forAll?: number;
  /** The Effects Library's one search (ready looks only). */
  query?: string;
  /** Only these ready looks, in this order (Favourites, Recently used); just the tiles. */
  only?: string[];
  marks?: LibraryMarks;
  /** Apply to: the style for all captions, or one caption's own look (the Inspector, a caption picked). */
  scope?: { value: 'all' | 'this'; onChange: (v: 'all' | 'this') => void; own: boolean; onClearOwn: () => void; index: number };
  /** Pointing at a ready look shows the captions in it on the picture (the Viewer's Preview); null when the pointer leaves. */
  onPreview?: (look: { style: CaptionStyle; label: string } | null) => void;
}> = ({ style, onChange, wordTiming, sample, part, compactLooks = false, forAll, query, only, marks, scope, onPreview }) => {
  const bare = only !== undefined || query !== undefined;
  const found = query !== undefined ? findCaptionLooks(query) : null;
  const presets = (only ? only.map((id) => CAPTION_PRESETS.find((p) => p.id === id)).filter((p): p is (typeof CAPTION_PRESETS)[number] => Boolean(p)) : CAPTION_PRESETS).filter(
    (p) => !found || found.includes(p.id)
  );
  const set = (patch: Partial<CaptionStyle>) => onChange({ ...style, ...patch });
  const text = (sample || SAMPLE).replace(/\s*\n\s*/g, ' ');
  const saved = useSavedLooks();
  /** The Effects Library's Styles page: every look, or only yours. */
  const [onlyYours, setOnlyYours] = useState(false);
  /** A look just deleted, with where it was, for "Undo" a few seconds. */
  const [deleted, setDeleted] = useState<{ look: Saved; at: number } | null>(null);
  useEffect(() => {
    if (!deleted) return;
    const t = window.setTimeout(() => setDeleted(null), 6000);
    return () => window.clearTimeout(t);
  }, [deleted]);
  // The font itself, before drawing with it.
  useEffect(() => {
    document.fonts?.load(captionFont(style, 24), text).catch(() => {});
  }, [style.font, style.weight, text]);

  const isSaved = (p: CaptionStyle) => JSON.stringify(p) === JSON.stringify(style);
  const isPreset = (p: Partial<CaptionStyle>) => Object.entries(p).every(([k, v]) => (style as unknown as Record<string, unknown>)[k] === v);
  const nameTaken = (name: string) => saved.some((p) => p.label.trim().toLowerCase() === name.toLowerCase());
  const savePreset = (label: string) => storeSaved([...loadSaved(), { id: `my${Date.now().toString(36)}`, label, style }]);
  const removePreset = (id: string) => {
    const now = loadSaved();
    const at = now.findIndex((p) => p.id === id);
    if (at < 0) return;
    setDeleted({ look: now[at], at });
    storeSaved(now.filter((p) => p.id !== id));
  };
  const undoDelete = () => {
    if (!deleted) return;
    const now = loadSaved().filter((p) => p.id !== deleted.look.id);
    storeSaved([...now.slice(0, deleted.at), deleted.look, ...now.slice(deleted.at)]);
    setDeleted(null);
  };
  /** The Library's own Styles page (not the Inspector, not a search or Favourites). */
  const libraryPage = part === 'looks' && !bare;
  const yoursOnly = libraryPage && onlyYours;
  const timingNote =
    (style.highlight || style.animIn === 'words') &&
    (wordTiming.status === 'timing' ? (
      <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Measuring when each word is said (ElevenLabs)…
      </p>
    ) : wordTiming.status === 'failed' ? (
      <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
        <TriangleAlert className="w-3.5 h-3.5 mt-px text-amber-400" />
        <span>
          The words couldn't be measured, so they go by length for now.{' '}
          <button type="button" onClick={wordTiming.retry} className="underline underline-offset-2 text-slate-300 cursor-default">
            Try again
          </button>
        </span>
      </p>
    ) : null);
  const weightName = { regular: 'Regular', bold: 'Bold', black: 'Black' }[style.weight];
  /** A section's ↺: its own settings back to the plain look captions start with. */
  const resetOf = (keys: (keyof CaptionStyle)[]) => ({
    onReset: () => set(Object.fromEntries(keys.map((k) => [k, DEFAULT_CAPTION_STYLE[k]])) as Partial<CaptionStyle>),
    resetDisabled: keys.every((k) => JSON.stringify(style[k]) === JSON.stringify(DEFAULT_CAPTION_STYLE[k])),
    resetTip: 'As the plain look captions start with',
  });

  return (
    <div className={`${bare || part === 'settings' ? '' : 'flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar pr-0.5'} flex flex-col gap-3 [&>*]:shrink-0`}>
      {/* Ready looks: the Program above plays them on the video itself */}
      {part !== 'settings' && (
      <>
      {!bare && (
      <div className="flex items-center gap-2 px-0.5">
        <span className="text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold">Looks</span>
        <span className="flex-1 min-w-0 truncate text-right text-[11px] text-slate-500">
          {style.font} · {weightName} · {style.size.toFixed(1)} % · {style.place}
        </span>
        <button type="button" onClick={() => onChange(DEFAULT_CAPTION_STYLE)} className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 cursor-default" title="The plain look captions start with">
          <RotateCcw className="w-3 h-3" /> Reset
        </button>
      </div>
      )}
      {scope ? (
        <div className="flex flex-col gap-1.5 -mt-1">
          <LookChoice
            label="Apply to"
            value={scope.value}
            options={[
              ['all', `All ${forAll ?? ''}`.trim(), 'Change the look of every caption'],
              ['this', `Caption ${scope.index + 1}`, 'Change only this caption: it keeps a look of its own'],
            ]}
            onChange={scope.onChange}
          />
          {scope.own && (
            <p className="px-0.5 text-[11px] text-amber-200/90 flex items-center gap-2">
              <span className="flex-1 min-w-0">Caption {scope.index + 1} has a look of its own.</span>
              <button type="button" onClick={scope.onClearOwn} className="shrink-0 underline underline-offset-2 text-slate-300 hover:text-white cursor-default" title="This caption takes the look of all captions again">
                Use the look for all
              </button>
            </p>
          )}
        </div>
      ) : (
        forAll !== undefined && <p className="px-0.5 -mt-1 text-[11px] text-slate-500">The look is the same for all {forAll} captions.</p>
      )}
      {libraryPage && (
        <div role="tablist" aria-label="Which looks" className="flex flex-wrap gap-1 -mt-1">
          {([
            [false, 'All'],
            [true, `Yours${saved.length ? ` ${saved.length}` : ''}`],
          ] as const).map(([yours, name]) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={onlyYours === yours}
              onClick={() => setOnlyYours(yours)}
              title={yours ? 'Only the looks you saved' : undefined}
              className={`h-5 px-2 rounded-full border text-[10.5px] leading-none whitespace-nowrap cursor-default transition-colors ${
                onlyYours === yours ? 'bg-violet-500/20 border-violet-400/50 text-violet-50' : 'bg-white/[0.04] border-transparent text-slate-400 hover:text-slate-100 hover:bg-white/[0.08]'
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {yoursOnly && saved.length === 0 && (
        <p className="px-0.5 text-[11px] text-slate-500">No saved looks yet. Set a look in the Inspector, then Save this look: it shows here for every project.</p>
      )}
      <div className={`grid ${compactLooks ? 'grid-cols-4 gap-1.5' : 'grid-cols-3 gap-2'}`}>
        {!yoursOnly && presets.map((p) => (
          <PresetTile
            key={p.id}
            small={compactLooks}
            label={p.label}
            style={{ ...style, ...p.style, shade: undefined }}
            on={isPreset(p.style) && !style.shade}
            onPick={() => {
              marks?.used('style', p.id);
              set({ ...p.style, shade: undefined });
            }}
            star={<FavouriteStar marks={marks} kind="style" id={p.id} label={p.label} className="left-1 top-1" />}
            card={`style:${p.id}`}
            onPreview={onPreview && ((on) => onPreview(on ? { style: { ...style, ...p.style, shade: undefined }, label: p.label } : null))}
          />
        ))}
        {!bare && saved.map((p) => (
          <PresetTile
            key={p.id}
            small={compactLooks}
            label={p.label}
            style={p.style}
            on={isSaved(p.style)}
            onPick={() => onChange(p.style)}
            onRemove={() => removePreset(p.id)}
            onPreview={onPreview && ((on) => onPreview(on ? { style: p.style, label: p.label } : null))}
          />
        ))}
        {!bare && <SaveLookTile small={compactLooks} taken={nameTaken} onSave={savePreset} />}
      </div>
      {!bare && deleted && (
        <p className="px-0.5 -mt-1 text-[11px] text-slate-400 flex items-center gap-2">
          <span className="flex-1 min-w-0 truncate">Deleted "{deleted.look.label}"</span>
          <button type="button" onClick={undoDelete} className="shrink-0 underline underline-offset-2 text-slate-200 hover:text-white cursor-default">
            Undo
          </button>
        </p>
      )}
      </>
      )}
      {part !== 'looks' && (
      <>

      <TextLookSections
        shade={style.shade}
        onShade={(shade) => set({ shade })}
        layers={captionLayers(style)}
        baseLayers={captionLayers({ ...style, shade: undefined })}
        base={{ weight: captionWeight({ ...style, shade: undefined }), lineHeight: 1.3, maxWidth: 0.9 }}
        font={style.font}
        onFont={(font) => set({ font })}
        sample={text}
        size={style.size}
        sizeRange={[2.5, 15]}
        onSize={(size) => set({ size })}
        sizeDirty={style.size !== DEFAULT_CAPTION_STYLE.size}
        onSizeReset={() => set({ size: DEFAULT_CAPTION_STYLE.size })}
        color={style.color}
        onColor={(color) => set({ color })}
        colorDirty={style.color !== DEFAULT_CAPTION_STYLE.color}
        onColorReset={() => set({ color: DEFAULT_CAPTION_STYLE.color })}
      />

      <Card icon={MapPin} title="Position" value={`${style.place}${style.place === 'middle' ? '' : ` · ${style.margin.toFixed(1)} %`}`} {...resetOf(['place', 'margin', 'offsetX'])}>
        <LookChoice
          label="Place"
          value={style.place}
          options={[
            ['top', 'Top'],
            ['middle', 'Middle'],
            ['bottom', 'Bottom'],
          ]}
          onChange={(place) => set({ place })}
          dirty={style.place !== DEFAULT_CAPTION_STYLE.place}
          onReset={() => set({ place: DEFAULT_CAPTION_STYLE.place })}
        />
        {style.place !== 'middle' && (
          <LookSlider
            label="From edge"
            value={style.margin}
            min={0}
            max={30}
            step={0.5}
            digits={1}
            unit=" %"
            onChange={(margin) => set({ margin })}
            dirty={style.margin !== DEFAULT_CAPTION_STYLE.margin}
            onReset={() => set({ margin: DEFAULT_CAPTION_STYLE.margin })}
          />
        )}
        <LookSlider
          label="Left · right"
          value={style.offsetX ?? 0}
          min={-45}
          max={45}
          step={0.5}
          digits={1}
          scale={100}
          unit=" %"
          onChange={(offsetX) => set({ offsetX: offsetX || undefined })}
          dirty={Boolean(style.offsetX)}
          onReset={() => set({ offsetX: undefined })}
        />
      </Card>

      <Card icon={Highlighter} title="Word highlight" value={style.highlight ? `on${style.highlightPop ? ' · grows' : ''}` : 'off'} {...resetOf(['highlight', 'highlightColor', 'highlightPop'])}>
        <Row label="Light the word being said">
          <Toggle label="Light the word being said" on={style.highlight} onChange={(highlight) => set({ highlight })} />
        </Row>
        {style.highlight && (
          <>
            <Row label="Its colour">
              <Swatches label="Highlight colour" value={style.highlightColor} colors={['#fcd34d', '#38bdf8', '#34d399', '#f472b6']} onChange={(highlightColor) => set({ highlightColor })} />
            </Row>
            <Row label="Grow it a little">
              <Toggle label="Grow the word a little" on={style.highlightPop} onChange={(highlightPop) => set({ highlightPop })} />
            </Row>
          </>
        )}
        {timingNote}
      </Card>

      <Card icon={Waves} title="Motion" value={`${style.animIn === 'none' ? 'at once' : style.animIn === 'words' ? 'word by word' : `${style.animIn} in`} · ${style.animOut === 'fade' ? 'fade out' : 'goes at once'}`} {...resetOf(['animIn', 'animOut', 'animSeconds'])}>
        <div className="grid grid-cols-5 gap-1.5 pt-2">
          {(
            [
              ['none', 'None', 'Aa'],
              ['fade', 'Fade', 'Aa'],
              ['pop', 'Pop', 'Aa'],
              ['slide', 'Slide', 'Aa'],
              ['words', 'Words', 'अ…'],
            ] as [CaptionStyle['animIn'], string, string][]
          ).map(([id, label, glyph]) => (
            <button
              key={id}
              type="button"
              aria-pressed={style.animIn === id}
              onClick={() => set({ animIn: id })}
              className={`group rounded-lg border py-2 flex flex-col items-center gap-1 cursor-default ${style.animIn === id ? 'border-violet-400/70 bg-violet-500/15 text-violet-100' : 'border-edge bg-[#121316] text-slate-300 hover:border-slate-500'}`}
            >
              <span className={`text-[12px] font-bold motion-tile motion-${id}`}>{glyph}</span>
              <span className="text-[10px]">{label}</span>
            </button>
          ))}
        </div>
        <Row label="Going">
          <Segmented
            label="Going"
            value={style.animOut}
            options={[
              ['none', 'At once'],
              ['fade', 'Fade out'],
            ]}
            onChange={(animOut) => set({ animOut })}
          />
        </Row>
        {(style.animIn === 'fade' || style.animIn === 'pop' || style.animIn === 'slide' || style.animOut === 'fade') && (
          <Range label="Takes" value={style.animSeconds} min={0.1} max={1} step={0.05} shown={`${style.animSeconds.toFixed(2)} s`} onChange={(animSeconds) => set({ animSeconds })} />
        )}
        {style.animIn === 'words' && !style.highlight && timingNote}
      </Card>
      <p className="text-[11px] text-slate-500 pb-2">The MP4 shows the captions exactly as this preview draws them.</p>
      </>
      )}
    </div>
  );
};
