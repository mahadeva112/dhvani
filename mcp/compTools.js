/*
 * Motion comps for AI apps: After Effects-style animation inside the open
 * Dhvani window. A comp rides on a text (its `comp`), so adding, changing and
 * removing one is the same undoable step as any text. The engine and its
 * presets are the app's own (services/comp/), read here as they are.
 */

import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { animationGuide } from './animationGuide.js';
import { withPictures } from './pictures.js';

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
    import('../services/comp/svg.ts'),
    import('../services/comp/shapeLibrary.ts'),
    import('../services/comp/controls.ts'),
  ]).then(
    ([presets, ops, lottie, model, effects, value, dynamics, unread, svg, shapes, controls]) => ({ presets, ops, lottie, model, effects, value, dynamics, unread, svg, shapes, controls }),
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
      surroundings: 'studio | stage | fire | moonlight | day | sunset | night: what is all round the letters. It lights them as real metal, paint, stone or glass, shows in what shines and softens shadow and mirror. Always give one to a new 3D title: without it they have the simple light of older titles',
      lighting: 'main light, 0-100: 0 is flat, 70-85 shows the depth', lightType: 'directional | point | spot', lightPosition: '[x, y, z] in comp px, z minus is towards the viewer', spotAngle: 'degrees (45)', lightColor: '#rrggbb',
      fillLight: 'second light, 0-100', fillColor: '#rrggbb', fillPosition: '[x, y, z]', rimLight: 'light round the edges, 0-100', rimColor: '#rrggbb',
      castShadow: 'shadow on the 3D layers behind it, 0-100', floorShadow: 'its shadow on a floor under it, 0-100', floorReflection: 'its mirror picture there, 0-100',
    },
    note: 'Turn it with transform.rotationX and rotationY, keyed. The 3D presets (gold-floor, marble-title, glass-title, steel-sweep…) are quicker to start from. For the look of a film: surroundings, metallic 90, roughness 15-25, motionBlur true while it moves, and the effect cinemaGlow {amount 45, size 90, threshold 60 (only what is brighter glows), streak 0-100 (a long line of light), color} last.',
    example: {
      w: 1920, h: 1080, fps: 30, duration: 4,
      layers: [{
        id: 'title', type: 'text', threeD: true, surroundings: 'studio', extrusion: 60, bevel: 5, bevelStyle: 'round', surface: 'marble', lighting: 80, gloss: 50, roughness: 20, rimLight: 40, floorShadow: 60, floorReflection: 20,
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
  model: {
    what: 'A 3D model from a .glb file (glTF: from Blender, Sketchfab, a product scan), turned, lit and animated: a layer of type model with model {file: absolute path of the .glb, or of a .gltf with its pictures inside}. Its longest side is size px; transform places it as any 3D layer. Draco, Meshopt and KTX2 packing are not opened; big pictures in it are made smaller.',
    settings: {
      'model.size': 'px on its longest side (about half the picture\'s height when left out)',
      'model.spin': 'turns by itself, degrees a second (0; 20-40 is a slow show)', 'model.surroundings': 'studio | stage | fire | moonlight | day | sunset | night: lights it all round and shows in what shines',
      'model.brightness': '% (100)', 'model.animation': 'one the file has, by name, or none (its first plays when left out; the outline lists them)', 'model.speed': '% of the animation\'s own pace (100)',
      lighting: 'main light, 0-100 (60)', lightPosition: '[x, y, z] in comp px, z minus is towards the viewer', lightColor: '#rrggbb', lightType: 'directional | point | spot',
      fillLight: 'second light, 0-100', fillColor: '#rrggbb', rimLight: 'light round the edges, 0-100', rimColor: '#rrggbb', floorShadow: 'its shadow on a floor under it, 0-100', floorReflection: 'its mirror picture there, 0-100',
    },
    note: 'Turn it with transform.rotationX and rotationY, keyed; a camera layer (part camera) moves round it. Text and shapes under it in the list lie behind it.',
    example: {
      w: 1920, h: 1080, fps: 30, duration: 5,
      layers: [{
        id: 'thing', type: 'model', model: { file: 'C:/models/robot.glb', size: 620, spin: 30, surroundings: 'studio' }, rimLight: 40, floorShadow: 50, floorReflection: 20,
        transform: { position: [960, 560, 0], rotationX: 8, scale: { k: [{ t: 0, v: [0, 0, 0], e: { spring: 2, strength: 40 } }, { t: 1.2, v: [100, 100, 100] }] } },
      }],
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
  path: {
    what: 'A curved way: a layer flies round a bend and turns to face the way it goes. Two keys or more on transform.position, bent by handles.',
    settings: {
      'key.o / key.i': '[dx, dy] in px from the key\'s own place: the handle its way leaves by, and the one it comes in by. In line with each other (o = -i) there is no corner',
      orient: 'true: the layer turns along its way; its own rotation comes on top', orientAngle: 'degrees round from that: 90 for a thing drawn pointing up, 0 for one pointing right',
      'position.even': 'true on the property ({k: […], even: true}): one speed curve, the first key\'s ease, from the first key to the last; the keys between only shape the way',
    },
    note: 'dhvani_app_edit_comp {op: "way", layer, way: "curved"} makes the handles for you: one smooth way through every key. Ease says how far along the way it is, so the pace stays even round a bend. Works on any place: camera.poi, a pin, an animator\'s position.',
    example: {
      w: 1920, h: 1080, fps: 30, duration: 4,
      layers: [{
        id: 'plane', type: 'shape', orient: true, motionBlur: true,
        shapes: [{ ty: 'path', path: { d: 'M90 0L-80 -66L-44 0L-80 66Z' } }, { ty: 'fill', color: '#ffcf6b' }],
        transform: { position: { even: true, k: [{ t: 0.2, v: [200, 820], o: [380, -40], e: 'easeInOut' }, { t: 1.8, v: [980, 300], i: [-320, 60], o: [300, -56] }, { t: 3.4, v: [1700, 640], i: [-40, -320] }] } },
      }],
    },
  },
  morph: {
    what: 'A shape that turns into another: keys on a shape item\'s path. The shapes need not have the same points.',
    settings: {
      path: '{shape: name, size: px of its longer side, at: [x, y] its middle} or {d: "an SVG path", size?, at?} or points {v, i, o, c}; in a key too',
      shape: 'circle | square | triangle | hexagon | star | heart | petal | drop | arrow | bubble | moon | bolt | cross',
      'key.turn': 'per cent round the outline the next shape begins: try 10-50 either way when the change twists',
    },
    note: 'Let each shape rest: two keys with the same shape, then the next. Key the fill colour at the same times. Masks and a text\'s path take the same.',
    example: {
      w: 1920, h: 1080, fps: 30, duration: 4,
      layers: [{
        id: 'shape', type: 'shape', transform: { position: [960, 540] },
        shapes: [
          { ty: 'path', path: { k: [{ t: 0.4, v: { shape: 'circle', size: 500 }, e: 'inOutCubic' }, { t: 1.3, v: { shape: 'star', size: 560 } }, { t: 2, v: { shape: 'star', size: 560 }, e: 'inOutCubic' }, { t: 2.9, v: { shape: 'heart', size: 520 } }] } },
          { ty: 'fill', color: { k: [{ t: 0.4, v: '#ffcf6b', e: 'inOutCubic' }, { t: 1.3, v: '#ff9d4d' }, { t: 2, v: '#ff9d4d', e: 'inOutCubic' }, { t: 2.9, v: '#ff6f86' }] } },
        ],
      }],
    },
  },
  sound: {
    what: 'Layers that move with the music or the voice, and layers that come in on a word that is said. They follow when the dub or the music moves. Read dhvani_app_comp_sound first for the words and beats there are.',
    settings: {
      moves: '{to: beat | music | voice, what: size | glow | move, amount: 0-100 (25), settle: seconds a beat takes to die away (0.35)}: size grows by amount %, move goes up by amount % of a quarter of the picture',
      cue: '{text: the word, as it is said; line?, word? (from dhvani_app_comp_sound, when the word is said more than once), lead?: seconds earlier, show?: true (a text layer\'s words are the word itself)}: the layer\'s in and all its keys go to that moment',
    },
    note: 'An expression has beat, music and voice, 0-100 now: {x: "[value[0], value[1] - voice]"}. Keep amount small: 10-30 for the beat, 5-15 on text. An answer names in missing each word that is not said and each sound that is not there.',
    example: {
      w: 1920, h: 1080, fps: 30, duration: 5,
      layers: [{ id: 'ring', type: 'shape', shapes: [{ ty: 'ellipse', size: [560, 560] }, { ty: 'stroke', color: '#ffb35c', width: 24 }], transform: { position: [960, 540] }, moves: { to: 'beat', what: 'size', amount: 20 } }],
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
  'model (a 3D model from a .glb file), bend (puppet pins, corner pin, mesh), camera (orbit, depth of field), path (a curved way, facing it), morph (one shape into another), sound (moves with the beat or the voice, comes in on a word), code (JavaScript for a property). ' +
  'An effect that is not among the engine\'s own can be made with dhvani_app_effects, and is then put on as {type: "custom", effect: its name, p: {…}}. ';

const COMP_HELP =
  'A comp is JSON: {w, h, fps, duration, loop?, bg?, layers: [...]}, layers top first; w and h in the picture\'s own shape (1080×1920 for 9:16), or it comes out small. A layer: {id, name?, type: text|shape|solid|image|model|null|precomp|camera|adjustment, ' +
  'in?, out? (comp seconds it shows), start? (its own time starts here), stretch?, parent? (layer id), hidden?, threeD?, motionBlur?, blend? (normal|multiply|screen|overlay|add|…), ' +
  'matte? {layer: id, mode: alpha|alphaInv|luma|lumaInv} (the matte layer is hidden), transform {anchor, position, scale (%), rotation, rotationX, rotationY, opacity (0-100), skew, skewAxis}, ' +
  'masks [{mode: add|subtract|intersect|difference|none, path, feather, opacity, expansion, inverted}], effects [{type, p: {…}}], text {text, font, weight, italic, size, fill, stroke, strokeWidth, ' +
  'tracking (1/1000 em), leading, justify: left|center|right, box? {w,h}, anchorGrouping: chars|words|lines|all, groupAlign [x%, y%], path? {mask index | path, first, perpendicular, reverse}, ' +
  'animators [{props: {position, anchor, scale, rotation, rotationX, rotationY, skew, opacity, fill, fillOpacity, stroke, strokeWidth, tracking, blur [x,y], characterOffset}, ' +
  'selectors [{type: range, basedOn: chars|charsNoSpaces|words|lines, start, end, offset (percent), amount, shape: square|rampUp|rampDown|triangle|round|smooth, easeHigh, easeLow, randomize, mode: add|subtract|intersect|min|max|difference} | ' +
  '{type: wiggly, maxAmount, minAmount, wigglesPerSecond, correlation} | {type: expression, amount: "expression with textIndex (from 1), textTotal → 0-100"}]}]}, ' +
  'shapes [{ty: group, items, transform} | rect {size, position, roundness} | ellipse | star {points, outerRadius, innerRadius} | path {path} | fill {color, opacity} | stroke {color, width, cap, join, dashes} | ' +
  'gfill|gstroke {kind, start, end, stops [[0,"#hex"],…]} | trim {start, end, offset, mode} | repeater {copies, offset, transform} | round {radius} | offset {amount} | merge {mode} | zigzag | pucker | wiggle | twist], ' +
  'solid {color, w, h}, image {file: absolute path of a picture, logo, GIF or short video, w?, h? (the most room it takes)} (an answer says "picture kept in the comp" in its place; hand that back as it is to keep it), model {file: absolute path of a .glb, size, spin, surroundings, animation…}, precomp {comp: asset id, timeRemap?}, camera {zoom, poi, oneNode}. ' +
  'Any property is a value, keyed {k: [{t (seconds from the layer start), v, e?: linear|hold|easeIn|easeOut|easeInOut|easyEase|outBack|outExpo|inOutExpo|…|[x1,y1,x2,y2]|spring|bounce|{spring: swings 1-12, strength 0-100}|{bounce: times, strength}}]} (e eases to the next key; a spring needs 0.8-1.5 s to play out), ' +
  'or an expression {x: "…", v?, k?} (value, time, wiggle(f,a), loopOut("cycle"|"pingpong"|"offset"|"continue"), linear, ease, clamp, random, seedRandom, Math.*, thisComp.layer("name").position…; arrays add element by element). ' +
  'Paths are {v: [[x,y]…], i: [[dx,dy]…], o: [[dx,dy]…], c: closed}, a shape by name {shape: "star", size, at?} or an SVG path {d: "M0 0…", size?, at?}. Colours "#rrggbb" or "#rrggbbaa". ' +
  PARTS_LINE +
  'What the engine does not know is left out and named in ignored. Look at it with dhvani_app_frames after each change.';

/** How an effect's code is written: read by the AI app before it writes one. */
export const EFFECT_HELP =
  'code is GLSL ES 3.00 with vec4 effect(vec2 uv) { … }: the colour at uv (0-1, from the top left), plain red, green, blue and alpha, not multiplied; alpha 0 is clear. It may have functions, consts and structs of its own. ' +
  'Given: pic(uv) the layer\'s picture (clear outside it), picEdge(uv) the same with its edges stretched outwards; time (seconds from the layer\'s start); size (the picture in comp px, so uv * size are px); ' +
  'noise(vec2 or vec3) and fbm(vec2 or vec3) smooth noise 0-1, rand(vec2) 0-1, hsv(vec3 hue sat value, each 0-1) to rgb, luma(rgb), spin(radians) a mat2. ' +
  'Loops only as for (int i = 0; i < 24; i++) { … } with whole numbers written out. No while, texture, uniform, out, gl_ or #define; 6000 characters. ' +
  'settings {name: {kind: number|color|point|switch, def, min?, max?, label?}}, 12 at most, are used in the code by their names: number a float, color "#rrggbb" a vec4, point [x, y] (0-1, as uv) a vec2, switch true or false a bool. ' +
  'Make what the user will want to change a setting: strength, colour, place, speed. At strength 0 return pic(uv) as it is.';

/** Motion's effects on the video itself, as the tools for V1 and for clips say it. */
export const VIDEO_EFFECT_HELP =
  'effects [{type, p: {…}}] (8 at most, one drawn on the other): Motion\'s own effects (cinemaGlow, glow, chromaticAberration, turbulentDisplace, mosaic, gaussianBlur, primaryGrade…; dhvani_app_comp_presets lists them with their settings) ' +
  'and made ones as {type: "custom", effect: its name, p} (dhvani_app_effects). Lengths are px of a picture 1080 on its short side; settings may be keyed {k: [{t, v, e}]}, t in seconds from the start. The list takes the place of the effects there were; null takes them off. ' +
  'Only the picture they are on is drawn on: for the whole frame with clips over V1, put them on those clips too. The MP4 takes longer with them.';

/** How a transition's code is written, told with the effects'. */
export const TRANSITION_HELP =
  'A transition of both pictures (one shot into the next: a page turning, a door, water, a shape opening) is made the same way with vec4 transition(vec2 uv) in place of effect: from(uv) the picture before the cut, to(uv) the one after (clear outside them), fromEdge(uv) and toEdge(uv) with their edges stretched outwards, progress 0 to 1, and time, size, noise, fbm, rand, hsv, luma, spin as above; pic is not there. ' +
  'At progress 0 return from(uv) and at 1 to(uv), exactly, or the cut jumps. The shot that is not playing is held still, so keep it to about a second. try and make show it at six moments. ' +
  'Put it on with dhvani_app_cut_effects {action: "set", at, transition: "its name", p} for a cut of V1, or dhvani_app_edit_video_timeline {insert: {id, transition: "made", made: "its name", p}} between two clips. ';

/** Every made effect named in `value` ({type: "custom", effect: its name}) given whole, as Dhvani keeps it. */
export const withMade = async (value, inApp) => {
  const kept = new Map();
  const visit = async (v) => {
    if (Array.isArray(v)) return Promise.all(v.map(visit));
    if (!v || typeof v !== 'object') return v;
    if (v.type === 'custom' && !v.made) {
      const name = typeof v.effect === 'string' ? v.effect.trim() : '';
      if (!name) throw new Error('A made effect is {type: "custom", effect: its name, p: {…}}; dhvani_app_effects lists them.');
      if (!kept.has(name)) kept.set(name, inApp('effects', { action: 'read', effect: name }));
      const made = await kept.get(name);
      const { effect: _name, ...rest } = v;
      return { ...rest, name: v.name ?? made.name, made };
    }
    return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await visit(x)])));
  };
  return visit(value);
};

/** An SVG file as a comp's layers, its parts and what was left out of it. */
const readSvg = (e, file, box) => {
  if (typeof file !== 'string' || !file.trim()) throw new Error('Give the absolute path of the .svg.');
  const full = path.resolve(file);
  if (!/\.svg$/i.test(full)) throw new Error(`${file} is not an .svg. Other pictures go in as an image layer: image: {file}.`);
  const name = path.basename(full).replace(/\.svg$/i, '');
  const drawing = e.svg.svgToLayers(fs.readFileSync(full, 'utf8'), { ...box, name: box.name ?? name, id: `svg${Date.now().toString(36)}` });
  if (!drawing) throw new Error(`${file} has nothing to draw in it.`);
  return { ...drawing, name };
};
/** {op: "svg"} as the steps that add its layers over what is there, lowest first. */
const svgSteps = (e, o, comp, left) => {
  const drawing = readSvg(e, o.file, { size: [Number(o.w) || comp.w * 0.6, Number(o.h) || comp.h * 0.6], at: [Number.isFinite(o.x) ? o.x : comp.w / 2, Number.isFinite(o.y) ? o.y : comp.h / 2], ...(o.name ? { name: String(o.name) } : {}) });
  left.push(...drawing.left.map((x) => `In ${drawing.name}: ${x}`));
  return [...drawing.layers].reverse().map((layer) => ({ op: 'addLayer', layer }));
};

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
        'Before you make an animation of your own, read guide: true once: the order of the work, what looks right, what goes wrong, and recipes that draw as they stand. ' +
        'Lists the motion comp presets (ready After Effects-style animations for any words: the 20 essential text animations — accordion, bounce, boxed, clock, conveyor, elastic, expand, flicker, ' +
        'flooded, hangman, interlock, outline, peakUp, radiate, repeat, rolling, shuffle, sliced, springy, uncover —, 3D titles in gold, glass, marble, wood and more), the effects with their settings, the named eases, and the parts. ' +
        'preview: a preset id gives that preset\'s whole comp for these words, to read or change before adding. part: how to use one part, with every setting and an example that draws as it stands. Free.',
      inputSchema: { guide: z.boolean().optional().describe('How to make an animation here: read it before the first one.'), preview: z.string().optional(), text: z.string().optional(), part: z.enum(Object.keys(COMP_PARTS)).optional().describe('solid3D: solid lit letters. particles: fire, smoke, water, sparks, confetti. model: a 3D model from a .glb file. bend: puppet pins, corner pin, mesh. camera: orbit, depth of field. path: a curved way, facing it. morph: one shape into another. sound: moves with the beat, the music or the voice, comes in on a word. code: JavaScript for a property.') },
      annotations: FREE,
    },
    tool(async ({ guide, preview, text: words, part }) => {
      if (guide) return text(animationGuide());
      const e = await engine();
      if (part) return text({ part, ...COMP_PARTS[part], ...(part === 'particles' && { presets: Object.fromEntries(e.unread.PARTICLE_SHAPES.map((k) => [k, e.dynamics.emitterPreset(k)])) }) });
      if (preview) {
        const c = e.presets.buildPreset(preview, { text: words ?? 'TEXT' });
        if (!c) throw new Error(`No preset ${preview}.`);
        return text({ preset: preview, comp: c, outline: e.ops.describeComp(c) });
      }
      return text({
        presets: e.presets.COMP_PRESETS.map((p) => ({ id: p.id, name: p.name, group: p.group, description: p.description })),
        // The made ones are the user's own: dhvani_app_effects lists them.
        effects: Object.fromEntries(Object.entries(e.effects.EFFECT_PARAMS).filter(([type]) => type !== 'custom')),
        eases: Object.keys(e.value.EASES),
        shapes: e.shapes.SHAPE_NAMES,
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
        'Start from one of: preset (an id from dhvani_app_comp_presets, with text and options), mine (one the user kept in My animations, with text and values), comp (a whole comp, see below) or lottiePath (an After Effects Bodymovin / LottieFiles .json, ' +
        'opened layer by layer so it can be changed) or svgPath (an SVG logo or drawing, .svg: every part of it a layer of its own that can be moved, recoloured and animated, under one null that carries them all). It is fitted to the picture with its middle at x, y (0-1) and grown by scale. end defaults to start + its duration. ' +
        'Returns the text that carries it (its id is the comp\'s id for dhvani_app_edit_comp). Free. ' +
        COMP_HELP,
      inputSchema: {
        projectId,
        start: z.number().min(0),
        end: z.number().optional(),
        preset: z.string().optional(),
        mine: z.string().optional().describe('The name of one in My animations (dhvani_app_my_animations lists them).'),
        text: z.string().optional().describe('The words, for a preset; of one in My animations its first line, its own when left out.'),
        values: z.record(z.string(), z.any()).optional().describe('For one in My animations: its settings by their names, as {"Second line": "…", "Plate": "#ff8800"}.'),
        options: z
          .object({ font: z.string().optional(), weight: z.number().optional(), size: z.number().optional(), color: z.string().optional(), accent: z.string().optional(), duration: z.number().optional(), fadeOut: z.boolean().optional(), w: z.number().min(16).max(8192).optional(), h: z.number().min(16).max(8192).optional() })
          .optional()
          .describe('For a preset: font, weight, size (comp pixels on 1920×1080, 140 default), colour, accent (boxes, lines), duration (s), fadeOut, w and h (the comp\'s size: 1080 and 1920 for a 9:16 picture; 1920×1080 when left out).'),
        comp: z.record(z.string(), z.any()).optional(),
        lottiePath: z.string().optional(),
        svgPath: z.string().optional().describe('Absolute path of an .svg.'),
        x: z.number().min(0).max(1).optional(),
        y: z.number().min(0).max(1).optional(),
        scale: z.number().min(0.05).max(10).optional(),
      },
      annotations: CHANGE,
    },
    tool(async ({ projectId: pid, start, end, preset, mine, text: words, values, options, comp, lottiePath, svgPath, x, y, scale }) => {
      const e = await engine();
      let c = null;
      let ignored = [];
      let said = ' ';
      if (preset) {
        if (!words) throw new Error('A preset needs text: the words to animate.');
        c = e.presets.buildPreset(preset, { text: words, ...(options ?? {}) });
        if (!c) throw new Error(`No preset ${preset}. dhvani_app_comp_presets lists them.`);
      } else if (mine) {
        const kept = await inApp('my_animations', { action: 'read', animation: mine, picture: false });
        c = e.controls.withWords(e.model.normalizeComp(kept.comp), [words]);
        c = e.ops.applyOps(c, Object.entries(values ?? {}).map(([name, value]) => ({ op: 'setting', name, value })));
        const first = e.controls.wordControls(c)[0];
        // Its bar on the timeline says what it says.
        said = String((first && e.controls.controlValue(c, first)) || kept.name).trim() || kept.name;
      } else if (lottiePath) {
        c = e.lottie.lottieToComp(JSON.parse(fs.readFileSync(path.resolve(lottiePath), 'utf8')));
        if (!c) throw new Error(`${lottiePath} is not a Lottie animation.`);
      } else if (svgPath) {
        const [w, h] = [options?.w ?? 1920, options?.h ?? 1080];
        const drawing = readSvg(e, svgPath, { size: [w * 0.7, h * 0.7], at: [w / 2, h / 2] });
        c = e.model.normalizeComp({ w, h, fps: 30, duration: options?.duration ?? (end !== undefined ? Math.max(0.2, end - start) : 5), name: drawing.name, layers: drawing.layers });
        ignored = drawing.left.map((x) => `In ${drawing.name}: ${x}`);
      } else if (comp) {
        const whole = await withPictures(await withMade(comp, inApp), inApp, { frame: comp });
        c = e.model.normalizeComp(whole);
        if (!c) throw new Error('comp is not a comp: it needs layers.');
        ignored = e.unread.unreadIn(whole);
      } else throw new Error('Give preset (with text), mine, comp, lottiePath or svgPath.');
      const look = { comp: c, animIn: 'none', animOut: 'none', ...(scale ? { keys: { scale: [{ t: 0, v: scale }] } } : {}) };
      const made = await inApp('add_text', {
        projectId: pid,
        text: said,
        // Made for another shape of picture, the app lays it as large on this one; a place or size given stays.
        ...(mine ? { sub: said, fitPicture: x === undefined && y === undefined && !scale } : {}),
        start,
        end: end ?? start + c.duration,
        x: x ?? 0.5,
        y: y ?? 0.5,
        look,
      });
      return text(withIgnored(svgPath ? { ...made, outline: e.ops.describeComp(c) } : made, ignored));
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
        'key {layer, path, t (seconds from the layer start), v, e?, i?, o?, turn?} (adds a key or changes the one there, what is left out stays; the property becomes keyed); moveKey {layer, path, t, to}; unkey {layer, path, t}; ' +
        'way {layer, way: curved | straight, even?} (bends a keyed position into one smooth way through its keys); ' +
        'stagger {layers: [ids or names, in the order they are to come], gap: seconds, order?: first | last | middle (from the middle of the list outwards) | mixed, from?} (each comes in after the other with all its keys); speed {layers, by: % of the pace they were made at}; ' +
        'sameMotion {as: layer, layers} (its keys, animators and moves on the others, each about its own place, size and turn); svg {file: absolute path of an .svg, w?, h?, x?, y? (comp px, its middle), name?} (its parts as layers); ' +
        'expr {layer, path, x (an expression, or null to take it off)}; addLayer {layer: {type, …}, index? (0 = top)}; removeLayer {layer}; moveLayer {layer, index}; ' +
        'settings {list: "auto" | [{id, label, kind, to: [{layer, path}]}] | null} and setting {name, layer?, path?, value?, label?, range?: [from, to, step], index?, off?} (what the user can change of it in the Inspector without opening Motion: its words, a font, a colour, a number, or hidden for a layer shown or not; auto picks its words, fonts and colours, setting adds or changes one by its name, or joins another layer\'s property to it); ' +
        'duplicate {layer, name?}; comp {set: {w, h, fps, duration, loop, bg, motionBlur, shutterAngle, fixedEnds: {in, out} (seconds of its start and end that keep their pace however long the clip is)…}}; asset {id, comp | null} (a precomp). Free. ' +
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
      const left = [];
      const steps = ops?.flatMap((o) => (o.op === 'svg' ? svgSteps(e, o, item.comp, left) : [o]));
      const given = await withPictures(await withMade(comp ?? steps, inApp), inApp, { frame: comp ?? item.comp, was: item.comp });
      const ignored = [...left, ...(comp ? e.unread.unreadIn(given) : [])];
      const next = comp ? e.model.normalizeComp(given) : e.ops.applyOps(item.comp, given, ignored);
      if (!next) throw new Error('comp is not a comp: it needs layers.');
      const res = await inApp('edit_text', { projectId: pid, textId, change: { comp: next } });
      return text(withIgnored({ textId, changed: true, outline: e.ops.describeComp(res?.text?.comp ?? next), ...(res?.missing?.length ? { missing: res.missing } : {}), ...(res?.ignored?.length ? { ignored: res.ignored } : {}) }, ignored));
    })
  );

  server.registerTool(
    'dhvani_app_my_animations',
    {
      title: 'My animations: kept to use again',
      description:
        'The animations the user kept in Dhvani, to use again in any project; they stand in Titles › Mine and in Motion. Look here before making a new one: the user may have theirs already. ' +
        'action list: every one, with its settings by name (what it says, its colours, fonts, numbers); read {animation}: one whole, with a picture of it coming in, standing and going out; ' +
        'keep {name, about?, textId (a comp on the picture) or comp, ops?}: keeps one under a name, when the user wants it again or for a series (replace: true to put it in the place of the one with that name); ' +
        'change {animation, name?, about?, ops? or comp? or textId?}; delete {animation} (only when the user asks). ' +
        'Before you keep one: put sample words of the usual length in it, no name of a real person; give it the settings the user will want to change, with ops as in dhvani_app_edit_comp ' +
        '({op: "settings", list: "auto"}, then setting to rename one in the user\'s language, join two that go together, or add a number); and comp {set: {fixedEnds: {in, out}}} so it fits a clip of any length. With no settings given, its words, fonts and colours are picked by themselves. ' +
        'What is kept is a copy: titles made from it before never change. Put one on the picture with dhvani_app_add_comp {mine: its name, text, values}. Free.',
      inputSchema: {
        action: z.enum(['list', 'read', 'keep', 'change', 'delete']).optional(),
        animation: z.string().max(80).optional().describe('The name of a kept one.'),
        name: z.string().max(60).optional().describe('For keep, or a new name for change: what the user will look for it by, in their language.'),
        about: z.string().max(200).optional().describe('What it is for, in one line.'),
        projectId,
        textId: z.string().optional().describe('The text that carries the comp to keep.'),
        comp: z.record(z.string(), z.any()).optional(),
        ops: z.array(z.record(z.string(), z.any())).optional().describe('Changes made to it first, as in dhvani_app_edit_comp; the one on the picture stays as it is.'),
        replace: z.boolean().optional(),
      },
      annotations: CHANGE,
    },
    tool(async ({ projectId: pid, textId, comp, ops, ...args }) => {
      const e = await engine();
      const action = args.action ?? 'list';
      const ignored = [];
      let whole;
      if (action === 'keep' || action === 'change') {
        if (textId && comp) throw new Error('Give textId or comp, not both.');
        const was = textId ? (await readComp(pid, textId)).comp : action === 'change' && ops && !comp ? (await inApp('my_animations', { action: 'read', animation: args.animation, picture: false })).comp : null;
        if (comp) {
          const given = await withPictures(await withMade(comp, inApp), inApp, { frame: comp });
          ignored.push(...e.unread.unreadIn(given));
          whole = e.model.normalizeComp(given);
        } else whole = was ?? undefined;
        if (action === 'keep' && !whole) throw new Error('Give textId (a comp on the picture) or comp: what to keep.');
        if (ops?.length && whole) {
          const steps = ops.flatMap((o) => (o.op === 'svg' ? svgSteps(e, o, whole, ignored) : [o]));
          whole = e.ops.applyOps(whole, await withPictures(await withMade(steps, inApp), inApp, { frame: whole, was: whole }), ignored);
        }
      }
      const { picture, ...rest } = await inApp('my_animations', { ...args, action, ...(whole ? { comp: whole } : {}) });
      const answer = text(withIgnored(rest, ignored));
      if (picture) answer.content.push({ type: 'image', mimeType: 'image/jpeg', data: picture });
      return answer;
    })
  );

  server.registerTool(
    'dhvani_app_effects',
    {
      title: 'Make an effect of your own',
      description:
        'Makes a new visual effect for Motion and for the video (a lens flare, light leak, VHS lines, fire edge, liquid letters, hologram, rain, film burn…) or a new transition between two shots, when no effect or preset has it, and keeps it in Dhvani under a name for every project. ' +
        'Read dhvani_app_comp_presets first: what is there already is quicker and surer. action read: the kept ones (with effect: one whole, its code too); try {code, settings?, values?, times?}: checks it, runs it and shows it, keeping nothing; ' +
        'make {name, about?, code, settings?}: the same and keeps it; change {effect, name?, about?, code?, settings? (null takes one out)}; delete {effect} (only when the user asks). ' +
        'try, make and change answer with a picture of it on three samples at each of times (4 at most, 0-10 s), and how long it takes to draw; an error names the line of your code. Look at the picture and change the code until it is right, then make it. ' +
        'Put it on with dhvani_app_add_comp or dhvani_app_edit_comp: in a layer\'s effects as {type: "custom", effect: "its name", p: {setting: value, keys or an expression}}. ' +
        'On the video itself (all of it old tape, bent, recoloured): effects in dhvani_app_v1_effects for V1 or in dhvani_app_clips set for a clip, given the same way. ' +
        'Light, weather or dirt over the video: a layer {type: "solid", solid: {color: "#00000000", w, h}, effects: […]} the size of the comp, in the picture\'s shape. ' +
        TRANSITION_HELP +
        'Free. ' +
        EFFECT_HELP,
      inputSchema: {
        action: z.enum(['read', 'try', 'make', 'change', 'delete']).optional(),
        effect: z.string().max(80).optional().describe('The name of a kept one.'),
        name: z.string().max(60).optional().describe('For make, or a new name for change: what it is, in the user\'s language.'),
        about: z.string().max(200).optional().describe('What it does, in one line.'),
        code: z.string().max(6000).optional(),
        settings: z.record(z.string(), z.any()).optional(),
        values: z.record(z.string(), z.any()).optional().describe('Settings for the picture, in place of what they start at.'),
        times: z.array(z.number().min(0).max(10)).min(1).max(4).optional().describe('Moments of the picture; 0, 0.5 and 1 s when left out.'),
      },
      annotations: CHANGE,
    },
    tool(async (args) => {
      const { picture, ...rest } = await inApp('effects', args);
      const answer = text(rest);
      if (picture) answer.content.push({ type: 'image', mimeType: 'image/jpeg', data: picture });
      return answer;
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
