/**
 * The Clean lower thirds: nine name plates that build themselves the same way.
 * A line draws up with a flash of the second colour running through it, a first
 * plate opens out of it with the name cut from it, a second plate follows with
 * the name on it, and the role slides out from under. The way out is the way in
 * played backwards. Each is an ordinary comp of plain layers: it opens in
 * Motion, its words, colours, font and size are its controls (controls.ts), its
 * plates are as wide as the words on them (sourceRectAtTime), and its ends keep
 * their pace however long its clip is (fixedEnds).
 */
import { newTextItem, type TextItem } from '../textOverlay.ts';
import type { Color, Comp, CompControl, Keyed, Layer, ShapeItem } from './model.ts';
import { normalizeComp } from './model.ts';
import { isTall } from './controls.ts';

/** Times are counted in these frames. */
const FPS = 29.97;
/** The line's and the role's way: off at once, long to settle. */
const SETTLE: [number, number, number, number] = [0.1667, 0.1667, 0.0514, 1];
/** The plates' way: eased off, long to settle. */
const OPEN: [number, number, number, number] = [0.3333, 0, 0.1488, 1];
/** How far the slanted ones lean. */
const LEAN = 14;

/** What is drawn and when. Lengths are pixels of a 1080-high picture from the foot of the line, y down; `at` is the frame a part starts on. */
export interface Design {
  id: string;
  name: string;
  desc: string;
  /** The plate's height, and where its foot is above the lowest edge drawn. */
  high: number;
  under: number;
  plate1: number;
  plate2: number;
  /** The second plate is lower than the first by this at the top and the foot, which then frame it. */
  inset?: number;
  /** Leaning, from this far beside the line's own foot. */
  lean?: number;
  nameAt: [number, number];
  /** Empty plate past the words. */
  past: number;
  role: { at: [number, number]; from: number; top: number; onPlate?: boolean };
  /** A ribbon under the plate with a corner turned up behind it, or a plain chip; `past` its text. */
  ribbon?: { from: number; past: number; corner?: boolean };
  /** A band across the plate behind the role. */
  band?: { from: number };
  /** A small ribbon over the plate, for a third text. */
  tag?: { from: number; past: number; at: [number, number] };
  colors: { line: Color; plate: Color; name: Color; role: Color; extra?: Color; tag?: Color };
}

const YELLOW = '#ffd200';
const AMBER = '#ffcc00';
const INK = '#1f1f1f';
const GREY = '#9e9e9e';
const WHITE = '#ffffff';

