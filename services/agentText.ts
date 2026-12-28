/*
 * Texts on the picture for AI apps (the MCP tools dhvani_app_text_options,
 * dhvani_app_add_text and dhvani_app_edit_text): what can be chosen, a new
 * text from a template, a title or a behind-the-person preset, and a change
 * to a text that is already there. Everything goes through
 * normalizeTextItems, so an AI can never save a text the app could not draw.
 */

import {
  BEHIND_PRESETS,
  TEXT_EFFECTS,
  TEXT_INS,
  TEXT_LOOPS,
  TEXT_OUTS,
  TEXT_TITLES,
  newBehindItem,
  newTextItem,
  newTitleItem,
  motionIdsOf,
  normalizeTextItems,
  withMotion,
  type TextItem,
} from './textOverlay.ts';
import { DECO_KINDS } from './textDeco.ts';
import { PRESETS, presetById } from './motion/presets.ts';
import { BUILD_PROPS, normalizeBuild } from './motion/build.ts';
import { captionBuild, normalizeCaptionStyle, OWN_MOTION, withCaptionBuild, withCaptionMotion, type CaptionStyle } from './captionStyle.ts';
import { iconDeco, normalizeIcon, type TextIcon } from './iconItem.ts';
import { findIcons, libraryIcon, type LibraryIcon } from './iconLibrary.ts';
import { TEMPLATES, templateText } from './motion/templateText.ts';
import { CLEAN_LOWER_THIRDS, lowerThirdById, newLowerThirdItem } from './comp/lowerThirds.ts';
import { withControl } from './comp/controls.ts';
import { KINETIC_STYLES } from './kineticText.ts';
import { FONT_KINDS, faceFor } from './fontKinds.ts';

/** The lists dhvani_app_text_options can give. */
export const TEXT_OPTION_LISTS = ['effects', 'animIn', 'animOut', 'loops', 'titles', 'templates', 'motionPresets', 'behindPresets', 'decorations', 'kineticStyles', 'fontKinds', 'buildLayers'] as const;
export type TextOptionList = (typeof TEXT_OPTION_LISTS)[number];

const matches = (search: string | undefined, ...fields: (string | undefined)[]) => {
  if (!search?.trim()) return true;
  const q = search.trim().toLowerCase();
  return fields.some((f) => f?.toLowerCase().includes(q));
};

/** One list, or a count of every list when `list` is left out (181 templates are too many to send unasked). */
export const textOptions = (list?: string, search?: string) => {
  const all: Record<TextOptionList, () => Record<string, unknown>[]> = {
    effects: () => TEXT_EFFECTS.map(({ id, label, color, accent }) => ({ id, label, color, accent })),
    animIn: () => TEXT_INS.map(({ id, label, family, by }) => ({ id, label, family, ...(by ? { by } : {}) })),
    animOut: () => TEXT_OUTS.map(({ id, label, family, by }) => ({ id, label, family, ...(by ? { by } : {}) })),
    loops: () => TEXT_LOOPS.map(({ id, label }) => ({ id, label })),
    titles: () => [...TEXT_TITLES.map(({ id, label, group }) => ({ id, label, group })), ...CLEAN_LOWER_THIRDS.map(({ id, name, desc }) => ({ id, label: name, group: 'Lower thirds', desc }))],
    templates: () => TEMPLATES.map(({ id, name, group, level, desc, text }) => ({ id, name, group, level, desc, sample: text })),
    motionPresets: () => PRESETS.map(({ id, name, family, desc }) => ({ id, name, family, desc })),
    // What a layer of an own animation (build) may move, and its curves.
    buildLayers: () => BUILD_PROPS.map(({ id, label, hint, rest, unit }) => ({ id, label, hint, rest, unit: unit === '°' ? 'degrees' : id === 'x' || id === 'y' || id === 'z' || id === 'blur' ? 'letter heights' : 'share (1 = 100 %)' })),
    behindPresets: () => BEHIND_PRESETS.map(({ id, label, text, effect, animIn }) => ({ id, label, sample: text, effect, animIn })),
    decorations: () => DECO_KINDS.map(({ id, label, hint }) => ({ id, label, hint })),
    kineticStyles: () => KINETIC_STYLES.map(({ id, label, hint }) => ({ id, label, hint })),
    // Each kind of face, and the font it is drawn in on this computer for Latin, Hindi and Bangla words.
    fontKinds: () =>
      FONT_KINDS.map(({ id, label, hint }) => ({
        id,
        label,
        hint,
        latin: faceFor(id, 'Aa'),
        hindi: faceFor(id, 'हिन्दी'),
        bangla: faceFor(id, 'বাংলা'),
      })),
  };
  if (!list) {
    return {
      lists: Object.fromEntries(TEXT_OPTION_LISTS.map((k) => [k, all[k]().length])),
      note: 'Ask again with list (and search) to see one. templates are ready-made supers; motionPresets are MotionCaption animations (a text\'s preset, a caption style\'s motion).',
    };
  }
  if (!(TEXT_OPTION_LISTS as readonly string[]).includes(list)) throw new Error(`No list ${list}. Lists: ${TEXT_OPTION_LISTS.join(', ')}.`);
  const items = all[list as TextOptionList]().filter((it) => matches(search, ...Object.values(it).map((v) => (typeof v === 'string' ? v : undefined))));
  return { list, count: items.length, items };
};

