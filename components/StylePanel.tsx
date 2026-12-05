import React, { useEffect, useRef, useState } from 'react';
import { Check, Highlighter, Loader2, MapPin, PenLine, Plus, RotateCcw, Square, TriangleAlert, Type, Waves, X } from 'lucide-react';
import { Select } from './Select';
import { FontScriptNote, FontSelect } from './FontSelect';
import {
  CAPTION_PRESETS,
  DEFAULT_CAPTION_STYLE,
  captionFont,
  drawCaption,
  type CaptionStyle,
} from '../services/captionStyle';
import type { WordTimingState } from './CaptionLook';
import { InspectorCard as Card, InspectorRange as Range, InspectorRow as Row, InspectorToggle as Toggle, Segmented, Swatches } from './InspectorCard';
import { FavouriteStar, type LibraryMarks } from './LibraryMarks';


/*
 * Video edit's Style tab: ready looks drawn as they really look, and the
 * style in cards. The Program beside it shows the captions on the video
 * itself; the looks are drawn with the same drawing as it and the MP4.
 */

const SAMPLE = 'यहाँ की हर ढलान कहती है';
const SAVED_KEY = 'dhvani.captionPresets.v1';

type Saved = { id: string; label: string; style: CaptionStyle };
const loadSaved = (): Saved[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string' && p.style) : [];
  } catch {
    return [];
  }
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

