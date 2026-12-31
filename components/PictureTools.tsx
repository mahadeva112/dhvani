import React, { useEffect, useMemo, useRef } from 'react';
import { Contrast, Film, Pipette, Layers2, PersonStanding } from 'lucide-react';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { LOOK_VERSIONS, showVersion, type KeyMath, type LookKey, type PictureFx, type VideoLook } from '../services/videoLooks';
import { BLOOM_SPREAD, cleanPictureFx, glowsOf, grainScale, grainSpan, HALATION_SPREAD, sharpenKernel, vignetteLight } from '../server/lib/pictureTools.js';

/*
 * Picture tools of a look (Mock A, 2026-12-24): one colour changed, sharpen,
 * vignette and film grain, and versions of the whole look. The preview draws
 * them inside the look's SVG filter; the MP4 by the same sums
 * (server/lib/pictureTools.js).
 */

/** One colour picked and changed: three sums multiplied into a mask, over the picture as it was. */
export const KeyFilter: React.FC<{ math: KeyMath }> = ({ math }) => {
  const m = math.matrix;
  const rows = [0, 1, 2].map((r) => `${m[r * 3]} ${m[r * 3 + 1]} ${m[r * 3 + 2]} 0 0`);
  const alpha = (mask: number[]) => `${mask[0]} ${mask[1]} ${mask[2]} 0 ${mask[3]}`;
  const blank = '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0';
  return (
    <>
      <feOffset dx="0" dy="0" result="kc" />
      <feColorMatrix in="kc" type="matrix" values={`${rows.join('  ')}  ${alpha(math.masks[0])}`} result="k1" />
      <feColorMatrix in="kc" type="matrix" values={`${blank}  ${alpha(math.masks[1])}`} result="k2" />
      <feColorMatrix in="kc" type="matrix" values={`${blank}  ${alpha(math.masks[2])}`} result="k3" />
      <feComposite in="k1" in2="k2" operator="in" result="k12" />
      <feComposite in="k12" in2="k3" operator="in" result="kin" />
      {/* What is picked shown: the rest of the picture dark and grey under it. */}
      {math.show && <feColorMatrix in="kc" type="matrix" values="0.1 0.18 0.04 0 0  0.1 0.18 0.04 0 0  0.1 0.18 0.04 0 0  0 0 0 1 0" result="kgrey" />}
      <feMerge>
        <feMergeNode in={math.show ? 'kgrey' : 'kc'} />
        <feMergeNode in="kin" />
      </feMerge>
    </>
  );
};

const vignettes = new Map<string, string>();
/** The vignette as a picture: black, as see-through as the light it leaves. */
const vignetteUrl = (amount: number, aspect: number) => {
  const key = `${amount.toFixed(2)}:${aspect.toFixed(2)}`;
  let url = vignettes.get(key);
  if (!url) {
    const w = 240;
    const h = Math.max(24, Math.round(w / aspect));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    const far = Math.hypot(w / 2, h / 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data[(y * w + x) * 4 + 3] = Math.round(255 * (1 - vignetteLight(amount, Math.min(1, Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) / far))));
    ctx.putImageData(img, 0, 0);
    url = canvas.toDataURL();
    if (vignettes.size > 60) vignettes.clear();
    vignettes.set(key, url);
  }
  return url;
};
let speckle = '';
/** A tile of grey specks round the middle, as ffmpeg's noise throws them. */
const speckleUrl = () => {
  if (!speckle) {
    const n = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      const v = Math.floor(Math.random() * 256);
      img.data.set([v, v, v, 255], i * 4);
    }
    ctx.putImageData(img, 0, 0);
    speckle = canvas.toDataURL();
  }
  return speckle;
};

