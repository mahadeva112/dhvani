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
    import('../services/comp/dynamics.ts'),
    import('../services/comp/unread.ts'),
  ]).then(
    ([presets, ops, lottie, model, effects, value, dynamics, unread]) => ({ presets, ops, lottie, model, effects, value, dynamics, unread }),
    (err) => {
      // The app brings its own Node; the zip runs on the one installed there, and an older one does not read .ts files.
      if (err?.code !== 'ERR_UNKNOWN_FILE_EXTENSION') throw err;
      throw new Error(`Motion comps need Node.js 22.18 or newer, and this is ${process.version}. Every other Dhvani tool works. Install a newer Node.js from https://nodejs.org and start the AI app again.`);
    }
  );

/**
 * What a layer can be besides flat words and shapes: read with
 * dhvani_app_comp_presets {part}, so the tools' own texts stay short. Every
 * setting is the engine's (services/comp/model.ts Layer); each example is a
 * whole comp that draws as it stands.
 */
export const COMP_PARTS = {
  solid3D: {
    what: 'Solid letters and shapes, lit, made of a material. Give a text, shape or solid layer threeD: true and extrusion.',
    settings: {
      extrusion: 'depth in px (0-4096; about a quarter of the letters\' size looks solid)',
      bevel: 'width of the cut edge in px (0-64)', bevelStyle: 'soft | round | chamfer', sideColor: 'colour of the sides (the face\'s own when left out)',
      surface: 'plain | brushed | wood | marble | stone | glass | glitter; the face\'s colour is the text\'s fill', surfaceScale: 'size of its pattern in % (100)',
      metallic: '0-100', roughness: '0-100 (35)', reflection: '0-100', gloss: '0-100',
      lighting: 'main light, 0-100: 0 is flat, 70-85 shows the depth', lightType: 'directional | point | spot', lightPosition: '[x, y, z] in comp px, z minus is towards the viewer', spotAngle: 'degrees (45)', lightColor: '#rrggbb',
      fillLight: 'second light, 0-100', fillColor: '#rrggbb', fillPosition: '[x, y, z]', rimLight: 'light round the edges, 0-100', rimColor: '#rrggbb',
      castShadow: 'shadow on the 3D layers behind it, 0-100', floorShadow: 'its shadow on a floor under it, 0-100', floorReflection: 'its mirror picture there, 0-100',
    },
    note: 'Turn it with transform.rotationX and rotationY, keyed. The 3D presets (gold-floor, marble-title, glass-title, steel-sweep…) are quicker to start from.',
    example: {
      w: 1920, h: 1080, fps: 30, duration: 4,
      layers: [{
        id: 'title', type: 'text', threeD: true, extrusion: 60, bevel: 5, bevelStyle: 'round', surface: 'marble', lighting: 80, gloss: 50, roughness: 20, rimLight: 40, floorShadow: 60, floorReflection: 20,
        text: { text: 'TITLE', size: 240, weight: 800, fill: '#f3f0ea', justify: 'center' },
        transform: { rotationY: { k: [{ t: 0, v: 50, e: 'outCubic' }, { t: 1.6, v: -15 }] }, opacity: { k: [{ t: 0, v: 0 }, { t: 0.4, v: 100 }] } },
      }],
    },
  },
  particles: {
    what: 'Fire, smoke, water, sparks, confetti, dots or any small text, streaming from a point: a layer of type shape with particles. It comes out at the layer\'s transform.position; key that to move it.',
    settings: {
      shape: 'fire | smoke | water | sparks | confetti | circle', text: 'letters or an emoji instead of the shape', colors: '["#rrggbb", …] for confetti, circle and text',
      rate: 'born each second (85; 1000 at most)', life: 'seconds each lives (3)', size: 'px (18)', speed: 'px a second upwards (600)', spread: 'how far to the sides in % (100)',
      gravity: 'px/s² down (800; minus rises)', wind: 'px/s² to the right', drag: '0-50', turbulence: 'px of wandering', floor: 'px under the point where they land (450)', bounce: '% (55)',
    },
    note: 'presets has settings that look right for each kind: start from those. Fire and sparks look best with blend add.',
    example: {
      w: 1920, h: 1080, fps: 30, duration: 4,
      layers: [{ id: 'sparks', type: 'shape', blend: 'add', transform: { position: [960, 800] }, particles: { shape: 'sparks', speed: 760, gravity: 900, rate: 145, life: 1.5, size: 5, spread: 88, bounce: 42 } }],
    },
  },
  bend: {
    what: 'Bends or pins any layer\'s picture, in comp px: a puppet pin pulls the place round a point, corners fit it onto a screen or a wall.',
    settings: {
      'pin.joints': '[{point: [x, y], offset: [dx, dy] (keyed to move), radius}] puppet pins, 6 at most', 'pin.tl / tr / br / bl': 'where the picture\'s four corners go ([0,0], [w,0], [w,h], [0,h])',
      'pin.point / offset / radius': 'one soft pull: its centre, how far, how wide (200)', 'pin.grid': 'nine [dx, dy], three rows of three: a mesh warp',
    },
    example: {
      w: 1920, h: 1080, fps: 30, duration: 3,
      layers: [{
        id: 'word', type: 'text', text: { text: 'BEND', size: 300, weight: 800, fill: '#ffffff', justify: 'center' }, transform: { position: [960, 640] },
        pin: { joints: [{ point: [960, 540], offset: { k: [{ t: 0, v: [0, 0], e: 'easeInOut' }, { t: 0.7, v: [0, -140], e: 'easeInOut' }, { t: 1.4, v: [0, 0] }] }, radius: 420 }] },
      }],
    },
  },
  camera: {
    what: 'A camera over the threeD layers: a layer of type camera.',
    settings: {
      'camera.orbit / elevation': 'degrees round and over what it looks at', 'camera.dolly': 'px nearer', 'camera.poi': '[x, y, z] it looks at (the middle)', 'camera.zoom': 'px (w × 1.389)',
      'camera.dof': 'true: what is out of focus blurs', 'camera.focus': 'px from the camera that is sharp', 'camera.aperture': 'how much blurs (30)',
    },
    example: {
      w: 1920, h: 1080, fps: 30, duration: 4,
      layers: [
        { id: 'cam', type: 'camera', camera: { orbit: { k: [{ t: 0, v: -25, e: 'easeInOut' }, { t: 4, v: 25 }] }, dof: true, focus: 2667, aperture: 40 } },
        { id: 'front', type: 'text', threeD: true, text: { text: 'NEAR', size: 200, weight: 800, fill: '#ffffff', justify: 'center' }, transform: { position: [960, 540, 0] } },
        { id: 'back', type: 'text', threeD: true, text: { text: 'FAR', size: 300, weight: 800, fill: '#7aa2ff', justify: 'center' }, transform: { position: [960, 420, 900] } },
      ],
    },
  },
  code: {
    what: 'JavaScript for a property, when an expression is not enough (loops, arrays, a sum over many): {x: "js: … return value"}. It runs shut off from everything, for every frame, so keep it short.',
    settings: { 'given': 'time, value, velocity, index, inPoint, outPoint, and textIndex and textTotal in a selector', 'length': '12000 characters at most' },
    example: {
      w: 1920, h: 1080, fps: 30, duration: 4,
      layers: [{
        id: 'ball', type: 'shape', shapes: [{ ty: 'ellipse', size: [80, 80] }, { ty: 'fill', color: '#ffcf49' }],
        transform: { position: { x: 'js: let y = 0; for (let n = 1; n < 6; n++) y += Math.sin(time * n * 2) / n; return [960 + time * 100, 540 + y * 160]', v: [960, 540] } },
      }],
    },
  },
};
/** The parts in one line each, for the tools that make and change comps. */
const PARTS_LINE =
  'More than this is drawn too, and read with dhvani_app_comp_presets {part}: solid3D (solid lit letters of gold, glass, marble, wood…), particles (fire, smoke, water, sparks, confetti), ' +
  'bend (puppet pins, corner pin, mesh), camera (orbit, depth of field), code (JavaScript for a property). ';