/**
 * A change whose `icon` is only asked for ("phone", or {name, look}) with the
 * icon itself in its place; `icons` is the library. Null takes an icon off.
 */
export const withAgentIcon = (change: Record<string, unknown>, icons: LibraryIcon[]): Record<string, unknown> => {
  const next = { ...change };
  if (change.icon !== undefined && change.icon !== null) {
    const icon = agentIcon(change.icon, icons);
    next.icon = icon;
    // An icon's words are only its name on the timeline: another icon, another name.
    if (change.text === undefined) next.text = icon.name;
  }
  // An icon beside the words: a shape of the look asked for by the icon's name.
  const shade = change.shade as { deco?: unknown } | null | undefined;
  if (shade && Array.isArray(shade.deco))
    next.shade = {
      ...shade,
      deco: shade.deco.map((d) => {
        if (!d || typeof d !== 'object' || !(d as { icon?: unknown }).icon) return d;
        const { icon: asked, kind: _kind, ...own } = d as Record<string, unknown>;
        const made = iconDeco(agentIcon(asked, icons), typeof own.color === 'string' ? own.color : '#ffffff', own.side === 'right' || own.side === 'above' || own.side === 'below' || own.side === 'over' ? own.side : 'left');
        // A size of its own thickens the lines with it.
        const size = typeof own.size === 'number' ? own.size : made.size!;
        return { ...made, ...(made.line ? { line: (made.line * size) / made.size! } : {}), ...own };
      }),
    };
  return next;
};
/** Does a change ask for an icon by name (itself, or beside its words)? Then the library is read first. */
export const asksForIcon = (change: Record<string, unknown>): boolean => {
  const deco = (change.shade as { deco?: unknown } | null | undefined)?.deco;
  return Boolean(change.icon) || (Array.isArray(deco) && deco.some((d) => Boolean((d as { icon?: unknown } | null)?.icon)));
};
const agentIcon = (asked: unknown, icons: LibraryIcon[]): TextIcon => {
  const o = typeof asked === 'string' ? { name: asked } : (asked as { name?: unknown; id?: unknown; look?: unknown; line?: unknown; solid?: unknown; stroke?: unknown });
  if ('line' in o || 'solid' in o) {
    const own = normalizeIcon(o);
    if (!own) throw new Error('That icon has no path data to draw.');
    return own;
  }
  const name = String(('id' in o ? o.id : undefined) ?? o.name ?? '').trim();
  const look = 'look' in o && o.look === 'filled' ? 'filled' : 'line';
  const found = icons.find((i) => i.id === name.toLowerCase()) ?? findIcons(icons, name, look)[0] ?? findIcons(icons, name)[0];
  if (!name || !found) throw new Error(`No icon ${name || 'was named'}. Look for one: dhvani_app_text_options list "icons" with search.`);
  return { ...libraryIcon(found, look), ...('stroke' in o && typeof o.stroke === 'number' ? { stroke: o.stroke } : {}) };
};
/**
 * The captions' look with an AI app's `patch` over it. An animation made of
 * layers joins the ones on already (a way out keeps the way in), as in the
 * Library; motionBuild sets in, loop and out apart, null takes one off.
 */