/** One glow of a film: the bright part blurred, laid on as light is. Off the picture's edge it is what is at the edge, not black. */
const GlowFilter: React.FC<{ glow: ReturnType<typeof glowsOf>[number]; aspect: number }> = ({ glow: { name, sigma, rows }, aspect }) => (
  <>
    <feOffset dx="0" dy="0" result={`${name}0`} />
    <feColorMatrix type="matrix" values={`${rows.map((r) => `${r.mix.join(' ')} 0 ${-r.less}`).join('  ')}  0 0 0 0 1`} />
    <feGaussianBlur stdDeviation={`${(sigma / aspect).toFixed(5)} ${sigma.toFixed(5)}`} />
    <feComponentTransfer result={`${name}1`}>
      <feFuncA type="linear" slope="0" intercept="1" />
    </feComponentTransfer>
    <feBlend in={`${name}1`} in2={`${name}0`} mode="screen" result={`${name}2`} />
    <feComposite in={`${name}2`} in2={`${name}0`} operator="in" />
  </>
);

/** Sharpen, a film's glow, grain and vignette, in the MP4's order. */
export const PictureFxFilter: React.FC<{ fx: PictureFx; aspect?: number }> = ({ fx, aspect = 16 / 9 }) => {
  const vignette = useMemo(() => (fx.vignette ? vignetteUrl(fx.vignette, aspect) : null), [fx.vignette, aspect]);
  const grain = fx.grain ? grainSpan(fx.grain) : 0;
  // The specks' tile, as shares of the picture: about a pixel a speck in a 1280-wide one.
  const wide = 0.2 * grainScale(fx.grainSize);
  const tile = { w: wide, h: wide * aspect };
  return (
    <>
      {fx.sharpen && <feConvolveMatrix order="3" kernelMatrix={sharpenKernel(fx.sharpen).join(' ')} edgeMode="duplicate" preserveAlpha="true" />}
      {glowsOf(fx).map((g) => <GlowFilter key={g.name} glow={g} aspect={aspect} />)}
      {grain > 0 && (
        <>
          <feOffset dx="0" dy="0" result="pg" />
          <feImage href={speckleUrl()} x="0" y="0" width={tile.w} height={tile.h} preserveAspectRatio="none" result="ptile" />
          <feTile in="ptile" x="-0.2" y="-0.4" width="1.4" height="1.8" result="ptiles" />
          <feOffset data-grain="" in="ptiles" dx="0" dy="0" x="0" y="0" width="1" height="1" result="pspecks" />
          <feComposite in="pg" in2="pspecks" operator="arithmetic" k1="0" k2="1" k3={grain} k4={-grain / 2} result="pgrain" />
          <feComposite in="pgrain" in2="pg" operator="in" />
        </>
      )}
      {vignette && (
        <>
          <feOffset dx="0" dy="0" result="pv" />
          <feImage href={vignette} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="pdark" />
          <feComposite in="pdark" in2="pv" operator="atop" />
        </>
      )}
    </>
  );
};

/** The grain moves while the video plays, a new place for its specks about twelve times a second. */
export const useMovingGrain = (svg: React.RefObject<SVGSVGElement | null>, on: boolean) => {
  useEffect(() => {
    if (!on) return;
    const timer = window.setInterval(() => {
      if (![...document.querySelectorAll('video')].some((v) => !v.paused)) return;
      svg.current?.querySelectorAll('[data-grain]').forEach((el) => {
        el.setAttribute('dx', (Math.random() * 0.2 - 0.1).toFixed(4));
        el.setAttribute('dy', (Math.random() * 0.3 - 0.15).toFixed(4));
      });
    }, 83);
    return () => window.clearInterval(timer);
  }, [on]);
};

/** Waiting for a click on the picture, for the colour under it. */
export type PickColour = ((then: (rgb: [number, number, number]) => void) => void) | undefined;

const hueOf = ([r, g, b]: [number, number, number]) => {
  // Round the wheel as the mask measures it (keyMath), not as HSL does.
  const a = (Math.atan2((Math.sqrt(3) / 2) * (g - b), r - (g + b) / 2) * 180) / Math.PI;
  return Math.round((a + 360) % 360);
};
const FIRST_KEY: LookKey = { hue: 120, range: 25, shift: 0, sat: 0, light: 0 };