export const CLEAN_LOWER_THIRDS: Design[] = [
  {
    id: 'clean-plate', name: 'Clean plate', desc: 'A yellow plate opens over a pale one, name and role on it.',
    high: 175, under: 0, plate1: 19, plate2: 25, nameAt: [50.5, -90.4], past: 36, role: { at: [52, -36.8], from: 27, top: -84.4, onPlate: true },
    colors: { line: '#ececec', plate: AMBER, name: '#30313d', role: INK },
  },
  {
    id: 'clean-ribbon', name: 'Clean ribbon', desc: 'The name on a white plate, the role on a yellow ribbon that turns up behind it.',
    high: 87.5, under: 75, plate1: 21, plate2: 28, nameAt: [23.5, -15], past: 13, role: { at: [23, 52.6], from: 41, top: 9.6 }, ribbon: { from: 39, past: 149, corner: true },
    colors: { line: AMBER, plate: WHITE, name: INK, role: INK, extra: AMBER },
  },
  {
    id: 'clean-underline', name: 'Clean underline', desc: 'The name on a white plate, the role in yellow letters under it.',
    high: 87.5, under: 75, plate1: 21, plate2: 28, nameAt: [28.5, -15], past: 19, role: { at: [-1, 53], from: 41, top: 5.6 },
    colors: { line: YELLOW, plate: WHITE, name: INK, role: YELLOW },
  },
  {
    id: 'clean-frame', name: 'Clean frame', desc: 'A yellow plate stays as a frame above and below the white one.',
    high: 175, under: 0, plate1: 26, plate2: 40, inset: 7.75, nameAt: [58.5, -90.4], past: 34, role: { at: [55.5, -36.8], from: 53, top: -84.4, onPlate: true },
    colors: { line: AMBER, plate: WHITE, name: INK, role: INK },
  },
  {
    id: 'clean-slant', name: 'Clean slant', desc: 'A leaning white plate with a leaning yellow line.',
    high: 175, under: 0, plate1: 19, plate2: 25, lean: -21.8, nameAt: [50.5, -90.4], past: 30, role: { at: [53, -36.8], from: 27, top: -84.4, onPlate: true },
    colors: { line: YELLOW, plate: WHITE, name: INK, role: INK },
  },
  {
    id: 'clean-tag', name: 'Clean tag', desc: 'Name and role on a white plate, with a third text on a yellow tag over it.',
    high: 175, under: 0, plate1: 11, plate2: 24, nameAt: [56.5, -90.4], past: 34, role: { at: [53, -36.8], from: 39, top: -84.4, onPlate: true }, tag: { from: 36, past: 101, at: [56, -198.4] },
    colors: { line: YELLOW, plate: WHITE, name: INK, role: INK, extra: YELLOW, tag: INK },
  },
  {
    id: 'clean-slant-grey', name: 'Clean slant grey', desc: 'White letters on a leaning grey plate, the role under it.',
    high: 87.5, under: 75, plate1: 15, plate2: 20, lean: 4, nameAt: [39, -15], past: -3, role: { at: [-6, 53], from: 20, top: 5.6 },
    colors: { line: YELLOW, plate: GREY, name: WHITE, role: WHITE },
  },
  {
    id: 'clean-chip', name: 'Clean chip', desc: 'The name on a white plate, the role on a small grey one under it.',
    high: 87.5, under: 75, plate1: 21, plate2: 28, nameAt: [27.5, -15], past: 13.5, role: { at: [24.5, 52.6], from: 56, top: 9.6 }, ribbon: { from: 39, past: 26 },
    colors: { line: YELLOW, plate: WHITE, name: INK, role: WHITE, extra: GREY },
  },
  {
    id: 'clean-stripe', name: 'Clean stripe', desc: 'A yellow stripe runs across a white plate behind the role.',
    high: 175, under: 0, plate1: 19, plate2: 25, nameAt: [58.5, -90.4], past: 36, role: { at: [55, -36.8], from: 27, top: -84.4, onPlate: true }, band: { from: 29 },
    colors: { line: GREY, plate: WHITE, name: INK, role: INK, extra: YELLOW },
  },
];

const NAME_SIZE = 77.5;
const ROLE_SIZE = 49.2;
const TAG_SIZE = 31;
/** How long the line draws, a plate opens and the role slides, in frames. */
const LINE = 18;
const PLATE = 31;
const SLIDE = 29;
/** How far above its place the role starts, and how thick its ribbon and the tag are. */
const DROP = 59;
const RIBBON = 60;
const TAG = 40;
/** Across the turned-up end of a ribbon. */
const CORNER = 75;

export interface LowerThirdOptions {
  name?: string;
  role?: string;
  tag?: string;
  /** The clip's length in seconds, and the picture's width over its height. */
  duration?: number;
  aspect?: number;
  font?: string;
  /** For a Library card: this many times bigger, in the middle of the picture. */
  card?: number;
}

export const lowerThirdById = (id: string) => CLEAN_LOWER_THIRDS.find((d) => d.id === id || d.name.toLowerCase() === id.toLowerCase());

/** The last frame of the way in. */
const inFrames = (d: Design) => Math.max(8 + LINE, d.plate2 + PLATE, d.role.from + SLIDE, d.ribbon ? d.ribbon.from + LINE : 0, d.tag ? d.tag.from + LINE : 0, d.band ? d.band.from + PLATE : 0);