const COMP_HELP =
  'A comp is JSON: {w, h, fps, duration, loop?, bg?, layers: [...]}, layers top first; w and h in the picture\'s own shape (1080×1920 for 9:16), or it comes out small. A layer: {id, name?, type: text|shape|solid|image|null|precomp|camera|adjustment, ' +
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
  'Paths are {v: [[x,y]…], i: [[dx,dy]…], o: [[dx,dy]…], c: closed}. Colours "#rrggbb" or "#rrggbbaa". ' +
  PARTS_LINE +
  'What the engine does not know is left out and named in ignored. Look at it with dhvani_app_frames after each change.';

/** An answer that also names what the engine left out. */
const withIgnored = (answer, ignored) => (ignored.length ? { ...answer, ignored: [...(answer?.ignored ?? []), ...new Set(ignored)] } : answer);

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
        'flooded, hangman, interlock, outline, peakUp, radiate, repeat, rolling, shuffle, sliced, springy, uncover —, 3D titles in gold, glass, marble, wood and more), the effects with their settings, the named eases, and the parts. ' +
        'preview: a preset id gives that preset\'s whole comp for these words, to read or change before adding. part: how to use one part, with every setting and an example that draws as it stands. Free.',
      inputSchema: { preview: z.string().optional(), text: z.string().optional(), part: z.enum(Object.keys(COMP_PARTS)).optional().describe('solid3D: solid lit letters. particles: fire, smoke, water, sparks, confetti. bend: puppet pins, corner pin, mesh. camera: orbit, depth of field. code: JavaScript for a property.') },
      annotations: FREE,
    },
    tool(async ({ preview, text: words, part }) => {
      const e = await engine();
      if (part) return text({ part, ...COMP_PARTS[part], ...(part === 'particles' && { presets: Object.fromEntries(e.unread.PARTICLE_SHAPES.map((k) => [k, e.dynamics.emitterPreset(k)])) }) });
      if (preview) {
        const c = e.presets.buildPreset(preview, { text: words ?? 'TEXT' });
        if (!c) throw new Error(`No preset ${preview}.`);
        return text({ preset: preview, comp: c, outline: e.ops.describeComp(c) });
      }
      return text({
        presets: e.presets.COMP_PRESETS.map((p) => ({ id: p.id, name: p.name, group: p.group, description: p.description })),
        effects: e.effects.EFFECT_PARAMS,
        eases: Object.keys(e.value.EASES),
        parts: Object.fromEntries(Object.entries(COMP_PARTS).map(([k, p]) => [k, p.what])),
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
          .object({ font: z.string().optional(), weight: z.number().optional(), size: z.number().optional(), color: z.string().optional(), accent: z.string().optional(), duration: z.number().optional(), fadeOut: z.boolean().optional(), w: z.number().min(16).max(8192).optional(), h: z.number().min(16).max(8192).optional() })
          .optional()
          .describe('For a preset: font, weight, size (comp pixels on 1920×1080, 140 default), colour, accent (boxes, lines), duration (s), fadeOut, w and h (the comp\'s size: 1080 and 1920 for a 9:16 picture; 1920×1080 when left out).'),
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
      let ignored = [];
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
        ignored = e.unread.unreadIn(comp);
      } else throw new Error('Give preset (with text), comp or lottiePath.');
      const look = { comp: c, animIn: 'none', animOut: 'none', ...(scale ? { keys: { scale: [{ t: 0, v: scale }] } } : {}) };
      const made = await inApp('add_text', {
        projectId: pid,
        text: ' ',
        start,
        end: end ?? start + c.duration,
        x: x ?? 0.5,
        y: y ?? 0.5,
        look,
      });
      return text(withIgnored(made, ignored));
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
      const ignored = comp ? e.unread.unreadIn(comp) : [];
      const next = comp ? e.model.normalizeComp(comp) : e.ops.applyOps(item.comp, ops, ignored);
      if (!next) throw new Error('comp is not a comp: it needs layers.');
      const res = await inApp('edit_text', { projectId: pid, textId, change: { comp: next } });
      return text(withIgnored({ textId, changed: true, outline: e.ops.describeComp(next), ...(res?.ignored?.length ? { ignored: res.ignored } : {}) }, ignored));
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