type Look = Pick<VideoLook, 'look' | 'strength' | 'grade' | 'key' | 'fx' | 'versions' | 'version' | 'only' | 'showOnly' | 'window' | 'graph'>;

const SIDES = [[undefined, 'All'], ['person', 'Person'], ['background', 'Background']] as const;

/** Which side of the person the look colours, and what is behind them blurred. */
export function PersonCard<T extends Look>({ look, onChange }: { look: T; onChange: (look: T) => void }) {
  const blur = look.fx?.blur ?? 0;
  // A window of the look's own, or of one of its nodes.
  const windowed = Boolean(look.window || look.graph?.nodes.some((n) => n.kind === 'node' && n.window));
  return (
    <InspectorCard
      icon={PersonStanding}
      title="Person"
      value={look.only === 'person' ? 'the person only' : look.only ? 'behind them only' : blur ? 'background blurred' : undefined}
      foldable={false}
      onReset={() => onChange({ ...look, only: undefined, showOnly: undefined, fx: cleanPictureFx({ ...look.fx, blur: 0 }) as PictureFx | undefined })}
      resetDisabled={!look.only && !blur}
      resetTip="The whole picture, nothing blurred"
    >
      <div className="flex items-center gap-2 text-[12px]">
        <span className="w-[76px] shrink-0 text-slate-400">Applies to</span>
        <div role="group" aria-label="Applies to" className="flex-1 flex rounded bg-[#0c0d0f] p-0.5">
          {SIDES.map(([side, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={look.only === side}
              disabled={Boolean(side && windowed)}
              title={side && windowed ? 'Take the Window off first: a look has one or the other' : side ? `The look's colours on ${side === 'person' ? 'the person' : 'what is behind the person'} only` : 'The whole picture'}
              onClick={() => onChange({ ...look, only: side, ...(!side && { showOnly: undefined }) })}
              className={`flex-1 h-6 rounded text-[11px] cursor-default disabled:opacity-40 ${look.only === side ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <InspectorRange label="Blur behind" value={blur} min={0} max={1} step={0.01} shown={`${Math.round(blur * 100)} %`} onChange={(v) => onChange({ ...look, fx: cleanPictureFx({ ...look.fx, blur: v }) as PictureFx | undefined })} def={0} />
      {look.only && (
        <button type="button" aria-pressed={Boolean(look.showOnly)} onClick={() => onChange({ ...look, showOnly: look.showOnly ? undefined : true })} title="Only in the preview: the MP4 always has the whole picture" className={`self-start h-7 px-2.5 rounded-md text-[12px] cursor-default ${look.showOnly ? 'bg-amber-400 text-slate-950' : 'border border-edge text-slate-200 hover:bg-white/5'}`}>
          {look.showOnly ? 'Showing where' : 'Show where'}
        </button>
      )}
      {(look.only || blur > 0) && <p className="text-[11px] leading-snug text-slate-500">The person is cut out on this computer. It goes on the video this look lies on, under any clips over it.</p>}
    </InspectorCard>
  );
}

const FILM = ['halation', 'bloom', 'grain', 'vignette'] as const;
/** Places to start from; every slider can be moved after. */
const FILMS: { label: string; hint: string; fx: PictureFx }[] = [
  { label: '35 mm', hint: 'Fine grain, a little halation and bloom', fx: { halation: 0.3, bloom: 0.12, grain: 0.14, vignette: 0.2 } },
  { label: '16 mm', hint: 'Coarser grain, more halation, darker corners', fx: { halation: 0.45, halationSpread: 0.5, bloom: 0.15, grain: 0.26, grainSize: 0.35, vignette: 0.35 } },
  { label: 'Dreamy', hint: 'A wide soft glow and hardly any grain', fx: { halation: 0.15, bloom: 0.55, bloomSpread: 0.6, grain: 0.06 } },
];

/** One colour, a film look and Sharpen, for a look on the lane or on a clip. */
export function PictureToolCards<T extends Look>({ look, onChange, pickColour, picking = false }: { look: T; onChange: (look: T) => void; pickColour?: PickColour; picking?: boolean }) {
  const key = look.key;
  const latest = useRef({ look, onChange });
  latest.current = { look, onChange };
  const setKey = (patch: Partial<LookKey>) => onChange({ ...look, key: { ...(key ?? FIRST_KEY), ...patch } });
  const fx = look.fx ?? {};
  const setFx = (patch: PictureFx) => onChange({ ...look, fx: cleanPictureFx({ ...fx, ...patch }) as PictureFx | undefined });
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  const signed = (v: number, unit: string) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${v}${unit}`);
  return (
    <>
      <InspectorCard icon={Film} title="Film look" foldable={false} onReset={() => onChange({ ...look, fx: cleanPictureFx({ sharpen: fx.sharpen, blur: fx.blur }) as PictureFx | undefined })} resetDisabled={!FILM.some((k) => fx[k])} resetTip="None of them">
        <div role="group" aria-label="Start from" className="flex gap-1.5 pb-1">
          {FILMS.map((f) => (
            <button key={f.label} type="button" title={f.hint} onClick={() => onChange({ ...look, fx: cleanPictureFx({ sharpen: fx.sharpen, blur: fx.blur, ...f.fx }) as PictureFx | undefined })} className="flex-1 h-7 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-100 whitespace-nowrap cursor-default">
              {f.label}
            </button>
          ))}
        </div>
        <InspectorRange label="Halation" title="Halation: a red glow round lamps, windows and bright edges, as light leaves in film" value={fx.halation ?? 0} min={0} max={1} step={0.01} shown={pct(fx.halation ?? 0)} onChange={(halation) => setFx({ halation })} def={0} />
        {fx.halation && <InspectorRange label="Its spread" title="How far the red glow goes" value={fx.halationSpread ?? HALATION_SPREAD} min={0} max={1} step={0.01} shown={pct(fx.halationSpread ?? HALATION_SPREAD)} onChange={(halationSpread) => setFx({ halationSpread })} def={HALATION_SPREAD} />}
        <InspectorRange label="Bloom" title="Bloom: bright parts glow softly in their own colour" value={fx.bloom ?? 0} min={0} max={1} step={0.01} shown={pct(fx.bloom ?? 0)} onChange={(bloom) => setFx({ bloom })} def={0} />
        {fx.bloom && <InspectorRange label="Its spread" title="How far the soft glow goes" value={fx.bloomSpread ?? BLOOM_SPREAD} min={0} max={1} step={0.01} shown={pct(fx.bloomSpread ?? BLOOM_SPREAD)} onChange={(bloomSpread) => setFx({ bloomSpread })} def={BLOOM_SPREAD} />}
        <InspectorRange label="Film grain" value={fx.grain ?? 0} min={0} max={1} step={0.01} shown={pct(fx.grain ?? 0)} onChange={(grain) => setFx({ grain })} def={0} />
        {fx.grain && <InspectorRange label="Grain size" value={fx.grainSize ?? 0} min={0} max={1} step={0.01} shown={`${grainScale(fx.grainSize).toFixed(1)} px`} onChange={(grainSize) => setFx({ grainSize })} def={0} />}
        <InspectorRange label="Vignette" value={fx.vignette ?? 0} min={0} max={1} step={0.01} shown={pct(fx.vignette ?? 0)} onChange={(vignette) => setFx({ vignette })} def={0} />
      </InspectorCard>
      <InspectorCard icon={Contrast} title="Sharpen" foldable={false} onReset={() => setFx({ sharpen: 0 })} resetDisabled={!fx.sharpen} resetTip="Not sharpened">
        <InspectorRange label="Sharpen" value={fx.sharpen ?? 0} min={0} max={1} step={0.01} shown={pct(fx.sharpen ?? 0)} onChange={(sharpen) => setFx({ sharpen })} def={0} />
      </InspectorCard>
      <InspectorCard icon={Pipette} title="One colour" value={key ? undefined : 'off'} on={Boolean(key)} onToggle={(on) => onChange({ ...look, key: on ? FIRST_KEY : undefined })} foldable={false}>
        <div className="flex items-center gap-1.5">
          {key && <span aria-hidden="true" className="w-7 h-7 shrink-0 rounded-md border border-black" style={{ background: `hsl(${key.hue} 75% 50%)` }} />}
          <button
            type="button"
            disabled={!pickColour}
            aria-pressed={picking}
            onClick={() => pickColour?.((rgb) => latest.current.onChange({ ...latest.current.look, key: { ...(latest.current.look.key ?? FIRST_KEY), hue: hueOf(rgb) } }))}
            title="Click it, then the colour on the picture"
            className={`flex-1 h-7 rounded-md text-[12px] cursor-default ${picking ? 'bg-indigo-500 text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-100 disabled:opacity-40'}`}
          >
            {picking ? 'Click the colour on the picture' : 'Pick it from the picture'}
          </button>
        </div>
        {key && (
          <>
            <InspectorRange label="Colour" value={key.hue} min={0} max={359} step={1} shown={`${key.hue}°`} onChange={(hue) => setKey({ hue })} />
            <InspectorRange label="How wide" value={key.range} min={5} max={90} step={1} shown={`± ${key.range}°`} onChange={(range) => setKey({ range })} def={25} />
            <InspectorRange label="Hue" value={key.shift} min={-180} max={180} step={1} shown={signed(key.shift, '°')} onChange={(shift) => setKey({ shift })} def={0} />
            <InspectorRange label="Saturation" value={key.sat} min={-1} max={1} step={0.01} shown={signed(Math.round(key.sat * 100), ' %')} onChange={(sat) => setKey({ sat })} def={0} />
            <InspectorRange label="Light" value={key.light} min={-1} max={1} step={0.01} shown={signed(Math.round(key.light * 100), ' %')} onChange={(light) => setKey({ light })} def={0} />
            <button type="button" aria-pressed={Boolean(key.show)} onClick={() => setKey({ show: key.show ? undefined : true })} title="Only in the preview: the MP4 always has the whole picture" className={`self-start h-7 px-2.5 rounded-md text-[12px] cursor-default ${key.show ? 'bg-amber-400 text-slate-950' : 'border border-edge text-slate-200 hover:bg-white/5'}`}>
              {key.show ? 'Showing what is picked' : 'Show what is picked'}
            </button>
            <p className="text-[11px] leading-snug text-slate-500">Skin and lips are red and orange too: narrow How wide, or keep the look inside a Window, to leave a face alone.</p>
          </>
        )}
      </InspectorCard>
    </>
  );
}

/** Up to three versions of a look to go between, the rest kept as they were. */
export function VersionsRow<T extends Look>({ look, onChange }: { look: T; onChange: (look: T) => void }) {
  const now = look.version ?? 0;
  return (
    <div role="group" aria-label="Versions" className="flex items-center gap-1.5 text-[12px] text-slate-400">
      <Layers2 className="w-3.5 h-3.5" aria-hidden="true" />
      <span className="flex-1">Version</span>
      {Array.from({ length: LOOK_VERSIONS }, (_, n) => {
        const made = n === now || Boolean(look.versions?.[n]);
        return (
          <button
            key={n}
            type="button"
            aria-pressed={n === now}
            title={n === now ? `Version ${n + 1}, shown and in the MP4` : made ? `Version ${n + 1}: show this one` : `Version ${n + 1}: a copy of this one to change`}
            onClick={() => onChange(showVersion(look, n))}
            className={`w-7 h-7 rounded-md tabular-nums cursor-default ${n === now ? 'bg-indigo-500 text-white' : made ? 'bg-slate-800 text-slate-100 hover:bg-slate-700' : 'border border-dashed border-slate-700 text-slate-500 hover:text-slate-200'}`}
          >
            {n + 1}
          </button>
        );
      })}
    </div>
  );
}
