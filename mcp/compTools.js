/*
 * Motion comps for AI apps: After Effects-style animation inside the open
 * Dhvani window. A comp rides on a text (its `comp`), so adding, changing and
 * removing one is the same undoable step as any text. The engine and its
 * presets are the app's own (services/comp/), read here as they are.
 */

import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const engine = () =>
  Promise.all([
    import('../services/comp/presets.ts'),
    import('../services/comp/ops.ts'),
    import('../services/comp/lottie.ts'),
    import('../services/comp/model.ts'),
    import('../services/comp/effects.ts'),
    import('../services/comp/value.ts'),
  ]).then(([presets, ops, lottie, model, effects, value]) => ({ presets, ops, lottie, model, effects, value }));

const COMP_HELP =
  'A comp is JSON: {w, h, fps, duration, loop?, bg?, layers: [...]}, layers top first. A layer: {id, name?, type: text|shape|solid|image|null|precomp|camera|adjustment, ' +
  'in?, out? (comp seconds it shows), start? (its own time starts here), stretch?, parent? (layer id), hidden?, threeD?, motionBlur?, blend? (normal|multiply|screen|overlay|add|…), ' +
  'matte? {layer: id, mode: alpha|alphaInv|luma|lumaInv} (the matte layer is hidden), transform {anchor, position, scale (%), rotation, rotationX, rotationY, opacity (0-100), skew, skewAxis}, ' +
  'masks [{mode: add|subtract|intersect|difference|none, path, feather, opacity, expansion, inverted}], effects [{type, p: {…}}], text {text, font, weight, italic, size, fill, stroke, strokeWidth, ' +
  'tracking (1/1000 em), leading, justify: left|center|right, box? {w,h}, anchorGrouping: chars|words|lines|all, groupAlign [x%, y%], path? {mask index | path, first, perpendicular, reverse}, ' +
  'animators [{props: {position, anchor, scale, rotation, rotationX, rotationY, skew, opacity, fill, fillOpacity, stroke, strokeWidth, tracking, blur [x,y], characterOffset}, ' +
  'selectors [{type: range, basedOn: chars|charsNoSpaces|words|lines, start, end, offset (percent), amount, shape: square|rampUp|rampDown|triangle|round|smooth, easeHigh, easeLow, randomize, mode: add|subtract|intersect|min|max|difference} | ' +
  '{type: wiggly, maxAmount, minAmount, wigglesPerSecond, correlation} | {type: expression, amount: "expression with textIndex (from 1), textTotal → 0-100"}]}]}, ' +
  'shapes [{ty: group, items, transform} | rect {size, position, roundness} | ellipse | star {points, outerRadius, innerRadius} | path {path} | fill {color, opacity} | stroke {color, width, cap, join, dashes} | ' +
  'gfill|gstroke {kind, start, end, stops [[0,"#hex"],…]} | trim {start, end, offset, mode} | repeater {copies, offset, transform} | round {radius} | offset {amount} | merge {mode} | zigzag | pucker | wiggle | twist], ' +
  'solid {color, w, h}, image {src (data: URL), w, h}, precomp {comp: asset id, timeRemap?}, camera {zoom, poi, oneNode}. ' +
  'Any property is a value, keyed {k: [{t (seconds from the layer start), v, e?: linear|hold|easeIn|easeOut|easeInOut|easyEase|outBack|outExpo|inOutExpo|…|[x1,y1,x2,y2]}]} (e eases to the next key), ' +
  'or an expression {x: "…", v?, k?} (value, time, wiggle(f,a), loopOut("cycle"|"pingpong"|"offset"|"continue"), linear, ease, clamp, random, seedRandom, Math.*, thisComp.layer("name").position…; arrays add element by element). ' +
  'Paths are {v: [[x,y]…], i: [[dx,dy]…], o: [[dx,dy]…], c: closed}. Colours "#rrggbb" or "#rrggbbaa".';