const PresetTile: React.FC<{ label: string; style: CaptionStyle; on: boolean; onPick: () => void; onRemove?: () => void; small?: boolean; star?: React.ReactNode }> = ({ label, style, on, onPick, onRemove, small = false, star }) => {
  const ref = useStillCanvas((ctx, w, h) => drawCaption(ctx, 'हर ढलान', { ...style, size: 27, place: 'middle', margin: 0, animIn: 'none', animOut: 'none' }, w, h, style.highlight ? 1 : -1), null, [style]);
  return (
    <div className={`group relative rounded-xl overflow-hidden border ${on ? 'border-violet-400 ring-2 ring-violet-400/40' : 'border-edge hover:border-slate-500'}`}>
      <button type="button" onClick={onPick} className="block w-full text-left cursor-default">
        <span className="relative block">
          <canvas ref={ref} className={`block w-full ${small ? 'h-[40px]' : 'h-[58px]'}`} aria-hidden="true" />
          {on && (
            <span className="absolute right-1.5 top-1.5 w-4 h-4 rounded-full bg-violet-500 flex items-center justify-center">
              <Check className="w-2.5 h-2.5" />
            </span>
          )}
          {star}
        </span>
        <span className={`block px-2 ${small ? 'py-1 text-[10.5px]' : 'py-1.5 text-[11px]'} bg-[#121316] truncate ${on ? 'text-violet-100' : 'text-slate-300'}`}>{label}</span>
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
}> = ({ style, onChange, wordTiming, sample, part, compactLooks = false, forAll, query, only, marks }) => {
  const bare = only !== undefined || query !== undefined;
  const found = query !== undefined ? findCaptionLooks(query) : null;
  const presets = (only ? only.map((id) => CAPTION_PRESETS.find((p) => p.id === id)).filter((p): p is (typeof CAPTION_PRESETS)[number] => Boolean(p)) : CAPTION_PRESETS).filter(
    (p) => !found || found.includes(p.id)
  );
  const set = (patch: Partial<CaptionStyle>) => onChange({ ...style, ...patch });
  const text = (sample || SAMPLE).replace(/\s*\n\s*/g, ' ');
  const [saved, setSaved] = useState<Saved[]>(loadSaved);
  // The font itself, before drawing with it.
  useEffect(() => {
    document.fonts?.load(captionFont(style, 24), text).catch(() => {});
  }, [style.font, style.weight, text]);

  const isSaved = (p: CaptionStyle) => JSON.stringify(p) === JSON.stringify(style);
  const isPreset = (p: Partial<CaptionStyle>) => Object.entries(p).every(([k, v]) => (style as unknown as Record<string, unknown>)[k] === v);
  const savePreset = () => {
    const label = window.prompt('A name for this look:', 'My look');
    if (!label) return;
    const next = [...saved, { id: `my${Date.now().toString(36)}`, label: label.slice(0, 40), style }];
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  };
  const removePreset = (id: string) => {
    const next = saved.filter((p) => p.id !== id);
    setSaved(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  };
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
    <div className={`${bare ? '' : 'flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5'} flex flex-col gap-3 [&>*]:shrink-0`}>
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
      {forAll !== undefined && <p className="px-0.5 -mt-1 text-[11px] text-slate-500">The look is the same for all {forAll} captions.</p>}
      <div className={`grid ${compactLooks ? 'grid-cols-4 gap-1.5' : 'grid-cols-3 gap-2'}`}>
        {presets.map((p) => (
          <PresetTile
            key={p.id}
            small={compactLooks}
            label={p.label}
            style={{ ...style, ...p.style }}
            on={isPreset(p.style)}
            onPick={() => {
              marks?.used('style', p.id);
              set(p.style);
            }}
            star={<FavouriteStar marks={marks} kind="style" id={p.id} label={p.label} className="left-1 top-1" />}
          />
        ))}
        {!bare && saved.map((p) => (
          <PresetTile key={p.id} small={compactLooks} label={p.label} style={p.style} on={isSaved(p.style)} onPick={() => onChange(p.style)} onRemove={() => removePreset(p.id)} />
        ))}
        {!bare && (
        <button
          type="button"
          onClick={savePreset}
          title="Keep the look as it is now (font too), to pick again in any project"
          className={`${compactLooks ? 'min-h-[62px] text-[10.5px]' : 'min-h-[84px] text-[11px]'} rounded-xl border border-dashed border-slate-600 hover:border-violet-400 text-slate-400 hover:text-violet-200 flex flex-col items-center justify-center gap-1 cursor-default`}
        >
          <Plus className="w-4 h-4" /> Save this look
        </button>
        )}
      </div>
      </>
      )}
      {part !== 'looks' && (
      <>

      <Card icon={Type} title="Text" value={`${style.font} · ${weightName} · ${style.size.toFixed(1)} %`} {...resetOf(['font', 'weight', 'bold', 'size', 'color'])}>
        <Row label="Font">
          <FontSelect value={style.font} onChange={(font) => set({ font })} ariaLabel="Caption font" className="w-[210px]" sample={text} />
        </Row>
        <FontScriptNote font={style.font} sample={text} />
        <Row label="Weight">
          <Segmented
            label="Weight"
            value={style.weight}
            options={[
              ['regular', 'Regular'],
              ['bold', 'Bold'],
              ['black', 'Black'],
            ]}
            onChange={(weight) => set({ weight, bold: weight !== 'regular' })}
          />
        </Row>
        <Range label="Size" value={style.size} min={2.5} max={12} step={0.1} shown={`${style.size.toFixed(1)} %`} onChange={(size) => set({ size })} />
        <Row label="Colour">
          <Swatches label="Text colour" value={style.color} colors={['#ffffff', '#fde047', '#fcd34d', '#38bdf8', '#f472b6', '#111111']} onChange={(color) => set({ color })} />
        </Row>
      </Card>

      <Card icon={PenLine} title="Outline & shadow" value={`${style.outline > 0 ? `${style.outline} px` : 'no outline'} · ${style.shadow === 'none' ? 'no shadow' : `${style.shadow} shadow`}`} {...resetOf(['outline', 'outlineColor', 'shadow'])}>
        <Range label="Outline" value={style.outline} min={0} max={12} step={0.5} shown={style.outline > 0 ? `${style.outline} px` : 'none'} onChange={(outline) => set({ outline })} />
        {style.outline > 0 && (
          <Row label="Outline colour">
            <Swatches label="Outline colour" value={style.outlineColor} colors={['#000000', '#1e1b4b', '#7c2d12', '#ffffff']} onChange={(outlineColor) => set({ outlineColor })} />
          </Row>
        )}
        <Row label="Shadow">
          <Segmented
            label="Shadow"
            value={style.shadow}
            options={[
              ['none', 'None'],
              ['soft', 'Soft'],
              ['hard', 'Hard'],
              ['glow', 'Glow'],
            ]}
            onChange={(shadow) => set({ shadow })}
          />
        </Row>
      </Card>

      <Card icon={Square} title="Background" value={style.background === 'none' ? 'none' : style.background === 'box' ? 'box' : 'full strip'} {...resetOf(['background', 'box', 'boxColor', 'boxOpacity'])}>
        <Row label="Behind the text">
          <Segmented
            label="Background"
            value={style.background}
            options={[
              ['none', 'None'],
              ['box', 'Box'],
              ['strip', 'Full strip'],
            ]}
            onChange={(background) => set({ background, box: background === 'box' })}
          />
        </Row>
        {style.background !== 'none' && (
          <>
            <Row label="Colour">
              <Swatches label="Background colour" value={style.boxColor} colors={['#000000', '#111827', '#b91c1c', '#1d4ed8', '#ffffff']} onChange={(boxColor) => set({ boxColor })} />
            </Row>
            <Range
              label="See-through"
              value={1 - style.boxOpacity}
              min={0}
              max={1}
              step={0.05}
              shown={`${Math.round((1 - style.boxOpacity) * 100)} %`}
              onChange={(v) => set({ boxOpacity: Math.round((1 - v) * 100) / 100 })}
            />
          </>
        )}
      </Card>

      <Card icon={MapPin} title="Position" value={`${style.place}${style.place === 'middle' ? '' : ` · ${style.margin.toFixed(1)} %`}`} {...resetOf(['place', 'margin'])}>
        <div className="flex gap-3 items-center pt-2">
          <div className="relative w-[120px] h-[68px] rounded-md overflow-hidden border border-edge shrink-0 bg-[#1b1c20]" aria-hidden="true">
            <span className="absolute inset-[6%] border border-dashed border-amber-300/50 rounded-sm" />
            <span
              className="absolute inset-x-4 h-2.5 rounded-sm bg-violet-400/90"
              style={style.place === 'top' ? { top: `${style.margin}%` } : style.place === 'middle' ? { top: 'calc(50% - 5px)' } : { bottom: `${style.margin}%` }}
            />
          </div>
          <div className="flex-1 flex flex-col gap-2">
            <Segmented
              label="Place"
              value={style.place}
              options={[
                ['top', 'Top'],
                ['middle', 'Middle'],
                ['bottom', 'Bottom'],
              ]}
              onChange={(place) => set({ place })}
            />
            {style.place !== 'middle' && <Range label="From the edge" value={style.margin} min={0} max={30} step={0.5} shown={`${style.margin.toFixed(1)} %`} onChange={(margin) => set({ margin })} />}
          </div>
        </div>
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
