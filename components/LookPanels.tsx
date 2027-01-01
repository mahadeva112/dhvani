import type { ClipLook } from '../services/videoEdit';
import React, { useRef, useState } from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Camera, Contrast, Minimize2, Pipette, RotateCcw, Scan, Trash2, Workflow } from 'lucide-react';
import { TRIM_END_CURSOR, TRIM_START_CURSOR } from './trimCursors';
import { FootNote } from './FootNote';
import type { LaneClock } from './SyncEditTimeline';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle, Segmented } from './InspectorCard';
import { modeChanged, resetMode, WheelModes, WHEEL_IDS, WheelsOf, type WarperNeeds, type WheelMode } from './GradeWheels';
import { CAMERAS } from '../services/gradeBake';
import { ANY_PICK, type ColourNode, type ColourPick } from '../services/colourGraph';
import { useKeptChoice } from './useKeptFlag';
import { Select } from './Select';
import { startCardDrag } from './LibraryMarks';
import { curveTables, lutApprox, unpackLut } from '../services/colourTools';
import { LOOKS, MIN_LOOK_SECONDS, NEUTRAL_GRADE, isMaskedWindow, type GradeWindow, type WindowShape, lookDef, lookMath, normalizeGrade, svgMatrixValues, type LookGrade, type LookId, type LookMath, type NoiseClean, type VideoLook } from '../services/videoLooks';
import { LookSlider } from './TextLookSections';
import { CurvesCard, LutCard } from './CurvesCard';
import { HueCurvesCard } from './HueCurvesCard';
import { KeyFilter, PictureFxFilter, PersonCard, PictureToolCards, VersionsRow, useMovingGrain, type PickColour } from './PictureTools';
import { hueMatrices } from '../services/hueCurves';
import { windowMask } from '../server/lib/clipFx.js';

/** Colour's Adjust: contrast, saturation, hue, temperature and tint. */
/** Match a shot: this frame's colours brought to another's, as curves and saturation. */
const MatchCard: React.FC<{ onMatch: (to: 'before' | 'playhead') => void; clip: boolean }> = ({ onMatch, clip }) => (
  <InspectorCard icon={Contrast} title="Match a shot" foldable={false}>
    <div className="flex gap-1.5">
      <button type="button" onClick={() => onMatch('before')} title={clip ? 'To the video under it, where the clip starts' : 'To the shot just before this look'} className="flex-1 h-7 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-default">
        {clip ? 'The video under it' : 'The shot before'}
      </button>
      <button type="button" onClick={() => onMatch('playhead')} title="To the video at the playhead: put it on the shot to match first" className="flex-1 h-7 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-default">
        The playhead's
      </button>
    </div>
  </InspectorCard>
);

const AdjustCard: React.FC<{ grade: LookGrade; onChange: (grade: LookGrade) => void; onBalance?: () => void }> = ({ grade, onChange, onBalance }) => {
  const changed = grade.contrast !== 1 || grade.saturation !== 1 || grade.hue !== 0 || grade.temperature !== 0 || grade.tint !== 0;
  return (
    <InspectorCard
      icon={Contrast}
      title="Adjust"
      foldable={false}
      onReset={() => onChange({ ...grade, contrast: 1, saturation: 1, hue: 0, temperature: 0, tint: 0 })}
      resetDisabled={!changed}
      resetTip="All back to none"
    >
      <LookSlider label="Contrast" value={grade.contrast} min={0} max={200} step={1} scale={100} unit="%" onChange={(contrast) => onChange({ ...grade, contrast })} dirty={grade.contrast !== 1} onReset={() => onChange({ ...grade, contrast: 1 })} />
      <LookSlider label="Saturation" value={grade.saturation} min={0} max={200} step={1} scale={100} unit="%" onChange={(saturation) => onChange({ ...grade, saturation })} dirty={grade.saturation !== 1} onReset={() => onChange({ ...grade, saturation: 1 })} />
      <LookSlider label="Hue" value={grade.hue} min={-180} max={180} step={1} unit="°" onChange={(hue) => onChange({ ...grade, hue })} dirty={grade.hue !== 0} onReset={() => onChange({ ...grade, hue: 0 })} />
      <LookSlider label="Temp" value={grade.temperature} min={-100} max={100} step={1} onChange={(temperature) => onChange({ ...grade, temperature })} dirty={grade.temperature !== 0} onReset={() => onChange({ ...grade, temperature: 0 })} />
      <LookSlider label="Tint" value={grade.tint} min={-100} max={100} step={1} onChange={(tint) => onChange({ ...grade, tint })} dirty={grade.tint !== 0} onReset={() => onChange({ ...grade, tint: 0 })} />
      {onBalance && (
        <button type="button" onClick={onBalance} title="Reads the picture here and sets Temp, Tint, Contrast and Offset so greys are grey. Change anything after." className="self-start mt-1 h-7 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 cursor-default">
          Auto balance
        </button>
      )}
    </InspectorCard>
  );
};

const WheelsReset: React.FC<{ mode: WheelMode; grade: LookGrade; onChange: (grade: LookGrade) => void }> = ({ mode, grade, onChange }) => (
  <button
    type="button"
    onClick={() => onChange(resetMode(grade, mode))}
    disabled={!modeChanged(grade, mode)}
    title="All of these back to none"
    aria-label="Reset the wheels"
    className="w-6 h-6 rounded grid place-items-center text-slate-400 hover:text-white disabled:opacity-30 cursor-default"
  >
    <RotateCcw className="w-3.5 h-3.5" />
  </button>
);

