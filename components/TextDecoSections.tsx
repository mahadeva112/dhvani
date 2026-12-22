import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Frame, ImagePlus, Phone, Shapes, Trash2, UserSquare } from 'lucide-react';
import { pickTextPart, useTextPart } from '../services/textPartPick';
import { InspectorCard } from './InspectorCard';
import { Select } from './Select';
import { LookChoice, LookColor, LookSlider } from './TextLookSections';
import { IconMark, IconPicker } from './IconsPage';
import { decoIconName, iconDeco, type TextIcon } from '../services/iconItem';
import { DECO_KINDS, DEFAULT_BACKDROP, DEFAULT_PICTURE, newDeco, PARTICLE_FX, SHAPES, shapeFromSvg, type DecoIn, type ParticleFx, type DecoKind, type ShadeBackdrop, type ShadeDeco, type ShadePicture } from '../services/textDeco';
import type { TextShade } from '../services/textShade';

/*
 * The Style tab's shapes round a text or a caption (Decoration), the plate
 * behind it (Backdrop) and a picture beside it. Shapes come in on their own
 * timing and leave in turn as the text ends; see services/textDeco.ts.
 */

const SWATCH = ['#ffffff', '#000000', '#818cf8', '#fde047', '#f97316', '#ef4444', '#22c55e', '#38bdf8'];

/** A small drawing of each shape, for its tile. */
const KindIcon: React.FC<{ kind: DecoKind }> = ({ kind }) => {
  const c = 'currentColor';
  switch (kind) {
    case 'bar':
      return <span className="block w-1 h-4 rounded-sm" style={{ background: c }} />;
    case 'line':
      return <span className="block w-6 h-[2px] rounded-sm" style={{ background: c }} />;
    case 'panel':
      return <span className="block w-6 h-3.5 rounded-sm opacity-50" style={{ background: c }} />;
    case 'frame':
      return <span className="block w-6 h-3.5 border-2 rounded-[1px]" style={{ borderColor: c }} />;
    case 'dot':
      return <span className="block w-2 h-2 rounded-full" style={{ background: c }} />;
    case 'meter':
      return <span className="block w-6 h-1 rounded-sm" style={{ background: `linear-gradient(90deg, ${c} 60%, #34363c 60%)` }} />;
    case 'sweep':
      return <span className="block w-6 h-2.5" style={{ background: 'linear-gradient(90deg, transparent, currentColor, transparent)' }} />;
    case 'letterbox':
      return <span className="block w-6 h-4" style={{ background: 'linear-gradient(currentColor 25%, transparent 25% 75%, currentColor 75%)' }} />;
    case 'path':
      return (
        <svg width="24" height="14" viewBox="0 0 24 14" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M2 11 C8 2 15 2 22 6" />
        </svg>
      );
    case 'particles':
      return (
        <svg width="24" height="14" viewBox="0 0 24 14" fill={c} aria-hidden="true">
          <circle cx="4" cy="4" r="1.5" />
          <circle cx="12" cy="10" r="1.2" />
          <circle cx="19" cy="3" r="1.8" />
          <circle cx="21" cy="11" r="1" />
        </svg>
      );
  }
};

const INS: [DecoIn, string, string][] = [
  ['none', 'None', 'There from the start'],
  ['fade', 'Fade', 'Fades in'],
  ['grow', 'Grow', 'Grows out from one end'],
  ['wipe', 'Wipe', 'Is wiped in'],
  ['pop', 'Pop', 'Pops up from nothing'],
  ['slide', 'Slide', 'Slides in from the side'],
  ['draw', 'Draw on', 'A drawn shape: drawn along its line like a pen'],
];

/** A picture from the computer, made no larger than it needs to be, as a data URL. */
const readPicture = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const most = 1400;
      const s = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      // A PNG keeps a logo's see-through parts; a photo is smaller as a JPEG.
      resolve(file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That picture could not be opened.'));
    };
    img.src = url;
  });