export function registerCompTools(server, { tool, text, inApp, CHANGE, FREE }) {
  const projectId = z.string().optional().describe('Leave out for the open project.');

  const readComp = async (pid, textId) => {
    const got = await inApp('edit_text', { projectId: pid, textId, change: {} });
    const item = got?.text ?? got;
    if (!item?.comp) throw new Error(`Text ${textId} has no motion comp. dhvani_app_add_comp makes one.`);
    return item;
  };

  server.registerTool(
    'dhvani_app_comp_presets',
    {
      title: 'Motion comp presets and parts',
      description:
        'Lists the motion comp presets (ready After Effects-style animations for any words: the 20 essential text animations — accordion, bounce, boxed, clock, conveyor, elastic, expand, flicker, ' +
        'flooded, hangman, interlock, outline, peakUp, radiate, repeat, rolling, shuffle, sliced, springy, uncover — and more), the effects with their settings, and the named eases. ' +
        'preview: a preset id gives that preset\'s whole comp for these words, to read or change before adding. Free.',
      inputSchema: { preview: z.string().optional(), text: z.string().optional() },
      annotations: FREE,
    },
    tool(async ({ preview, text: words }) => {
      const e = await engine();
      if (preview) {
        const c = e.presets.buildPreset(preview, { text: words ?? 'TEXT' });
        if (!c) throw new Error(`No preset ${preview}.`);
        return text({ preset: preview, comp: c, outline: e.ops.describeComp(c) });
      }
      return text({
        presets: e.presets.COMP_PRESETS.map((p) => ({ id: p.id, name: p.name, group: p.group, description: p.description })),
        effects: e.effects.EFFECT_PARAMS,
        eases: Object.keys(e.value.EASES),
      });
    })
  );

  server.registerTool(
    'dhvani_app_add_comp',
    {
      title: 'Add a motion comp (After Effects-style animation)',
      description:
        'Puts a motion comp on the picture from start seconds: layers, keyframes, text animators, shapes, masks, mattes, 3D, effects and expressions, drawn in Video edit and the MP4. ' +
        'Start from one of: preset (an id from dhvani_app_comp_presets, with text and options), comp (a whole comp, see below) or lottiePath (an After Effects Bodymovin / LottieFiles .json, ' +
        'opened layer by layer so it can be changed). It is fitted to the picture with its middle at x, y (0-1) and grown by scale. end defaults to start + its duration. ' +
        'Returns the text that carries it (its id is the comp\'s id for dhvani_app_edit_comp). Free. ' +
        COMP_HELP,
      inputSchema: {
        projectId,
        start: z.number().min(0),
        end: z.number().optional(),
        preset: z.string().optional(),
        text: z.string().optional().describe('The words, for a preset.'),
        options: z
          .object({ font: z.string().optional(), weight: z.number().optional(), size: z.number().optional(), color: z.string().optional(), accent: z.string().optional(), duration: z.number().optional(), fadeOut: z.boolean().optional() })
          .optional()
          .describe('For a preset: font, weight, size (comp pixels on 1920×1080, 140 default), colour, accent (boxes, lines), duration (s), fadeOut.'),
        comp: z.record(z.string(), z.any()).optional(),
        lottiePath: z.string().optional(),
        x: z.number().min(0).max(1).optional(),
        y: z.number().min(0).max(1).optional(),
        scale: z.number().min(0.05).max(10).optional(),
      },
      annotations: CHANGE,
    },
    tool(async ({ projectId: pid, start, end, preset, text: words, options, comp, lottiePath, x, y, scale }) => {
      const e = await engine();
      let c = null;
      if (preset) {
        if (!words) throw new Error('A preset needs text: the words to animate.');
        c = e.presets.buildPreset(preset, { text: words, ...(options ?? {}) });
        if (!c) throw new Error(`No preset ${preset}. dhvani_app_comp_presets lists them.`);
      } else if (lottiePath) {
        c = e.lottie.lottieToComp(JSON.parse(fs.readFileSync(path.resolve(lottiePath), 'utf8')));
        if (!c) throw new Error(`${lottiePath} is not a Lottie animation.`);
      } else if (comp) {
        c = e.model.normalizeComp(comp);
        if (!c) throw new Error('comp is not a comp: it needs layers.');
      } else throw new Error('Give preset (with text), comp or lottiePath.');
      const look = { comp: c, animIn: 'none', animOut: 'none', ...(scale ? { keys: { scale: [{ t: 0, v: scale }] } } : {}) };
      return text(
        await inApp('add_text', {
          projectId: pid,
          text: ' ',
          start,
          end: end ?? start + c.duration,
          x: x ?? 0.5,
          y: y ?? 0.5,
          look,
        })
      );
    })
  );

  server.registerTool(
    'dhvani_app_edit_comp',
    {
      title: 'Change a motion comp',
      description:
        'Changes the motion comp a text carries (textId from dhvani_app_add_comp or dhvani_app_project_status), as one undo step. Without ops or comp: reads it (outline, and the whole comp with full: true). ' +
        'comp replaces it whole. ops change it a step at a time, in order: ' +
        'set {layer (id or name), path ("transform.position", "text.animators.0.props.tracking", "effects.1.p.blurriness", "shapes.0.items.1.color"…), value (null removes)}; ' +
        'key {layer, path, t (seconds from the layer start), v, e?} (adds or replaces a key; the property becomes keyed); unkey {layer, path, t}; ' +
        'expr {layer, path, x (an expression, or null to take it off)}; addLayer {layer: {type, …}, index? (0 = top)}; removeLayer {layer}; moveLayer {layer, index}; ' +
        'duplicate {layer, name?}; comp {set: {w, h, fps, duration, loop, bg, motionBlur, shutterAngle…}}; asset {id, comp | null} (a precomp). Free. ' +
        COMP_HELP,
      inputSchema: {
        projectId,
        textId: z.string(),
        ops: z.array(z.record(z.string(), z.any())).optional(),
        comp: z.record(z.string(), z.any()).optional(),
        full: z.boolean().optional(),
      },
      annotations: CHANGE,
    },
    tool(async ({ projectId: pid, textId, ops, comp, full }) => {
      const e = await engine();
      const item = await readComp(pid, textId);
      if (!ops && !comp) return text({ textId, start: item.start, end: item.end, outline: e.ops.describeComp(item.comp), ...(full ? { comp: item.comp } : {}) });
      const next = comp ? e.model.normalizeComp(comp) : e.ops.applyOps(item.comp, ops);
      if (!next) throw new Error('comp is not a comp: it needs layers.');
      const res = await inApp('edit_text', { projectId: pid, textId, change: { comp: next } });
      return text({ textId, changed: true, outline: e.ops.describeComp(next), ...(res?.ignored?.length ? { ignored: res.ignored } : {}) });
    })
  );

  server.registerTool(
    'dhvani_app_comp_lottie',
    {
      title: 'Save a motion comp as Lottie',
      description:
        'Writes the motion comp a text carries as a Lottie (.json, Bodymovin) file, for LottieFiles, a website or an app. Layers, keys, shapes, masks, mattes and precomps go; ' +
        'Dhvani effects and text animators that Lottie players do not draw are left out. Never writes over a file: a name in use gets a number. Returns the path. Free.',
      inputSchema: { projectId, textId: z.string(), filePath: z.string().describe('Absolute path of the .json to write.') },
      annotations: CHANGE,
    },
    tool(async ({ projectId: pid, textId, filePath }) => {
      const e = await engine();
      const item = await readComp(pid, textId);
      let out = path.resolve(filePath.endsWith('.json') ? filePath : `${filePath}.json`);
      for (let n = 2; fs.existsSync(out); n++) out = out.replace(/(?: \(\d+\))?\.json$/, ` (${n}).json`);
      fs.writeFileSync(out, JSON.stringify(e.lottie.compToLottie(item.comp)));
      return text({ path: out });
    })
  );
}