const NO_NOISE: NoiseClean = { time: 0, space: 0, colour: 0, frames: 9 };
/** The grain of poor light taken off V1's picture, before any colour (server/lib/noiseClean.js). */
const NoiseCard: React.FC<{ look: VideoLook; onChange: (look: VideoLook) => void; onMeasure?: () => void }> = ({ look, onChange, onMeasure }) => {
  const n = look.noise ?? NO_NOISE;
  const set = (patch: Partial<NoiseClean>) => {
    const next = { ...n, ...patch };
    onChange({ ...look, noise: next.time || next.space || next.colour ? next : undefined });
  };
  const pct = (v: number) => (v ? `${Math.round(v * 100)} %` : 'Off');
  return (
    <InspectorCard icon={Contrast} title="Noise" value={look.noise || look.denoise ? undefined : 'off'} open={Boolean(look.noise || look.denoise)} onReset={() => onChange({ ...look, noise: undefined, denoise: undefined })} resetDisabled={!look.noise && !look.denoise} resetTip="The picture as it was filmed">
      {onMeasure && (
        <button type="button" onClick={onMeasure} title="Reads this frame, and sets the sliders for as much noise as it has. Change any of them after." className="self-start h-7 px-2.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-100 whitespace-nowrap cursor-default">
          Set it from the picture
        </button>
      )}
      <InspectorRange label="Over time" title="Each pixel averaged with itself in the frames before and after, while nothing moves there. Best for a camera on a stand" value={n.time} min={0} max={1} step={0.01} shown={pct(n.time)} onChange={(time) => set({ time })} def={0} />
      {n.time > 0 && (
        <InspectorRow label="Frames">
          <Segmented<'5' | '9'> label="Frames" value={n.frames === 5 ? '5' : '9'} options={[['5', '5'], ['9', '9']]} onChange={(v) => set({ frames: v === '5' ? 5 : 9 })} />
        </InspectorRow>
      )}
      <InspectorRange label="In the picture" title="Each pixel averaged with those round it, but not over an edge. The MP4 takes longer to make" value={n.space} min={0} max={1} step={0.01} shown={pct(n.space)} onChange={(space) => set({ space })} def={0} />
      <InspectorRange label="Colour specks" title="The same for colour alone: red, green and blue specks in the dark" value={n.colour} min={0} max={1} step={0.01} shown={pct(n.colour)} onChange={(colour) => set({ colour })} def={0} />
      {look.denoise ? <InspectorRange label="Denoise before" title="The one slider an earlier Dhvani had. It works in the MP4 only; at 0 it is gone from here" value={look.denoise} min={0} max={10} step={1} shown={String(look.denoise)} onChange={(denoise) => onChange({ ...look, denoise: denoise || undefined })} def={0} /> : null}
      <p className="text-[11px] leading-snug text-slate-500">Off V1's own picture, before the colours. A|B shows it against the picture as filmed.</p>
    </InspectorCard>
  );
};

/** The camera's log made normal, before anything else. */
const CameraCard: React.FC<{ camera: string | undefined; onChange: (camera: string | undefined) => void }> = ({ camera, onChange }) => (
  <InspectorCard icon={Camera} title="Camera" value={camera ? CAMERAS.find((c) => c.id === camera)?.label : 'normal'} open={Boolean(camera)} onReset={() => onChange(undefined)} resetDisabled={!camera} resetTip="The picture as it comes">
    <Select
      size="sm"
      className="w-full"
      ariaLabel="Filmed in"
      value={camera ?? 'normal'}
      onChange={(v) => onChange(v === 'normal' ? undefined : v)}
      options={[{ value: 'normal', label: 'Normal colour' }, ...CAMERAS.map((c) => ({ value: c.id, label: c.label, hint: c.hint }))]}
    />
    <p className="text-[11px] text-slate-500">For video filmed in log, which looks grey and flat: made normal by the maker's own numbers, before the wheels.</p>
  </InspectorCard>
);