export const changeCaptionStyle = (style: CaptionStyle, patch: Record<string, unknown>): CaptionStyle => {
  const { motion, motionBuild, ...rest } = patch;
  let next = normalizeCaptionStyle({ ...style, ...(rest as Partial<CaptionStyle>) });
  if (typeof motion === 'string' && motion !== OWN_MOTION) next = normalizeCaptionStyle(withCaptionMotion(next, motion));
  if (motionBuild === null) next = withCaptionBuild(next, undefined);
  else if (motionBuild && typeof motionBuild === 'object') {
    const build: Record<string, unknown> = { ...captionBuild(next) };
    for (const [part, anim] of Object.entries(motionBuild)) {
      if (anim === null) delete build[part];
      else build[part] = anim;
    }
    next = withCaptionBuild(next, normalizeBuild(build));
  }
  return next;
};

/** The icons a search finds, for an AI app (5,654 are too many to send unasked). */
export const iconOptions = (icons: LibraryIcon[], search?: string) => {
  const found = findIcons(icons, search ?? '');
  return { list: 'icons', count: found.length, items: found.slice(0, 60).map((i) => ({ id: i.id, name: i.name, kind: i.kind, filled: Boolean(i.filled) })), ...(found.length > 60 ? { note: 'The nearest 60. Search with other words for more.' } : {}) };
};

/** What a text's change may set: everything the Inspector sets, but not its id, the Screen page's cover or a copy's lane. */
const CHANGEABLE = [
  'text', 'sub', 'title', 'start', 'end', 'x', 'y', 'size', 'font', 'bold', 'color', 'accent', 'effect',
  'animIn', 'animOut', 'loop', 'animSeconds', 'outSeconds', 'loopSpeed', 'behind', 'edge', 'grow',
  'preset', 'tune', 'build', 'words', 'shade', 'rotation', 'frame', 'swaps', 'keys', 'lottie', 'comp', 'icon', 'scriptFont',
] as const;

/**
 * A text with `change` laid over it. `shade` and `tune` are merged key by key
 * (the Inspector's way), so a change to the stroke keeps the box; `words`,
 * and the shade's deco, backdrop and picture, are replaced whole. `preset: ''`
 * (or null) takes the MotionCaption animation off, for animIn/animOut/loop.
 * Returns the text and the keys that were given a value the app does not take.
 */
export const changeText = (item: TextItem, change: Record<string, unknown>): { item: TextItem; ignored: string[] } => {
  const unknown = Object.keys(change).filter((k) => !(CHANGEABLE as readonly string[]).includes(k));
  if (unknown.length) throw new Error(`A text cannot change ${unknown.join(', ')}. It can change: ${CHANGEABLE.join(', ')}.`);
  const next: Record<string, unknown> = { ...item };
  for (const [k, v] of Object.entries(change)) {
    if (k === 'shade' || k === 'tune') {
      if (v === null) delete next[k];
      else if (v && typeof v === 'object') next[k] = { ...((item as unknown as Record<string, Record<string, unknown> | undefined>)[k] ?? {}), ...(v as Record<string, unknown>) };
    } else if (k === 'build' && v && typeof v === 'object') {
      // A way in, a movement and a way out are set apart: only the ones given change, null takes one off.
      const build: Record<string, unknown> = { ...(next.build as object | undefined) };
      for (const [part, anim] of Object.entries(v)) {
        if (anim === null) delete build[part];
        else build[part] = anim;
      }
      next.build = build;
    } else if (k === 'preset' && (v === null || v === '')) delete next.preset;
    else if (k === 'preset' && typeof v === 'string' && presetById(v)) {
      const { preset, tune, build } = withMotion(next as unknown as TextItem, presetById(v)!.id);
      Object.assign(next, { preset, tune: preset ? next.tune : tune, build });
    }
    else if (v === null) delete next[k];
    else next[k] = v;
  }
  // An In, Loop or Out named by hand takes the place of an own animation there.
  for (const [field, part] of [['animIn', 'in'], ['loop', 'loop'], ['animOut', 'out']] as const)
    if (typeof change[field] === 'string' && !(change.build as Record<string, unknown> | undefined)?.[part] && next.build) {
      const { [part]: _was, ...rest } = next.build as Record<string, unknown>;
      next.build = rest;
    }
  // A motion title with settings of its own (a Clean lower third) holds its words in its layers: text is its name, sub its role.
  if (item.comp?.controls && change.comp === undefined) {
    let comp = item.comp;
    if (typeof change.text === 'string') comp = withControl(comp, 'name', change.text);
    if (typeof change.sub === 'string') comp = withControl(comp, 'role', change.sub);
    next.comp = comp;
  }
  // A whole new length when only the start moves: it keeps its length.
  if (typeof change.start === 'number' && change.end === undefined) next.end = (change.start as number) + (item.end - item.start);
  const [clean] = normalizeTextItems([next]);
  if (!clean) throw new Error('That change leaves no text the app can draw.');
  const ignored = Object.entries(change)
    .filter(([k, v]) => {
      if (v === null || v === '' || typeof v === 'object') return false;
      // A ready animation made of layers is opened into the text's own.
      if (k === 'preset' && motionIdsOf(clean).includes(v as string)) return false;
      const got = (clean as unknown as Record<string, unknown>)[k];
      return typeof v === 'string' ? got !== v && got !== v.toLowerCase() : typeof v === 'boolean' ? got !== v : false;
    })
    .map(([k]) => k);
  return { item: clean, ignored };
};