const PictureButton: React.FC<{ src: string; onPick: (src: string) => void; label: string }> = ({ src, onPick, label }) => {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span className="w-[78px] shrink-0 text-[12px] text-slate-400 truncate">{label}</span>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="flex-1 min-w-0 h-[26px] rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e] px-2 text-[11px] text-slate-300 hover:border-slate-500 flex items-center gap-2 cursor-default"
      >
        {src ? <img src={src} alt="" className="h-5 w-8 object-cover rounded-sm" /> : <ImagePlus className="w-3.5 h-3.5 text-slate-500" />}
        <span className="truncate">{src ? 'Change picture…' : 'Pick a picture… (PNG, JPG)'}</span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void readPicture(f).then(onPick, () => undefined);
        }}
      />
      <span className="w-4 shrink-0" />
    </div>
  );
};

export const TextDecoSections: React.FC<{ shade: TextShade; put: (patch: Partial<TextShade>) => void; color: string; partOf?: string }> = ({ shade, put, color, partOf }) => {
  const decos = shade.deco ?? [];
  const [picked, setPickedHere] = useState(0);
  const pickedPart = useTextPart(partOf);
  /** A shape picked here is picked on the Viewer too. */
  const setPicked = (i: number) => {
    setPickedHere(i);
    if (partOf && decos[i]) pickTextPart(partOf, `deco:${i}`);
  };
  // A shape picked on the Viewer: its rows here.
  const viewerDeco = pickedPart?.part.startsWith('deco:') ? Number(pickedPart.part.slice(5)) : -1;
  useEffect(() => {
    if (viewerDeco >= 0) setPickedHere(viewerDeco);
  }, [viewerDeco, pickedPart?.n]);
  const focus = (part: string) => (pickedPart && (pickedPart.part === part || (part === 'deco' && viewerDeco >= 0)) ? pickedPart.n : 0);
  const svgPicker = useRef<HTMLInputElement>(null);
  const at = Math.min(picked, decos.length - 1);
  const d = decos[at];
  const setDeco = (patch: Partial<ShadeDeco>) => put({ deco: decos.map((x, i) => (i === at ? { ...x, ...patch } : x)) });
  const add = (kind: DecoKind) => {
    // One letterbox and one sweep is enough: picking it again picks the one there.
    const there = (kind === 'letterbox' || kind === 'sweep') && decos.findIndex((x) => x.kind === kind);
    if (typeof there === 'number' && there >= 0) return setPicked(there);
    const next = [...decos, newDeco(kind, color === '#ffffff' ? '#818cf8' : color)].slice(0, 8);
    put({ deco: next });
    setPicked(next.length - 1);
  };
  const remove = (i: number) => {
    const next = decos.filter((_, n) => n !== i);
    put({ deco: next.length ? next : undefined });
    setPicked(Math.max(0, i - 1));
  };
  const back: ShadeBackdrop = shade.backdrop ?? { ...DEFAULT_BACKDROP, on: false };
  const setBack = (patch: Partial<ShadeBackdrop>) => put({ backdrop: { ...back, ...patch } });
  const pic: ShadePicture = shade.picture ?? { ...DEFAULT_PICTURE, on: false };
  const setPic = (patch: Partial<ShadePicture>) => put({ picture: { ...pic, ...patch } });
  const name = (x: Pick<ShadeDeco, 'kind' | 'shape'>) => decoIconName(x) ?? DECO_KINDS.find((k) => k.id === x.kind)?.label ?? x.kind;
  /** The icon window: a new icon beside the text, or another in place of the one picked. */
  const [picking, setPicking] = useState<'new' | 'change' | null>(null);
  const isIcon = Boolean(d && decoIconName(d));
  const takeIcon = (icon: TextIcon) => {
    const made = iconDeco(icon, color, d?.side === 'right' ? 'right' : 'left');
    if (picking === 'change' && d) {
      const size = d.size ?? made.size!;
      return setDeco({ shape: made.shape, path: made.path, vw: made.vw, vh: made.vh, fill: made.fill || undefined, line: made.fill ? 0 : (made.line! * size) / made.size! });
    }
    const next = [...decos, made].slice(0, 8);
    put({ deco: next });
    setPicked(next.length - 1);
  };
  return (
    <>
      <InspectorCard
        icon={Shapes}
        title="Decoration"
        focusKey={focus('deco')}
        value={decos.length ? decos.map(name).join(' · ') : 'none'}
        onReset={() => put({ deco: undefined })}
        resetDisabled={!decos.length}
        resetTip="No shapes"
      >
        <div className="grid grid-cols-4 gap-1" role="group" aria-label="Add a shape">
          {DECO_KINDS.map((k) => {
            const has = decos.some((x) => x.kind === k.id);
            return (
              <button
                key={k.id}
                type="button"
                onClick={() => add(k.id)}
                title={`${k.hint}: click to add`}
                className={`h-[44px] rounded-[3px] border flex flex-col items-center justify-center gap-1 text-[10px] cursor-default ${
                  has ? 'border-indigo-400/60 bg-indigo-500/10 text-indigo-100' : 'border-[#2a2c32] bg-[#0b0c0e] text-slate-400 hover:text-slate-200 hover:border-slate-500'
                }`}
              >
                <span className="h-4 flex items-center text-indigo-200">
                  <KindIcon kind={k.id} />
                </span>
                {k.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setPicking('new')}
            title="An icon beside the text (a phone, a pin, a heart…): it comes in with the text"
            className={`h-[44px] rounded-[3px] border flex flex-col items-center justify-center gap-1 text-[10px] cursor-default ${
              decos.some((x) => decoIconName(x)) ? 'border-indigo-400/60 bg-indigo-500/10 text-indigo-100' : 'border-[#2a2c32] bg-[#0b0c0e] text-slate-400 hover:text-slate-200 hover:border-slate-500'
            }`}
          >
            <span className="h-4 flex items-center text-indigo-200">
              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            Icon
          </button>
        </div>
        {picking && <IconPicker title={picking === 'change' ? 'Another icon' : 'An icon beside the text'} current={picking === 'change' && d?.shape ? d.shape.slice(5) : undefined} look={picking === 'change' && d ? (d.fill ? 'filled' : 'line') : undefined} onPick={takeIcon} onClose={() => setPicking(null)} />}
        {decos.length > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Shapes on this text">
            {decos.map((x, i) => (
              <span
                key={i}
                className={`h-[22px] pl-2 pr-0.5 rounded-[3px] border text-[11px] flex items-center gap-1 ${i === at ? 'border-slate-400 bg-slate-700 text-white' : 'border-[#2a2c32] text-slate-300'}`}
              >
                <button type="button" onClick={() => setPicked(i)} className={`cursor-default ${x.hidden ? 'line-through text-slate-500' : ''}`}>
                  {name(x)}
                </button>
                <button
                  type="button"
                  onClick={() => put({ deco: decos.map((y, n) => (n === i ? { ...y, hidden: y.hidden ? undefined : true } : y)) })}
                  title={x.hidden ? 'Show it again' : 'Hide it (kept, not drawn)'}
                  aria-label={x.hidden ? `Show the ${name(x)}` : `Hide the ${name(x)}`}
                  aria-pressed={Boolean(x.hidden)}
                  className="w-4 h-4 grid place-items-center text-slate-400 hover:text-white cursor-default"
                >
                  {x.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
                <button type="button" onClick={() => remove(i)} title="Take it away" aria-label={`Take the ${name(x)} away`} className="w-4 h-4 grid place-items-center text-slate-400 hover:text-white cursor-default">
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        {d && (
          <>
            {(d.kind === 'bar' || d.kind === 'dot') && (
              <LookChoice label="Side" value={d.side === 'right' ? 'right' : 'left'} options={[['left', 'Left'], ['right', 'Right']]} onChange={(side) => setDeco({ side })} />
            )}
            {d.kind === 'line' && <LookChoice label="Side" value={d.side === 'above' ? 'above' : 'below'} options={[['below', 'Below'], ['above', 'Above']]} onChange={(side) => setDeco({ side })} />}
            {d.kind === 'panel' && (
              <LookChoice label="Wipes from" value={d.side === 'right' ? 'right' : 'left'} options={[['left', 'Left'], ['right', 'Right']]} onChange={(side) => setDeco({ side })} />
            )}
            {d.kind === 'particles' && (
              <>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-[78px] shrink-0 text-[12px] text-slate-400 truncate">Particles</span>
                  <span className="flex-1 min-w-0">
                    <Select value={d.fx ?? 'sparkle'} onChange={(fx) => setDeco({ fx: fx as ParticleFx })} options={PARTICLE_FX.map((f) => ({ value: f.id, label: f.label }))} ariaLabel="What the particles are" size="sm" className="w-full" />
                  </span>
                  <span className="w-4 shrink-0" />
                </div>
                <LookSlider label="How many" value={d.amount ?? 1} min={20} max={500} step={5} scale={100} unit=" %" onChange={(amount) => setDeco({ amount })} />
                <LookSlider label="Size" value={d.size ?? 1} min={20} max={500} step={5} scale={100} unit=" %" onChange={(size) => setDeco({ size })} />
              </>
            )}
            {d.kind === 'path' && (
              <>
                {isIcon ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-[78px] shrink-0 text-[12px] text-slate-400 truncate">Icon</span>
                    <button type="button" onClick={() => setPicking('change')} title="Pick another icon" className="flex-1 min-w-0 h-[26px] rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e] px-2 text-[11px] text-slate-200 hover:border-slate-500 flex items-center gap-2 cursor-default">
                      <IconMark icon={{ line: d.fill ? undefined : d.path, solid: d.fill ? d.path : undefined, vw: d.vw ?? 24, vh: d.vh ?? 24, stroke: 2 }} className="w-4 h-4 shrink-0" />
                      <span className="flex-1 min-w-0 truncate text-left">{decoIconName(d)}</span>
                      <span className="text-slate-500">Change…</span>
                    </button>
                    <span className="w-4 shrink-0" />
                  </div>
                ) : (
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-[78px] shrink-0 text-[12px] text-slate-400 truncate">Shape</span>
                  <span className="flex-1 min-w-0">
                    <Select
                      value={d.shape && SHAPES.some((x) => x.id === d.shape) ? d.shape : 'own'}
                      onChange={(id) => {
                        const sh = SHAPES.find((x) => x.id === id);
                        if (sh) setDeco({ shape: sh.id, path: sh.d, vw: sh.vw, vh: sh.vh, fill: Boolean(sh.fill), line: sh.fill ? 0 : d.line ?? 0.08 });
                      }}
                      options={[...SHAPES.map((x) => ({ value: x.id, label: x.label })), ...(d.shape && SHAPES.some((x) => x.id === d.shape) ? [] : [{ value: 'own', label: 'Your own (SVG)' }])]}
                      ariaLabel="Which shape"
                      size="sm"
                      className="w-full"
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => svgPicker.current?.click()}
                    title="A shape of your own: an .svg file (its paths are drawn)"
                    className="h-6 px-2 shrink-0 rounded-[3px] border border-[#2a2c32] text-[11px] text-slate-300 hover:text-white hover:border-slate-500 cursor-default"
                  >
                    SVG…
                  </button>
                  <input
                    ref={svgPicker}
                    type="file"
                    accept=".svg,image/svg+xml"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const read = shapeFromSvg(await file.text());
                      if (read) setDeco({ ...read, shape: undefined });
                      else window.alert('That SVG has no path to draw. Turn its shapes into paths (Object to Path) and try again.');
                    }}
                  />
                </div>
                )}
                <LookChoice
                  label="Place"
                  value={d.side ?? 'right'}
                  options={[['left', 'Left'], ['right', 'Right'], ['above', 'Above'], ['below', 'Below'], ['over', 'Over']]}
                  onChange={(side) => setDeco({ side })}
                />
                <LookSlider label="Size" value={d.size ?? 0.8} min={10} max={2000} step={5} scale={100} onChange={(size) => setDeco({ size, ...(isIcon && d.line && d.size ? { line: (d.line * size) / d.size } : {}) })} />
                <LookSlider label="Line" value={d.line ?? 0.08} min={0} max={60} step={1} scale={100} onChange={(line) => setDeco({ line })} />
                {!isIcon && <LookChoice label="Fill" value={d.fill ? 'on' : 'off'} options={[['off', 'Line only'], ['on', 'Filled']]} onChange={(v) => setDeco({ fill: v === 'on' })} />}
                <LookSlider label="Move across" value={d.dx ?? 0} min={-1000} max={1000} step={5} scale={100} onChange={(dx) => setDeco({ dx: dx || undefined })} />
                <LookSlider label="Move down" value={d.dy ?? 0} min={-1000} max={1000} step={5} scale={100} onChange={(dy) => setDeco({ dy: dy || undefined })} />
              </>
            )}
            <LookColor label="Colour" value={d.color} colors={SWATCH} onChange={(c) => setDeco({ color: c })} />
            <LookSlider label="Opacity" value={d.opacity ?? 1} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity) => setDeco({ opacity })} />
            {(d.kind === 'bar' || d.kind === 'line' || d.kind === 'frame' || d.kind === 'meter') && (
              <LookSlider label="Thickness" value={d.size ?? 0.12} min={1} max={80} step={1} scale={100} onChange={(size) => setDeco({ size })} />
            )}
            {d.kind === 'dot' && <LookSlider label="Size" value={d.size ?? 0.5} min={10} max={300} step={1} scale={100} onChange={(size) => setDeco({ size })} />}
            {d.kind !== 'sweep' && d.kind !== 'letterbox' && d.kind !== 'particles' && (
              <LookSlider label="Gap" value={d.gap ?? 0.35} min={-100} max={300} step={1} scale={100} onChange={(gap) => setDeco({ gap })} />
            )}
            {d.kind === 'line' && <LookSlider label="Length" value={d.amount ?? 1} min={5} max={150} step={1} scale={100} unit=" %" onChange={(amount) => setDeco({ amount })} />}
            {d.kind === 'frame' && <LookSlider label="Corner" value={d.amount ?? 0.6} min={10} max={300} step={1} scale={100} onChange={(amount) => setDeco({ amount })} />}
            {d.kind === 'meter' && <LookSlider label="Fills to" value={d.amount ?? 0.7} min={0} max={100} step={1} scale={100} unit=" %" onChange={(amount) => setDeco({ amount })} />}
            {d.kind === 'letterbox' && <LookSlider label="Height" value={d.amount ?? 0.11} min={2} max={30} step={0.5} scale={100} digits={1} unit=" %" onChange={(amount) => setDeco({ amount })} />}
            {d.kind === 'panel' && (
              <>
                <LookSlider label="Corners" value={d.round ?? 0} min={0} max={150} step={1} scale={100} onChange={(round) => setDeco({ round })} />
                <LookSlider label="Lean" value={d.skew ?? 0} min={-30} max={30} step={1} unit="°" onChange={(skew) => setDeco({ skew: skew || undefined })} />
              </>
            )}
            {d.kind !== 'sweep' && (
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-[78px] shrink-0 text-[12px] text-slate-400 truncate">Comes in</span>
                <span className="flex-1 min-w-0">
                  <Select value={d.in ?? 'fade'} onChange={(v) => setDeco({ in: v as DecoIn })} options={INS.map(([value, label, description]) => ({ value, label, description }))} ariaLabel="How it comes in" size="sm" className="w-full" />
                </span>
                <span className="w-4 shrink-0" />
              </div>
            )}
            <LookSlider label={d.kind === 'sweep' ? 'Runs at' : 'Starts at'} value={d.delay ?? 0} min={0} max={5000} step={10} unit=" ms" onChange={(delay) => setDeco({ delay })} />
            <LookSlider label="Takes" value={d.ms ?? 450} min={0} max={4000} step={10} unit=" ms" onChange={(ms) => setDeco({ ms })} />
          </>
        )}
        {!decos.length && <p className="ve-small text-[11px] text-slate-500 leading-snug">Click a shape to add it. A text can have several; each comes in on its own and they leave in turn as it ends.</p>}
      </InspectorCard>

      <InspectorCard
        icon={Frame}
        title="Backdrop"
        focusKey={focus('backdrop')}
        value={back.on ? { solid: 'colour', gradient: 'gradient', image: 'picture' }[back.mode] : 'off'}
        on={back.on}
        onToggle={(on) => setBack({ on })}
        onReset={() => put({ backdrop: undefined })}
        resetDisabled={!shade.backdrop}
        resetTip="No backdrop"
      >
        <LookChoice
          label="Type"
          value={back.mode}
          options={[
            ['solid', 'Solid'],
            ['gradient', 'Gradient'],
            ['image', 'Picture'],
          ]}
          onChange={(mode) => setBack({ mode })}
        />
        {back.mode !== 'image' && <LookColor label="Colour" value={back.color} colors={['#141628', '#000000', '#ffffff', '#b91c1c', '#1d4ed8', '#fde047']} onChange={(c) => setBack({ color: c })} />}
        {back.mode === 'gradient' && (
          <>
            <LookColor label="To colour" value={back.color2} colors={['#3a1f17', '#000000', '#ffffff', '#7c3aed', '#0ea5e9', '#f97316']} onChange={(c) => setBack({ color2: c })} />
            <LookSlider label="From shows" value={back.opacity1 ?? 1} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity1) => setBack({ opacity1 })} />
            <LookSlider label="To shows" value={back.opacity2 ?? 1} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity2) => setBack({ opacity2 })} />
            <LookSlider label="Angle" value={back.angle} min={0} max={360} step={5} unit="°" onChange={(angle) => setBack({ angle })} />
          </>
        )}
        {back.mode === 'image' && (
          <>
            <PictureButton label="Picture" src={back.src} onPick={(src) => setBack({ src })} />
            <LookChoice
              label="Fit"
              value={back.fit}
              options={[
                ['cover', 'Fill', 'Fills the plate; the edges may be cut'],
                ['contain', 'Whole', 'The whole picture inside the plate'],
              ]}
              onChange={(fit) => setBack({ fit })}
            />
          </>
        )}
        <LookSlider label="Opacity" value={back.opacity} min={0} max={100} step={1} scale={100} unit=" %" onChange={(opacity) => setBack({ opacity })} />
        <LookSlider label="Side room" value={back.padX} min={-50} max={300} step={1} scale={100} onChange={(padX) => setBack({ padX })} />
        <LookSlider label="Height" value={back.padY} min={-50} max={300} step={1} scale={100} onChange={(padY) => setBack({ padY })} />
        <LookSlider label="Corners" value={back.round} min={0} max={150} step={1} scale={100} onChange={(round) => setBack({ round })} />
      </InspectorCard>

      <InspectorCard
        icon={UserSquare}
        title="Picture beside text"
        focusKey={focus('picture')}
        value={pic.on ? (pic.src ? { left: 'left', right: 'right', above: 'above' }[pic.place] : 'pick a picture') : 'off'}
        on={pic.on}
        onToggle={(on) => setPic({ on })}
        onReset={() => put({ picture: undefined })}
        resetDisabled={!shade.picture}
        resetTip="No picture"
      >
        <PictureButton label="Picture" src={pic.src} onPick={(src) => setPic({ src })} />
        <LookChoice
          label="Place"
          value={pic.place}
          options={[
            ['left', 'Left'],
            ['right', 'Right'],
            ['above', 'Above'],
          ]}
          onChange={(place) => setPic({ place })}
        />
        <LookSlider label="Size" value={pic.size} min={30} max={600} step={5} scale={100} onChange={(size) => setPic({ size })} />
        <LookChoice
          label="Shape"
          value={pic.round ? 'round' : 'as'}
          options={[
            ['as', 'As it is'],
            ['round', 'Round', 'In a circle, like a face'],
          ]}
          onChange={(v) => setPic({ round: v === 'round' })}
        />
        <p className="ve-small text-[11px] text-slate-500 leading-snug">A logo or a face beside the text; it moves with the text.</p>
      </InspectorCard>
    </>
  );
};