type Pt = [number, number];
const straight = (v: Pt[], c = false) => ({ v, i: v.map((): Pt => [0, 0]), o: v.map((): Pt => [0, 0]), c });
const rect = (x0: number, y0: number, x1: number, y1: number) => straight([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true);

export const buildLowerThird = (d: Design, o: LowerThirdOptions = {}): Comp => {
  // The picture's own shape, 1080 across its short side.
  const aspect = o.aspect && o.aspect > 0 ? Math.min(4, Math.max(0.25, o.aspect)) : 16 / 9;
  const w = Math.round((1080 * Math.max(1, aspect)) / 2) * 2;
  const h = Math.round((1080 / Math.min(1, aspect)) / 2) * 2;
  const ends = inFrames(d) / FPS;
  const duration = Math.max(2 * ends + 0.4, o.duration ?? 6);
  const font = o.font ?? 'Montserrat';
  const c = d.colors;
  const words = { name: o.name ?? 'Name Surname', role: o.role ?? 'Title or role', tag: o.tag ?? 'Special guest' };

  /** From a to b, starting on a frame, and at the end back again the same way. */
  const move = <T>(from: number, frames: number, a: T, b: T, e: [number, number, number, number]): Keyed<T> => {
    const [t0, t1] = [from / FPS, (from + frames) / FPS];
    return { k: [{ t: t0, v: a, e }, { t: t1, v: b }, { t: duration - t1, v: b, e: [1 - e[2], 1 - e[3], 1 - e[0], 1 - e[1]] }, { t: duration - t0, v: a }] };
  };
  // Expressions: where a text ends, how long the plates are, and the whole graphic's width.
  const endOf = (id: string, x: number) => `${x} + thisComp.layer("${id}").sourceRectAtTime().width`;
  const reach = `Math.max(${endOf('name', d.nameAt[0] + d.past)}${d.role.onPlate ? `, ${endOf('role', d.role.at[0] + d.past)}` : ''})`;
  const whole = `Math.max(${reach} + ${d.lean === undefined ? 8 : Math.round(8 + d.lean + d.high / 4)}, ${endOf('role', d.role.at[0] + (d.ribbon ? d.ribbon.past + (d.ribbon.corner ? CORNER + 25 : 0) : 0))}${
    d.tag ? `, ${endOf('tag', d.tag.at[0] + d.tag.past + CORNER + 20)}` : ''
  })`;

  const at = (x = 0, y = 0) => ({ position: [x, y] });
  const leaning = d.lean !== undefined;
  const lean = (items: ShapeItem[]): ShapeItem[] => (leaning ? [{ ty: 'group', name: 'Lean', items, transform: { position: [d.lean!, 0], skew: LEAN } }] : items);
  /** Where a colour sits inside a layer's shapes, which a leaning design keeps in a group of their own. */
  const inLean = (path: string) => (leaning ? `shapes.0.items.${path}` : `shapes.${path}`);

  const line = (id: string, name: string, from: number, color: Color): Layer => ({
    id, name, type: 'shape', parent: 'fit', transform: at(),
    shapes: lean([
      { ty: 'path', path: straight([[3.5, 0], [3.5, -d.high]]) },
      { ty: 'trim', start: 0, end: move(from, LINE, 0, 100, SETTLE) },
      { ty: 'stroke', color, width: 7, cap: 'butt' },
    ]),
  });
  /** A plate opening from its left edge, as long as the words. */
  const slab = (id: string, name: string, from: number, x: number, foot: number, high: number, color: Color, extra: Partial<Layer> = {}): Layer => ({
    id, name, type: 'shape', parent: 'fit', transform: at(),
    shapes: lean([
      {
        ty: 'group', name: 'Plate',
        items: [
          { ty: 'rect', size: { x: `[${reach}, ${high}]`, v: [600, high] }, position: { x: `[(${reach}) / 2, ${foot - high / 2}]`, v: [300, foot - high / 2] } },
          { ty: 'fill', color },
        ],
        transform: { position: [x, 0], scale: move(from, PLATE, [0, 100], [100, 100], OPEN) },
      },
    ]),
    ...extra,
  });
  /** A thick line drawn from the left, past its text; with a corner its end turns towards the plate and goes behind it. */
  const strip = (id: string, name: string, text: 'role' | 'tag', x: number, from: number, y: number, thick: number, turn: number, color: Color, extra: Partial<Layer> = {}): Layer => {
    const turned = turn ? `, [w > 0 ? x + ${CORNER} : 0, w > 0 ? ${y + turn * CORNER} : ${y}]` : '';
    // No words, no ribbon.
    const far = `var w = thisComp.layer("${text}").sourceRectAtTime().width; var x = w > 0 ? ${x} + w : 0;`;
    const zeros = turn ? '[[0, 0], [0, 0], [0, 0]]' : '[[0, 0], [0, 0]]';
    return {
      id, name, type: 'shape', parent: 'fit', transform: at(),
      masks: [{ name: 'Beside the plate', path: y > 0 ? rect(-50, 0, 8000, 300) : rect(-50, -d.high - 300, 8000, -d.high) }],
      shapes: [
        { ty: 'path', path: { x: `${far} ({ v: [[0, ${y}], [x, ${y}]${turned}], i: ${zeros}, o: ${zeros}, c: false })`, v: straight([[0, y], [400, y], ...(turn ? [[400 + CORNER, y + turn * CORNER] as Pt] : [])]) } },
        { ty: 'trim', start: 0, end: move(from, LINE, 0, 100, SETTLE) },
        { ty: 'stroke', color, width: thick, cap: 'butt', join: 'miter', miter: 4 },
      ],
      ...extra,
    };
  };

  // Indian letters stand higher and hang lower than Latin ones: a little smaller, and set to clear the plate's edges.
  const tallName = { size: 60, y: d.high > 100 ? -100 : -27 };
  const tallRole = { size: 40, y: d.band ? -39 : d.role.onPlate ? -24 : 52 };
  const tallTag = { size: 25, y: -198.4 };
  const text = (id: string, name: string, value: string, size: number, tall: { size: number; y: number }, x: number, y: number, weight: number, color: Color, extra: Partial<Layer> = {}): Layer => ({
    id, name, type: 'text', parent: 'fit', transform: at(x, isTall(value) ? tall.y : y),
    ...extra,
    text: { text: value, font, weight, size: isTall(value) ? tall.size : size, fill: color, justify: 'left', ...extra.text },
  });

  const roleIn = d.role.from / FPS;
  const above = d.role.top - d.role.at[1];
  const layers: Layer[] = [
    text('name', 'Name', words.name, NAME_SIZE, tallName, d.nameAt[0], d.nameAt[1], 700, c.name, { matte: { layer: 'plate2', mode: 'alpha' } }),
    text('role', 'Role', words.role, ROLE_SIZE, tallRole, d.role.at[0], d.role.at[1], 600, c.role, {
      in: roleIn, out: duration - roleIn,
      ...(d.role.onPlate ? { matte: { layer: 'plate2', mode: 'alpha' as const } } : {}),
      // Slides out from under an edge; the edge gives way as it settles, so no high letter stays cut.
      masks: [{ name: 'Slides out', path: move(d.role.from, SLIDE, rect(-200, above, 8000, 200), rect(-200, above - 16, 8000, 200), SETTLE) }],
      text: { text: words.role, animators: [{ name: 'Slide', props: { position: move(d.role.from, SLIDE, [0, -DROP], [0, 0], SETTLE) }, selectors: [{ type: 'range' }] }] },
    }),
    ...(d.tag
      ? [
          text('tag', 'Tag', words.tag, TAG_SIZE, tallTag, d.tag.at[0], d.tag.at[1], 600, c.tag ?? INK, { matte: { layer: 'tagRibbon', mode: 'alpha' } }),
          strip('tagRibbon', 'Tag ribbon', 'tag', d.tag.at[0] + d.tag.past, d.tag.from, -206.4, TAG, 1, c.extra ?? YELLOW, { showMatte: true }),
        ]
      : []),
    ...(d.band ? [slab('band', 'Stripe', d.band.from, 0, -21.4, 60, c.extra ?? YELLOW)] : []),
    slab('plate2', 'Plate', d.plate2, 7.5, -(d.inset ?? 0), d.high - 2 * (d.inset ?? 0), c.plate, { showMatte: true }),
    ...(d.ribbon ? [strip('ribbon', d.ribbon.corner ? 'Ribbon' : 'Role plate', 'role', d.role.at[0] + d.ribbon.past, d.ribbon.from, 40, RIBBON, d.ribbon.corner ? -1 : 0, c.extra ?? YELLOW)] : []),
    text('cut', 'Name, cut out', words.name, NAME_SIZE, tallName, d.nameAt[0], d.nameAt[1], 700, '#000000', {
      // Blurred letter by letter, not by an effect: an effect needs a graphics card to keep up.
      text: { text: { x: 'thisComp.layer("name").text.sourceText', v: words.name }, animators: [{ name: 'Soft', props: { blur: [3.6, 3.6] }, selectors: [{ type: 'range' }] }] },
    }),
    slab('plate1', 'First plate', d.plate1, 0, 0, d.high, c.line, { matte: { layer: 'cut', mode: 'alphaInv' } }),
    line('line3', 'Line, last', 8, c.line),
    line('line2', 'Line, flash', 5, c.plate),
    line('line', 'Line', 0, c.line),
    // A long name is made smaller, all of it, before it leaves the picture.
    { id: 'fit', name: 'Fits the picture', type: 'null', parent: 'place', transform: { position: [0, 0], scale: { x: `var room = (thisComp.width * 0.95 - thisComp.layer("place").position[0]) / (thisComp.layer("place").scale[0] / 100); var s = 100 * Math.min(1, room / (${whole})); [s, s]`, v: [100, 100] } } },
    {
      id: 'place', name: 'Place and size', type: 'null',
      transform: o.card
        ? { position: { x: `[(thisComp.width - ${o.card} * ${whole}) / 2, ${h / 2 + ((d.high - d.under) / 2 + (d.tag ? 26 : 0)) * o.card}]`, v: [w * 0.2, h * 0.6] }, scale: [o.card * 100, o.card * 100] }
        : { position: aspect >= 1 ? [Math.round(w * 0.1008 * 10) / 10, h * 0.9014 - d.under] : [w * 0.08, h * 0.78 - d.under], scale: [100, 100] },
    },
  ];

  const colour = (id: string, label: string, ...to: [string, string][]): CompControl => ({ id, label, kind: 'color', to: to.map(([layer, path]) => ({ layer, path })) });
  const wording = (id: 'name' | 'role' | 'tag', label: string, size: number, y: number, tall: { size: number; y: number }, ...also: string[]): CompControl => ({
    id, label, kind: 'text', to: [{ layer: id, path: 'text.text' }],
    tall: [id, ...also].flatMap((layer) => [{ layer, path: 'text.size', plain: size, tall: tall.size }, { layer, path: 'transform.position.1', plain: y, tall: tall.y }]),
  });
  const stripColour = 'shapes.2.color';
  const slabColour = inLean('0.items.1.color');
  const lineColour = inLean('2.color');
  const controls: CompControl[] = [
    wording('name', 'Name', NAME_SIZE, d.nameAt[1], tallName, 'cut'),
    wording('role', 'Role', ROLE_SIZE, d.role.at[1], tallRole),
    ...(d.tag ? [wording('tag', 'Tag', TAG_SIZE, d.tag.at[1], tallTag)] : []),
    { id: 'font', label: 'Font', kind: 'font', to: ['name', 'role', 'cut', ...(d.tag ? ['tag'] : [])].map((layer) => ({ layer, path: 'text.font' })) },
    { id: 'size', label: 'Size', kind: 'size', to: [{ layer: 'place', path: 'transform.scale' }], unit: 100 },
    colour('lineColor', 'Line and first plate', ['line', lineColour], ['line3', lineColour], ['plate1', slabColour]),
    colour('plateColor', 'Plate', ['plate2', slabColour], ['line2', lineColour]),
    colour('nameColor', 'Name', ['name', 'text.fill']),
    colour('roleColor', 'Role', ['role', 'text.fill']),
    ...(d.band ? [colour('extraColor', 'Stripe', ['band', slabColour])] : []),
    ...(d.ribbon ? [colour('extraColor', d.ribbon.corner ? 'Ribbon' : 'Role plate', ['ribbon', stripColour])] : []),
    ...(d.tag ? [colour('extraColor', 'Tag ribbon', ['tagRibbon', stripColour]), colour('tagColor', 'Tag', ['tag', 'text.fill'])] : []),
  ];
  return normalizeComp({ name: d.name, w, h, fps: 30, duration, fixedEnds: { in: ends, out: ends }, controls, layers })!;
};

/** One on the timeline at `at`: over the whole picture, standing low on the left. */
export const newLowerThirdItem = (d: Design, at: number, total: number, aspect = 16 / 9, o: Omit<LowerThirdOptions, 'aspect' | 'duration'> = {}): TextItem => {
  const base = newTextItem(at, total);
  const comp = buildLowerThird(d, { ...o, aspect, duration: 6 });
  const name = o.name ?? 'Name Surname';
  return { ...base, text: name, sub: name, comp, x: 0.5, y: 0.5, animIn: 'none', animOut: 'none', end: Math.max(base.start + 0.5, Math.min(total > base.start ? total : base.start + 6, base.start + 6)) };
};