/** The picture's width ÷ height for a frame ratio ('source' and unset: 16:9). */
export const aspectOfRatio = (ratio: string | undefined) => {
  const m = /^(\d+):(\d+)$/.exec(ratio ?? '');
  return m ? Number(m[1]) / Number(m[2]) : 16 / 9;
};

/**
 * A new text at `start`: from a template (MotionCaption's ready supers), a
 * title, a behind-the-person preset, or plain. A template's word looks are
 * worked out on the words given, so its name and role keep their colours.
 */
export const newAgentText = (
  args: { text?: string; sub?: string; start: number; template?: string; preset?: string; behindPreset?: string },
  total: number,
  aspect: number
): TextItem => {
  const { start } = args;
  if ([args.template, args.preset, args.behindPreset].filter(Boolean).length > 1) throw new Error('Give one of template, preset (a title) or behindPreset, not several.');
  if (args.template) {
    const tpl = TEMPLATES.find((t) => t.id === args.template || t.name.toLowerCase() === args.template!.toLowerCase());
    if (!tpl) throw new Error(`No template ${args.template}. dhvani_app_text_options with list "templates" lists them.`);
    const words = typeof args.text === 'string' && args.text.trim() ? (args.sub ? `${args.text}\n${args.sub}` : args.text) : tpl.text;
    return templateText({ ...tpl, text: words }, start, total, aspect);
  }
  if (args.behindPreset) {
    const def = BEHIND_PRESETS.find((p) => p.id === args.behindPreset || p.label.toLowerCase() === args.behindPreset!.toLowerCase());
    if (!def) throw new Error(`No behind preset ${args.behindPreset}. Presets: ${BEHIND_PRESETS.map((p) => p.id).join(', ')}.`);
    return { ...newBehindItem(def, start, total), ...(typeof args.text === 'string' ? { text: args.text } : {}) };
  }
  if (args.preset) {
    const clean = lowerThirdById(args.preset);
    // Its name and role; a role or a tag not given is not there, its ribbon neither.
    if (clean) return newLowerThirdItem(clean, start, total, aspect, { name: args.text ?? '', role: args.sub ?? '', tag: '' });
    const title = TEXT_TITLES.find((t) => t.id === args.preset || t.label.toLowerCase() === args.preset!.toLowerCase());
    if (!title) throw new Error(`No text preset ${args.preset}. Presets: ${[...TEXT_TITLES, ...CLEAN_LOWER_THIRDS].map((t) => t.id).join(', ')}.`);
    // A preset's sample second line ("What you do") never stays: only the one given.
    return { ...newTitleItem(title, start, total), ...(typeof args.text === 'string' ? { text: args.text } : {}), sub: typeof args.sub === 'string' ? args.sub : '' };
  }
  return { ...newTextItem(start, total), ...(typeof args.text === 'string' ? { text: args.text } : {}), ...(typeof args.sub === 'string' ? { sub: args.sub } : {}) };
};