/** The colours a node works on. */
const PickCard: React.FC<{ pick: ColourPick | undefined; onChange: (pick: ColourPick | undefined) => void; pickColour?: PickColour; picking?: boolean }> = ({ pick, onChange, pickColour, picking }) => {
  const p = pick ?? ANY_PICK;
  const set = (patch: Partial<ColourPick>) => onChange({ ...p, ...patch });
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <InspectorCard icon={Pipette} title="Works on a colour" value={pick ? undefined : 'all colours'} on={Boolean(pick)} onToggle={(on) => onChange(on ? { ...ANY_PICK, hue: 20, range: 30 } : undefined)}>
      {pickColour && (
        <button
          type="button"
          aria-pressed={picking}
          onClick={() => pickColour(([r, g, b]) => {
            const hi = Math.max(r, g, b);
            const d = hi - Math.min(r, g, b);
            const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            // A grey has no hue: it is picked by how light it is.
            if (d < 0.05) return onChange({ ...ANY_PICK, light: [Math.max(0, light - 0.12), Math.min(1, light + 0.12)] });
            const hue = Math.round((360 + 60 * (hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d)) % 360);
            onChange({ ...p, hue, range: p.range === 180 ? 25 : p.range, light: [0, 1] });
          })}
          className={`self-start h-7 px-2.5 rounded-md text-[11px] flex items-center gap-1.5 cursor-default ${picking ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
        >
          <Pipette className="w-3.5 h-3.5" /> {picking ? 'Click it on the picture' : 'Pick it on the picture'}
        </button>
      )}
      <InspectorRange label="Hue" value={p.hue} min={0} max={360} step={1} shown={`${p.hue}°`} onChange={(hue) => set({ hue })} />
      <InspectorRange label="Width" value={p.range} min={2} max={180} step={1} shown={p.range >= 180 ? 'Any' : `${p.range}°`} onChange={(range) => set({ range })} def={30} />
      <InspectorRange label="Strong from" value={p.sat[0]} min={0} max={1} step={0.01} shown={pct(p.sat[0])} onChange={(v) => set({ sat: [v, Math.max(v, p.sat[1])] })} def={0} />
      <InspectorRange label="Dark from" value={p.light[0]} min={0} max={1} step={0.01} shown={pct(p.light[0])} onChange={(v) => set({ light: [v, Math.max(v, p.light[1])] })} def={0} />
      <InspectorRange label="Light to" value={p.light[1]} min={0} max={1} step={0.01} shown={pct(p.light[1])} onChange={(v) => set({ light: [Math.min(v, p.light[0]), v] })} def={1} />
      <InspectorRange label="Soft edge" value={p.soft} min={0} max={1} step={0.01} shown={pct(p.soft)} onChange={(soft) => set({ soft })} def={0.15} />
      <InspectorRow label="All but it">
        <InspectorToggle label="All but it" on={Boolean(p.invert)} onChange={(invert) => set({ invert: invert || undefined })} />
      </InspectorRow>
    </InspectorCard>
  );
};

/**
 * Wide Color (2026-12-22, docs/video-edit-final-2-mocks.html): the look's four
 * wheels, its curves and the scopes side by side under the picture. It opens
 * from the Color panel and closes again; the same settings as the Inspector's.
 */
export const ColourDeck: React.FC<{ look: VideoLook | null; onChange: (look: VideoLook) => void; onAddGrade: () => void; onClose: () => void; scopes: React.ReactNode; /** More room: the timeline is away. */ tall?: boolean; timeline: boolean; onTimeline: () => void } & WarperNeeds> = ({ look, onChange, onAddGrade, onClose, scopes, tall = false, timeline, onTimeline, ...needs }) => {
  const grade = look?.look === 'grade' ? normalizeGrade(look.grade) : null;
  const set = (next: LookGrade) => look && onChange({ ...look, grade: next });
  const [mode, setMode] = useKeptChoice<WheelMode>('dhvani.videoEdit.wheels', WHEEL_IDS);
  const head = 'h-7 shrink-0 flex items-center gap-1 text-[12px] font-semibold text-slate-100';
  return (
    <section aria-label="Color" className={`thin-sliders shrink-0 ${tall ? 'h-[clamp(212px,28vh,300px)]' : 'h-[236px] [@media(max-height:760px)]:h-[212px]'} flex border-t border-black bg-slate-900 overflow-x-auto overflow-y-hidden custom-scrollbar`}>
      {grade ? (
        <>
          <div className="flex-[3.4] min-w-[430px] flex flex-col px-3 border-r border-black">
            <div className={head}>
              <WheelModes mode={mode} onMode={setMode} grade={grade} />
              <span className="flex-1" />
              <WheelsReset mode={mode} grade={grade} onChange={set} />
            </div>
            <WheelsOf mode={mode} grade={grade} onChange={set} wide tall={tall} {...needs} />
          </div>
          <div className="flex-1 min-w-[196px] p-2 border-r border-black overflow-y-auto custom-scrollbar">
            <CurvesCard curves={grade.curves} onChange={(curves) => set({ ...grade, curves })} wide />
          </div>
          <div className="flex-1 min-w-[196px] p-2 border-r border-black overflow-y-auto custom-scrollbar">
            <HueCurvesCard hues={grade.hues} onChange={(hues) => set({ ...grade, hues })} wide />
          </div>
        </>
      ) : (
        <div className="flex-[3.3] min-w-[320px] grid place-content-center justify-items-center gap-3 px-6 text-center border-r border-black">
          <p className="text-[12px] text-slate-400">{look ? `${lookDef(look.look).label} has no wheels or curves of its own. A Colour grade has.` : 'No look at the playhead yet.'}</p>
          <button type="button" onClick={onAddGrade} className="h-8 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white cursor-default">
            {look ? 'Make it a Colour grade' : 'Add a grade'}
          </button>
        </div>
      )}
      <div className="flex-1 min-w-[200px] flex flex-col pl-2 pr-1 pb-2">
        <div className={head}>
          <span className="flex-1 pl-1">Scopes</span>
          <button type="button" aria-pressed={timeline} onClick={onTimeline} title={timeline ? 'V1 shot by shot in the timeline’s place' : 'Show the timeline here too'} className={`h-6 px-2 rounded text-[11px] font-normal cursor-default ${timeline ? 'bg-white/10 text-white' : 'text-slate-400 hover:text-white'}`}>
            Timeline
          </button>
          <button type="button" onClick={onClose} title="Back to the narrow panel beside the picture" aria-label="Back to the narrow panel" className="w-6 h-6 rounded grid place-items-center text-slate-400 hover:text-white hover:bg-white/10 cursor-default">
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex-1 min-h-0">{scopes}</div>
      </div>
    </section>
  );
};

/*
 * Video edit's Looks: the Filters page (a tile per look on the still at the
 * playhead), the Look lane (each look a bar to move or trim) and the Look
 * inspector (which look, how strong, where). The preview and the tiles draw a
 * look with an SVG filter on the same sums the MP4's ffmpeg filter runs
 * (services/videoLooks.ts).
 */

/** The preview's stand-in for a LUT at a strength (services/colourTools.ts lutApprox), worked out once per table. */
const lutCache = new Map<string, ReturnType<typeof lutApprox> | null>();
export const previewLut = (lut: NonNullable<LookMath['lut']>) => {
  const key = `${lut.size}:${lut.data.length}:${lut.data.slice(0, 64)}:${lut.data.slice(-64)}`;
  if (!lutCache.has(key)) {
    const table = unpackLut(lut);
    lutCache.set(key, table ? lutApprox(table) : null);
    if (lutCache.size > 12) lutCache.delete(lutCache.keys().next().value as string);
  }
  const fit = lutCache.get(key);
  if (!fit) return null;
  const s = Math.min(1, Math.max(0, lut.strength));
  const I = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const steps = fit.tables.r.length - 1;
  const mix = (t: number[]) => t.map((v, i) => i / steps + s * (v - i / steps));
  return { matrix: fit.matrix.map((v, n) => I[n] + s * (v - I[n])), tables: { r: mix(fit.tables.r), g: mix(fit.tables.g), b: mix(fit.tables.b) } };
};

/**
 * Hue curves as SVG filter steps, the sums of services/hueCurves.ts: what each
 * pixel has of one pure colour alone (r, g, b) and of a pair (cyan, magenta,
 * yellow), sent where the curves say, on its grey. Differences are made with
 * lighten and difference, which leave the pixel opaque.
 */
const HueFilter: React.FC<{ corners: number[] }> = ({ corners }) => {
  const m = hueMatrices(corners);
  return (
    <>
      <feOffset dx="0" dy="0" result="hc" />
      <feColorMatrix in="hc" type="matrix" values="0 1 0 0 0  0 0 1 0 0  1 0 0 0 0  0 0 0 1 0" result="h1" />
      <feColorMatrix in="hc" type="matrix" values="0 0 1 0 0  1 0 0 0 0  0 1 0 0 0  0 0 0 1 0" result="h2" />
      <feBlend in="h1" in2="h2" mode="lighten" result="hhi" />
      <feBlend in="h1" in2="h2" mode="darken" result="hlo" />
      <feBlend in="hc" in2="hhi" mode="lighten" result="ha" />
      <feBlend in="ha" in2="hhi" mode="difference" result="honly" />
      <feBlend in="hlo" in2="hc" mode="lighten" result="hb" />
      <feBlend in="hb" in2="hc" mode="difference" result="hpair" />
      <feBlend in="hc" in2="hlo" mode="darken" result="hgrey" />
      <feColorMatrix in="honly" type="matrix" values={m.only.plus} result="hp1" />
      <feColorMatrix in="hpair" type="matrix" values={m.pairs.plus} result="hp2" />
      <feColorMatrix in="honly" type="matrix" values={m.only.minus} result="hn1" />
      <feColorMatrix in="hpair" type="matrix" values={m.pairs.minus} result="hn2" />
      <feComposite in="hgrey" in2="hp1" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="hs1" />
      <feComposite in="hs1" in2="hp2" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="hs2" />
      <feComposite in="hn1" in2="hn2" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="hneg" />
      <feBlend in="hs2" in2="hneg" mode="lighten" result="htop" />
      <feBlend in="htop" in2="hneg" mode="difference" />
    </>
  );
};

/** A window's mask as a picture whose see-through is the mask, made once per shape. */
const maskUrls = new Map<string, string>();
const maskUrl = (win: GradeWindow): string => {
  const { shape, soft, path, w, h } = win;
  // Only a drawn shape's fade depends on the box's own shape.
  const key = JSON.stringify([shape, soft, path, shape === 'draw' ? [w, h] : 0]);
  let url = maskUrls.get(key);
  if (!url) {
    const n = 256;
    const mask = windowMask(win, n);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(n, n);
    for (let i = 0; i < mask.length; i++) img.data[i * 4 + 3] = mask[i];
    ctx.putImageData(img, 0, 0);
    url = canvas.toDataURL();
    maskUrls.set(key, url);
    if (maskUrls.size > 40) maskUrls.delete(maskUrls.keys().next().value as string);
  }
  return url;
};

const tableValues = (t: number[]) => t.map((v) => v.toFixed(4)).join(' ');

/**
 * The SVG filters for `defs`, each under its own `id`; render once, refer to
 * them with `url(#id)`. In order, as the MP4's ffmpeg: a LUT (its stand-in),
 * the matrix, the straight line, gamma, then the curves. `split` (A|B) keeps
 * the left half as it was, to compare.
 */
export const LookFilters: React.FC<{ defs: { id: string; math: LookMath;window?:VideoLook["window"] }[]; split?: boolean; /** The picture's width over its height: the vignette is round on it. */ aspect?: number }> = ({ defs, split = false, aspect }) => {
  const svg = useRef<SVGSVGElement>(null);
  useMovingGrain(svg, defs.some((d) => d.math.fx?.grain));
  return (
  <svg ref={svg} width="0" height="0" aria-hidden="true" className="absolute pointer-events-none">
    <defs>
      {defs.map(({ id, math,window:win }) => {
        const lut = math.lut ? previewLut(math.lut) : null;
        const curves = math.curves ? curveTables(math.curves) : null;
        return (
          <filter key={id} id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%" primitiveUnits="objectBoundingBox">
            {lut && (
              <>
                <feColorMatrix type="matrix" values={svgMatrixValues({ matrix: lut.matrix, slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [1, 1, 1] })} />
                <feComponentTransfer>
                  <feFuncR type="table" tableValues={tableValues(lut.tables.r)} />
                  <feFuncG type="table" tableValues={tableValues(lut.tables.g)} />
                  <feFuncB type="table" tableValues={tableValues(lut.tables.b)} />
                </feComponentTransfer>
              </>
            )}
            <feColorMatrix type="matrix" values={svgMatrixValues(math)} />
            <feComponentTransfer>
              <feFuncR type="linear" slope={math.slope[0]} intercept={math.intercept[0]} />
              <feFuncG type="linear" slope={math.slope[1]} intercept={math.intercept[1]} />
              <feFuncB type="linear" slope={math.slope[2]} intercept={math.intercept[2]} />
            </feComponentTransfer>
            {math.gamma.some((g) => Math.abs(g - 1) > 0.0001) && (
              <feComponentTransfer>
                <feFuncR type="gamma" amplitude={1} exponent={math.gamma[0]} offset={0} />
                <feFuncG type="gamma" amplitude={1} exponent={math.gamma[1]} offset={0} />
                <feFuncB type="gamma" amplitude={1} exponent={math.gamma[2]} offset={0} />
              </feComponentTransfer>
            )}
            {curves && (
              <feComponentTransfer>
                <feFuncR type="table" tableValues={tableValues(curves.r)} />
                <feFuncG type="table" tableValues={tableValues(curves.g)} />
                <feFuncB type="table" tableValues={tableValues(curves.b)} />
              </feComponentTransfer>
            )}
            {math.hues && <HueFilter corners={math.hues} />}
            {math.key && <KeyFilter math={math.key} />}
            {math.fx && <PictureFxFilter fx={math.fx} aspect={aspect} />}
            {win && isMaskedWindow(win) && (
              <>
                <feOffset dx="0" dy="0" result="looked" />
                <feImage id={id + '-window'} href={maskUrl(win)} x={win.x - win.w / 2} y={win.y - win.h / 2} width={win.w} height={win.h} preserveAspectRatio="none" result="shape" />
                <feComposite in="looked" in2="shape" operator={win.outside ? 'out' : 'in'} result="inside" />
                <feMerge>
                  <feMergeNode in="SourceGraphic" />
                  <feMergeNode in="inside" />
                </feMerge>
              </>
            )}
            {win&&!isMaskedWindow(win)&&<>
              <feOffset id={id+'-window'} dx="0" dy="0" x={win.x-win.w/2} y={win.y-win.h/2} width={win.w} height={win.h} result="inside"/>
              <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="inside"/></feMerge>
            </>}
            {split && (
              <>
                {/* A|B: the graded picture on the right half only, over the picture as it was. */}
                <feOffset dx="0" dy="0" x="0.5" y="0" width="0.5" height="1" result="graded" />
                <feMerge>
                  <feMergeNode in="SourceGraphic" />
                  <feMergeNode in="graded" />
                </feMerge>
              </>
            )}
          </filter>
        );
      })}
    </defs>
  </svg>
  );
};

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

/** The looks a search finds (the Effects Library's one search). */
export const findLooks = (query: string) => {
  const q = query.trim().toLowerCase();
  return LOOKS.filter((l) => !q || l.label.toLowerCase().includes(q)).map((l) => l.id as string);
};

/** The Filters page: every look on the still at the playhead; a click lays it on the Look lane there. */
export const FiltersPage: React.FC<{
  still: string | null;
  onAdd: (look: LookId) => void;
  /** The Effects Library's one search. */
  query?: string;
  /** Only these looks, in this order (Favourites, Recently used); just the tiles. */
  only?: string[];
  /** Pointing at a tile shows the look on the picture (the Viewer's Preview); null when the pointer leaves. */
  onPreview?: (look: { id: LookId; label: string } | null) => void;
}> = ({ still, onAdd, query, only, onPreview }) => {
  const prefix = useRef(`lt${Math.random().toString(36).slice(2, 8)}`).current;
  const found = query !== undefined ? findLooks(query) : null;
  const pool = only ? only.map((id) => LOOKS.find((l) => l.id === id)).filter((l): l is (typeof LOOKS)[number] => Boolean(l)) : LOOKS;
  const shown = pool.filter((l) => !found || found.includes(l.id));
  return (
    <div className="flex flex-col gap-3">
      <LookFilters defs={LOOKS.map((l) => ({ id: `${prefix}-${l.id}`, math: lookMath({ look: l.id, strength: 1 }) }))} />
      <div className="grid grid-cols-3 gap-2">
        {shown.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => {
              onPreview?.(null);
              onAdd(l.id);
            }}
            onPointerEnter={() => onPreview?.({ id: l.id, label: l.label })}
            onPointerLeave={() => onPreview?.(null)}
            onFocus={() => onPreview?.({ id: l.id, label: l.label })}
            onBlur={() => onPreview?.(null)}
            title={`Add ${l.label} at the playhead`}
            data-lib-card={`look:${l.id}`}
            draggable
            onDragStart={(e) => startCardDrag(e, `look:${l.id}`)}
            className="group flex flex-col text-left cursor-default min-w-0"
          >
            <span className="relative block w-full aspect-video rounded-lg overflow-hidden bg-slate-800 border border-edge group-hover:border-slate-500">
              {still ? (
                <img src={still} alt="" draggable={false} className="w-full h-full object-cover" style={{ filter: `url(#${prefix}-${l.id})` }} />
              ) : (
                <span className="absolute inset-0" style={{ background: 'linear-gradient(135deg,#c2410c,#0e7490 60%,#e2e8f0)', filter: `url(#${prefix}-${l.id})` }} />
              )}
            </span>
            <span className="block mt-1 px-0.5 text-[11px] text-slate-400 group-hover:text-slate-100 truncate">{l.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

type LookDrag = { id: string; zone: 'start' | 'end' | 'move'; t0: number; x0: number; moved: boolean };

/** The Look lane's bars: drag to move, an edge to trim, click to pick. */
export const LookLaneBody: React.FC<{
  clock: LaneClock;
  looks: VideoLook[];
  pickedId: string | null;
  length: number;
  onPick: (id: string) => void;
  onChange: (looks: VideoLook[]) => void;
  /** Looks picked together with other things (Video edit's one selection): drawn picked. */
  marked?: ReadonlySet<string>;
  /** While the picked things are dragged together: how far, seconds. */
  shift?: number;
  /** Ctrl + click: in or out of what is picked. */
  onToggle?: (id: string) => void;
  /** A press on a look picked with others: true when the group drag took it. */
  onGrab?: (id: string, e: React.PointerEvent<HTMLElement>) => boolean;
  /** The Blade is on: a click cuts the look there. */
  onCut?: (id: string, t: number) => void;
}> = ({ clock: { pct, windowSeconds, onScreen, timeAt }, looks, pickedId, length, onPick, onChange, marked, shift = 0, onToggle, onGrab, onCut }) => {
  const drag = useRef<LookDrag | null>(null);
  const [draft, setDraft] = useState<VideoLook[] | null>(null);
  const shown = (draft ?? looks).map((l) => (shift && marked?.has(l.id) ? { ...l, start: l.start + shift, end: l.end + shift } : l));
  return (
    <div className="absolute inset-0">
      {shown.map((l) => {
        if (!onScreen(l.start, l.end)) return null;
        const def = lookDef(l.look);
        const picked = l.id === pickedId || Boolean(marked?.has(l.id));
        return (
          <div
            key={l.id}
            role="button"
            data-blade=""
            tabIndex={-1}
            title={`${def.label} · ${Math.round(l.strength * 100)} %\n${fmt(l.start)} – ${fmt(l.end)}\n\nDrag to move it · drag an edge to change how long it lasts · click to set it`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              if (onCut) return onCut(l.id, timeAt(e.clientX));
              if ((e.ctrlKey || e.metaKey) && onToggle) {
                onToggle(l.id);
                return;
              }
              const box = e.currentTarget.getBoundingClientRect();
              const x = e.clientX - box.left;
              const edge = Math.min(6, box.width / 3);
              const zone = x < edge ? 'start' : x > box.width - edge ? 'end' : 'move';
              if (zone === 'move' && !e.altKey && !e.shiftKey && onGrab?.(l.id, e)) return;
              drag.current = { id: l.id, zone, t0: timeAt(e.clientX), x0: e.clientX, moved: false };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
              d.moved = true;
              const dt = timeAt(e.clientX) - d.t0;
              setDraft(
                looks.map((o) => {
                  if (o.id !== d.id) return o;
                  if (d.zone === 'start') return { ...o, start: Math.max(0, Math.min(o.end - MIN_LOOK_SECONDS, o.start + dt)) };
                  if (d.zone === 'end') return { ...o, end: Math.min(length, Math.max(o.start + MIN_LOOK_SECONDS, o.end + dt)) };
                  const len = o.end - o.start;
                  const start = Math.max(0, Math.min(length - len, o.start + dt));
                  return { ...o, start, end: start + len };
                })
              );
            }}
            onPointerUp={() => {
              const d = drag.current;
              drag.current = null;
              if (!d) return;
              const next = draft;
              setDraft(null);
              onPick(d.id);
              if (d.moved && next) onChange([...next].sort((a, b) => a.start - b.start));
            }}
            onPointerCancel={() => {
              drag.current = null;
              setDraft(null);
            }}
            className={`group absolute top-1 bottom-1 min-w-[3px] rounded-[4px] border px-1.5 text-[10.5px] leading-[18px] truncate cursor-grab active:cursor-grabbing touch-none select-none ${
              picked ? 'bg-[#8a6c33] border-white text-white' : 'bg-[#6d5628] border-black/40 text-amber-50 hover:bg-[#7a612f]'
            }`}
            style={{ left: `${pct(l.start)}%`, width: `${((l.end - l.start) / windowSeconds) * 100}%` }}
          >
            <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-1.5 group-hover:bg-white/25" style={{ cursor: TRIM_START_CURSOR }} />
            {def.label}
            {l.strength < 1 && <span className="ml-1 opacity-70">{Math.round(l.strength * 100)} %</span>}
            <span aria-hidden="true" className="absolute right-0 top-0 bottom-0 w-1.5 group-hover:bg-white/25" style={{ cursor: TRIM_END_CURSOR }} />
          </div>
        );
      })}
    </div>
  );
};

/** The Look inspector: which look and how strong, its curves, its grade nodes, or its window. */
export const LookInspector: React.FC<{
  part: 'look' | 'tools' | 'curves' | 'nodes' | 'window';
  /** The look this is one node of: its versions, who it is for, denoise and its place are the whole look's. */
  whole?: VideoLook;
  onWhole?: (look: VideoLook) => void;
  /** The node itself (its name, on or off, the colours it works on), and the graph, for the Nodes page. */
  node?: ColourNode;
  onNode?: (patch: Partial<ColourNode>) => void;
  graph?: React.ReactNode;
  /** The wide Color panel is open: the wheels are there, not here too. */
  wide?: boolean;
  /** A clip's own look (its Color tab): it goes where the clip goes, so it has no place, denoise or Remove of its own. */
  clip?: boolean;
  /** Draw a window's shape on the picture, and whether that is going on. */
  onDraw?: () => void;
  drawing?: boolean;
  /** Reads frames: sets Adjust so greys are grey, or the curves so the look's frame matches another. */
  onBalance?: () => void;
  onMatch?: (to: 'before' | 'playhead') => void;
  /** Reads a frame and sets Noise for as much as it has. */
  onMeasure?: () => void;
  /** What the last of those said. */
  colourNote?: string | null;
  /** The window's Track button and what it found. */
  tracking?: React.ReactNode;
  /** A click on the picture gives the colour there (One colour's Pick), and as the picked node gets it (the colours it works on). */
  pickColour?: PickColour;
  pickInput?: PickColour;
  picking?: boolean;
  /** The picture's colours, as the grade gets them. */
  colours?: WarperNeeds['colours'];
  look: VideoLook;
  still: string | null;
  playhead: number;
  length: number;
  onChange: (look: VideoLook) => void;
  onDelete: () => void;
}> = ({ whole: given, onWhole, node, onNode, graph, pickInput, pickColour, picking, colours, part, wide = false, clip = false, look, still, playhead, length, onChange, onDelete, tracking, onDraw, drawing = false, onBalance, onMatch, onMeasure, colourNote }) => {
  const prefix = useRef(`li${Math.random().toString(36).slice(2, 8)}`).current;
  const whole = given ?? look;
  const setWhole = onWhole ?? onChange;
  const [mode, setMode] = useKeptChoice<WheelMode>('dhvani.videoEdit.wheels', WHEEL_IDS);
  const grade = look.look === 'grade' ? normalizeGrade(look.grade) : null;
  const setGrade = (next: LookGrade) => onChange({ ...look, grade: next });
  const canStart = playhead < look.end - MIN_LOOK_SECONDS;
  const canEnd = playhead > look.start + MIN_LOOK_SECONDS && playhead <= length;

  if (part === 'tools')
    return (
      <>
        <PictureToolCards look={look} onChange={onChange} pickColour={pickColour} picking={picking} />
        {colourNote && <FootNote>{colourNote}</FootNote>}
      </>
    );
  if (part === 'curves')
    return grade ? (
      <>
        <CurvesCard curves={grade.curves} onChange={(curves) => setGrade({ ...grade, curves })} />
        <HueCurvesCard hues={grade.hues} onChange={(hues) => setGrade({ ...grade, hues })} />
      </>
    ) : (
      <div className="flex flex-col items-start gap-2 text-[12px] text-slate-400">
        <p>Wheels and curves belong to a Colour grade; this look is {lookDef(look.look).label}.</p>
        <button type="button" onClick={() => onChange({ ...look, look: 'grade', grade: look.grade ?? NEUTRAL_GRADE })} className="h-7 px-2.5 rounded-md border border-edge text-slate-200 hover:bg-white/5 cursor-default">
          Make it a Colour grade
        </button>
      </div>
    );

  if (part === 'nodes')
    return (
      <>
        {graph && <div className="-mx-3 -mt-3 rounded-none overflow-hidden">{graph}</div>}
        {node && onNode && (
          <>
            <InspectorCard icon={Workflow} title={node.name || 'The picked node'} value={node.off ? 'off' : undefined} on={!node.off} onToggle={(on) => onNode({ off: on ? undefined : true })} foldable={false}>
              <InspectorRange label="Strength" value={node.strength} min={0} max={1} step={0.01} shown={`${Math.round(node.strength * 100)} %`} onChange={(strength) => onNode({ strength })} def={1} />
            </InspectorCard>
            <PickCard pick={node.pick} onChange={(pick) => onNode({ pick })} pickColour={pickInput} picking={picking} />
          </>
        )}
        <p className="text-[11px] text-slate-500">The wheels, Curves, Effects and Window work on the picked node. A window or a colour keeps it to a part of the picture.</p>
      </>
    );

  if (part === 'window') {
    const win = look.window;
    const set = (patch: Partial<NonNullable<VideoLook['window']>>) => win && onChange({ ...look, window: { ...win, ...patch } });
    const pct = (v: number) => `${Math.round(v * 100)} %`;
    // The other way round from Applies to: a look has a window or one side of the person.
    if (!win && whole?.only)
      return (
        <InspectorCard icon={Scan} title="Power Window" value="off" foldable={false}>
          <p className="text-[11px] leading-snug text-slate-500">This look works on {whole.only === 'person' ? 'the person' : 'what is behind the person'} only. Set Look › Person › Applies to back to All for a window.</p>
        </InspectorCard>
      );
    return (
      <InspectorCard icon={Scan} title="Power Window" value={win ? (win.shape === 'oval' ? 'oval' : win.shape === 'draw' ? 'drawn' : 'rectangle') : 'off'} on={Boolean(win)} onToggle={(on) => onChange({ ...look, window: on ? { x: 0.5, y: 0.5, w: 0.45, h: 0.45 } : undefined })}>
        {win && (
          <>
            <div role="group" aria-label="Shape" className="flex rounded bg-[#0c0d0f] p-0.5 mb-1">
              {([['rect', 'Rectangle'], ['oval', 'Oval'], ['draw', 'Draw']] as [WindowShape, string][]).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={(win.shape ?? 'rect') === id || (id === 'draw' && drawing)}
                  title={id === 'draw' ? 'Draw round it on the picture' : undefined}
                  onClick={() => (id === 'draw' ? onDraw?.() : set({ shape: id === 'rect' ? undefined : id, path: undefined }))}
                  className={`flex-1 h-6 rounded text-[11px] cursor-default ${(drawing ? id === 'draw' : (win.shape ?? 'rect') === id) ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {drawing && <p role="status" className="text-[11px] text-indigo-300 pb-1">Draw round it on the picture, holding the button. Esc leaves it.</p>}
            {/* Moved by hand, it lets go of what it was tracking. */}
            <InspectorRange label="Across" value={win.x} min={0} max={1} step={0.01} shown={pct(win.x)} onChange={(x) => set({ x, points: undefined })} def={0.5} />
            <InspectorRange label="Down" value={win.y} min={0} max={1} step={0.01} shown={pct(win.y)} onChange={(y) => set({ y, points: undefined })} def={0.5} />
            <InspectorRange label="Width" value={win.w} min={0.02} max={1} step={0.01} shown={pct(win.w)} onChange={(w) => set({ w })} def={0.45} />
            <InspectorRange label="Height" value={win.h} min={0.02} max={1} step={0.01} shown={pct(win.h)} onChange={(h) => set({ h })} def={0.45} />
            <InspectorRange label="Soft edge" value={win.soft ?? 0} min={0} max={1} step={0.01} shown={pct(win.soft ?? 0)} onChange={(soft) => set({ soft: soft || undefined })} def={0} />
            <InspectorRow label="Works on">
              <div role="group" aria-label="Works on" className="flex rounded bg-[#0c0d0f] p-0.5">
                {([[false, 'Inside'], [true, 'Outside']] as const).map(([out, label]) => (
                  <button key={label} type="button" aria-pressed={Boolean(win.outside) === out} onClick={() => set({ outside: out || undefined })} className={`h-5 px-2.5 rounded text-[11px] cursor-default ${Boolean(win.outside) === out ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </InspectorRow>
            {tracking}
          </>
        )}
        <p className="text-[11px] text-slate-500">{win?.outside ? 'The look colours all but what is in the window.' : 'The look colours only what is in the window.'}</p>
      </InspectorCard>
    );
  }

  return (
    <>
      <LookFilters defs={LOOKS.map((l) => ({ id: `${prefix}-${l.id}`, math: lookMath({ look: l.id, strength: look.strength, grade: look.grade }) }))} />
      <VersionsRow look={whole} onChange={setWhole} />
      {given && (
        <InspectorCard icon={Contrast} title="Whole look" foldable={false} onReset={() => setWhole({ ...whole, strength: 1 })} resetDisabled={whole.strength >= 1} resetTip="Full strength">
          <InspectorRange label="Strength" value={whole.strength} min={0} max={1} step={0.05} shown={`${Math.round(whole.strength * 100)} %`} onChange={(strength) => setWhole({ ...whole, strength })} def={1} />
        </InspectorCard>
      )}
      <InspectorCard icon={Contrast} title={given ? 'This node' : 'Look'} value={lookDef(look.look).label} foldable={false} onReset={() => onChange({ ...look, strength: 1 })} resetDisabled={look.strength >= 1} resetTip="Full strength again">
        <Select
          size="sm"
          value={look.look}
          onChange={(v) => onChange({ ...look, look: v as LookId, ...(v === 'grade' && !look.grade && { grade: NEUTRAL_GRADE }) })}
          ariaLabel="Look"
          searchable={false}
          className="w-full"
          options={LOOKS.map((l) => ({
            value: l.id,
            label: l.label,
            preview: (
              <span className="block w-9 h-5 rounded-[2px] overflow-hidden bg-slate-800">
                {still ? (
                  <img src={still} alt="" draggable={false} className="w-full h-full object-cover" style={{ filter: `url(#${prefix}-${l.id})` }} />
                ) : (
                  <span className="block w-full h-full" style={{ background: 'linear-gradient(135deg,#c2410c,#0e7490 60%,#e2e8f0)', filter: `url(#${prefix}-${l.id})` }} />
                )}
              </span>
            ),
          }))}
        />
        <InspectorRange label="Strength" value={look.strength} min={0} max={1} step={0.05} shown={`${Math.round(look.strength * 100)} %`} onChange={(strength) => onChange({ ...look, strength })} def={1} />
      </InspectorCard>
      <PersonCard look={whole} onChange={setWhole} />
      {/* A clip has no Effects tab of its own for these: right under its look. */}
      {clip && <PictureToolCards look={look} onChange={onChange} pickColour={pickColour} picking={picking} />}
      {grade && !wide && (
        <InspectorCard icon={Contrast} title="Wheels" foldable={false} onReset={() => setGrade(resetMode(grade, mode))} resetDisabled={!modeChanged(grade, mode)} resetTip="All of these back to none">
          <WheelModes mode={mode} onMode={setMode} grade={grade} />
          <WheelsOf mode={mode} grade={grade} onChange={setGrade} colours={colours} pickInput={pickInput} picking={picking} />
        </InspectorCard>
      )}
      {grade && <AdjustCard grade={grade} onChange={setGrade} onBalance={onBalance} />}
      {grade && onMatch && <MatchCard onMatch={onMatch} clip={clip} />}
      {grade && <CameraCard camera={grade.camera} onChange={(camera) => setGrade({ ...grade, camera })} />}
      {grade && <LutCard lut={grade.lut} onChange={(lut) => setGrade({ ...grade, lut })} />}
      {!clip && (
      <>
      <NoiseCard look={whole} onChange={setWhole} onMeasure={onMeasure} />
      <InspectorCard icon={ArrowLeftToLine} title="Where" value={`${fmt(look.start)} – ${fmt(look.end)}`} foldable={false}>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!canStart}
            onClick={() => setWhole({ ...whole, start: Math.max(0, playhead) })}
            title="Start the look at the playhead"
            className="flex-1 h-7 rounded-md border border-edge text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-default"
          >
            <ArrowLeftToLine className="w-3.5 h-3.5" /> Start here
          </button>
          <button
            type="button"
            disabled={!canEnd}
            onClick={() => setWhole({ ...whole, end: Math.min(length, playhead) })}
            title="End the look at the playhead"
            className="flex-1 h-7 rounded-md border border-edge text-[12px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-default"
          >
            <ArrowRightToLine className="w-3.5 h-3.5" /> End here
          </button>
        </div>
      </InspectorCard>
      <button type="button" onClick={onDelete} title="Remove this look (Delete)" className="h-8 rounded-md border border-edge text-[12px] text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 cursor-default">
        <Trash2 className="w-3.5 h-3.5" /> Remove look
      </button>
      <p className="text-[11px] text-slate-500 leading-snug">The look colours the video and its clips, under the captions and texts. The MP4 has it; DaVinci exports leave it out: save it as a .cube LUT (⋯ over the nodes on the Color page) and put that on the clips there.</p>
      </>
      )}
      {colourNote && <FootNote>{colourNote}</FootNote>}
    </>
  );
};

/**
 * A clip's own colour (Clip inspector › Color, 2026-12-22): a look on this
 * clip alone, that moves, is cut and copied with it. The same looks, wheels
 * and curves as the Look lane's, drawn by the same sums.
 */
export const ClipColour: React.FC<{ pickColour?: PickColour; pickInput?: PickColour; picking?: boolean; colours?: WarperNeeds['colours']; look?: ClipLook | null; still: string | null; onChange: (look: ClipLook | undefined) => void; onBalance?: () => void; onMatch?: (to: 'before' | 'playhead') => void; colourNote?: string | null }> = ({ pickColour, pickInput, picking, colours, look, still, onChange, onBalance, onMatch, colourNote }) => {
  if (!look) {
    return (
      <>
      <InspectorCard icon={Contrast} title="Look on this clip" value="none" foldable={false}>
        <Select
          size="sm"
          value=""
          placeholder="None"
          ariaLabel="Look on this clip"
          searchable={false}
          className="w-full"
          onChange={(v) => onChange({ look: v as LookId, strength: 1, ...(v === 'grade' && { grade: NEUTRAL_GRADE }) })}
          options={LOOKS.map((l) => ({ value: l.id, label: l.label }))}
        />
      </InspectorCard>
      {/* A clip with no look has them too: the first one set makes a grade that changes nothing else. */}
      <PersonCard<ClipLook> look={{ look: 'grade', strength: 1, grade: NEUTRAL_GRADE }} onChange={onChange} />
      <PictureToolCards<ClipLook> look={{ look: 'grade', strength: 1, grade: NEUTRAL_GRADE }} onChange={(look) => (look.fx || look.key) && onChange(look)} pickColour={pickColour} picking={picking} />
      {colourNote && <FootNote>{colourNote}</FootNote>}
      </>
    );
  }
  const whole: VideoLook = { ...look, id: 'clip', start: 0, end: 1 };
  const save = ({ look: id, strength, grade, key, fx, versions, version, only, showOnly }: VideoLook) => onChange({ look: id, strength, ...(only && { only, ...(showOnly && { showOnly }) }), ...(grade && { grade }), ...(key && { key }), ...(fx && { fx }), ...(versions && { versions, version }) });
  return (
    <>
      <LookInspector part="look" clip pickColour={pickColour} pickInput={pickInput} picking={picking} colours={colours} look={whole} still={still} playhead={0} length={1} onBalance={onBalance} onMatch={onMatch} onChange={save} onDelete={() => onChange(undefined)} />
      {look.look === 'grade' && <LookInspector part="curves" clip look={whole} still={still} playhead={0} length={1} onChange={save} onDelete={() => onChange(undefined)} />}
      {colourNote && <FootNote>{colourNote}</FootNote>}
      <button type="button" onClick={() => onChange(undefined)} className="self-start h-7 px-2.5 rounded-md text-[11px] text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1.5 cursor-default">
        <Trash2 className="w-3.5 h-3.5" /> No look on this clip
      </button>
    </>
  );
};
