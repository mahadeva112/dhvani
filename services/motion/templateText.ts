/*
 * MotionCaption's ready-made supers (templates.ts) as Video edit texts. A
 * template is written in MotionCaption's look (Resolve Text+ sizes, colours as
 * 0–1, a place by anchor); here it becomes a plain text with its own look,
 * word looks, shapes and animation, so everything stays editable in the
 * Inspector and the preview and the MP4 draw it the same.
 */

import { newTextItem, type TextItem, type TextWordLook } from '../textOverlay.ts';
import type { TextShade } from '../textShade.ts';
import type { ShadeDeco } from '../textDeco.ts';
import { DEFAULT_LOOK, type Look, type Rgb } from './look.ts';
import { TEMPLATES, TEMPLATE_GROUPS, type SuperTemplate } from './templates.ts';

export { TEMPLATES, TEMPLATE_GROUPS, type SuperTemplate };

/** Text+ draws a letter this share of its Size unit (a line is 0.8 of it; the font's ascent and descent fill 1.36 em). */
const EM = 0.8 / 1.36;

const hex = (c: Rgb | undefined, fallback = '#ffffff') => {
  if (!c) return fallback;
  const b = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return `#${b(c[0])}${b(c[1])}${b(c[2])}`;
};
const r2 = (v: number) => Math.round(v * 1000) / 1000;

const WEIGHT: Record<string, number> = { Light: 300, Regular: 400, Italic: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Black: 900 };

/** A template as a text at `at`, on a picture `aspect` (width ÷ height) wide. */
export const templateText = (tpl: SuperTemplate, at: number, total: number, aspect = 16 / 9): TextItem => {
  const look: Look = { ...DEFAULT_LOOK, ...tpl.look } as Look;
  const base = newTextItem(at, total);
  const size = Math.min(30, Math.max(2, EM * look.size * aspect * 100));
  const shade: TextShade = {};
  shade.weight = WEIGHT[look.style] ?? 700;
  if (/italic/i.test(look.style)) shade.italic = true;
  if (look.textCase !== 'as') shade.textCase = look.textCase;
  if (look.align !== 'center') shade.align = look.align;
  if (Math.abs(look.tracking - 1) > 1e-3) shade.tracking = r2(Math.min(1, Math.max(-0.2, (look.tracking - 1) / EM)));
  shade.lineHeight = r2(Math.min(3, Math.max(0.6, 1.36 * look.lineSpacing * 0.92)));
  if (look.lines !== 'keep') shade.lines = look.lines;
  shade.maxWidth = r2(Math.min(1, Math.max(0.2, look.maxWidth)));
  const o = look.outline;
  shade.stroke = {
    on: Boolean(o?.on),
    width: r2(Math.min(0.5, (o?.width ?? 0.05) * 0.255)),
    color: hex(o?.color, '#000000'),
    outside: o?.outside !== false,
    opacity: o?.opacity ?? 1,
    soft: o?.soft ?? 0,
    second: Boolean(o?.second),
    width2: r2(Math.min(0.5, (o?.width2 ?? 0.05) * 0.255)),
    color2: hex(o?.color2, '#ffffff'),
  };
  const sh = look.shadow;
  shade.shadow = { on: Boolean(sh?.on), blur: r2(Math.min(2, (sh?.blur ?? 0.5) * 0.3)), distance: r2(Math.min(1, (sh?.distance ?? 0.3) * 0.12)), angle: 60, opacity: sh?.opacity ?? 0.6, color: hex(sh?.color, '#000000') };
  const b = look.box;
  if (b?.on) {
    const padX = b.padX ?? b.pad;
    const padY = b.padY ?? b.pad;
    shade.box = {
      on: true,
      color: hex(b.color, '#000000'),
      opacity: b.opacity,
      round: r2(Math.min(0.6, b.round / EM / 2)),
      padX: r2(Math.min(4, padX * 0.4 / EM + 0.2)),
      padY: r2(Math.min(3, padY * 0.25 / EM)),
      cover: b.cover === 'line' ? 'line' : 'block',
      border: r2(Math.min(0.5, (b.border ?? 0) * 0.085)),
      borderColor: hex(b.borderColor, '#ffffff'),
    };
  }
  if (look.gradient?.on) shade.gradient = { on: true, color: hex(look.gradient.color), angle: look.gradient.angle };
  // A full-picture backing in MotionCaption is a plate round the text here (a text never covers the whole picture).
  const bd = look.backdrop;
  if (bd?.on && bd.mode !== 'image')
    shade.backdrop = { on: true, mode: bd.mode === 'solid' ? 'solid' : 'gradient', color: hex(bd.color), color2: hex(bd.color2), angle: bd.angle, opacity: bd.opacity, src: '', fit: 'cover', padX: 1.4, padY: 0.9, round: 0.08 };
  if (look.deco?.length)
    shade.deco = look.deco.map(
      (d): ShadeDeco => ({
        ...(d as unknown as ShadeDeco),
        color: hex(d.color),
        ...(d.border ? { border: hex(d.border) } : {}),
      })
    );

  // Where it sits: its block's middle, from the anchor as MotionCaption places it (y down here).
  const lines = tpl.text.split('\n');
  const widest = Math.max(1, ...lines.map((l) => [...l].length));
  const wShare = Math.min(look.maxWidth, widest * 0.52 * EM * look.size);
  const hShare = lines.length * 1.36 * look.lineSpacing * EM * look.size * aspect;
  const col = look.anchor % 3;
  const row = Math.floor(look.anchor / 3);
  const edge = 0.07;
  const x = (col === 0 ? edge + wShare / 2 : col === 2 ? 1 - edge - wShare / 2 : 0.5) + look.x;
  const y = (row === 0 ? 0.1 + hShare / 2 : row === 2 ? 1 - 0.16 - hShare / 2 : 0.5) - look.y;

  const words: Record<string, TextWordLook> = {};
  for (const [k, w] of Object.entries(tpl.words?.(tpl.text) ?? {})) {
    const own: TextWordLook = {};
    if (w.color) own.color = hex(w.color);
    if (w.scale && w.scale !== 1) own.scale = w.scale;
    if (w.box) own.box = hex(w.box);
    if (w.raise) own.raise = r2(w.raise / (size / 100));
    if (Object.keys(own).length) words[k] = own;
  }
  const start = base.start;
  return {
    ...base,
    text: tpl.text,
    font: look.font && look.font !== 'Open Sans' ? look.font : 'Nirmala UI',
    bold: (WEIGHT[look.style] ?? 700) >= 600,
    color: hex(look.fill),
    effect: 'plain',
    animIn: 'none',
    animOut: 'none',
    loop: 'none',
    size: r2(size),
    x: r2(Math.min(0.97, Math.max(0.03, x))),
    y: r2(Math.min(0.97, Math.max(0.03, y))),
    end: Math.max(start + 0.5, Math.min(total > start ? total : start + tpl.ms / 1000, start + tpl.ms / 1000)),
    preset: tpl.preset,
    shade,
    ...(look.rotation ? { rotation: -look.rotation } : {}),
    ...(Object.keys(words).length ? { words } : {}),
  };
};
