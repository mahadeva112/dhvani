/*
 * How a motion comp is written (services/comp/model.ts), for a model that
 * makes one: the AI apps' tools (mcp/compTools.js, mcp/animationGuide.js) and
 * Video edit's Chat (chatAnimation.js) tell the same. mcp/compTools.test.js
 * and services/chatAnimation.test.ts hold it to what the engine really does.
 */

/** A comp and its layers, in one breath. */
export const COMP_LAYERS =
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
  'solid {color, w, h}, ';
/** Precomps, cameras, and what any property can be. */
export const COMP_VALUES =
  'precomp {comp: asset id, timeRemap?}, camera {zoom, poi, oneNode}. ' +
  'Any property is a value, keyed {k: [{t (seconds from the layer start), v, e?: linear|hold|easeIn|easeOut|easeInOut|easyEase|outBack|outExpo|inOutExpo|…|[x1,y1,x2,y2]|spring|bounce|{spring: swings 1-12, strength 0-100}|{bounce: times, strength}}]} (e eases to the next key; a spring needs 0.8-1.5 s to play out), ' +
  'or an expression {x: "…", v?, k?} (value, time, wiggle(f,a), loopOut("cycle"|"pingpong"|"offset"|"continue"), linear, ease, clamp, random, seedRandom, Math.*, thisComp.layer("name").position…; arrays add element by element). ' +
  'Paths are {v: [[x,y]…], i: [[dx,dy]…], o: [[dx,dy]…], c: closed}, a shape by name {shape: "star", size, at?} or an SVG path {d: "M0 0…", size?, at?}. Colours "#rrggbb" or "#rrggbbaa". ';

/** Things nearly every animation is made of; each draws as it stands. */
export const RECIPES = {
  wordsRise: {
    what: 'Words come up out of a blur, one after another. offset from -100 to 100 with shape rampUp is the wave: the longer it takes, the slower it reads.',
    layer: {
      id: 'title', type: 'text', motionBlur: true, transform: { position: [960, 560] },
      text: {
        text: 'আপনার কথা এখানে', font: 'Hind Siliguri', weight: 700, size: 150, fill: '#ffffff', justify: 'center', anchorGrouping: 'words',
        animators: [{
          props: { position: [0, 110], opacity: 0, blur: [22, 22] },
          selectors: [{ type: 'range', basedOn: 'words', shape: 'rampUp', start: 0, end: 100, offset: { k: [{ t: 0.1, v: -100, e: 'easeInOut' }, { t: 1.4, v: 100 }] } }],
        }],
      },
    },
  },
  numberCounts: {
    what: 'A number counts up: the text itself is an expression.',
    layer: {
      id: 'number', type: 'text', transform: { position: [960, 600] },
      text: { text: { x: 'Math.round(ease(time, 0.3, 1.8, 0, 96)) + "%"', v: '96%' }, font: 'Hind', weight: 700, size: 220, fill: '#ffcf6b', justify: 'center' },
    },
  },
  lineDraws: {
    what: 'A line draws itself out from its middle (trim).',
    layer: {
      id: 'line', type: 'shape', transform: { position: [960, 640] },
      shapes: [
        { ty: 'path', path: { v: [[-420, 0], [420, 0]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], c: false } },
        { ty: 'stroke', color: '#ff8a3d', width: 6, cap: 'round' },
        { ty: 'trim', start: { k: [{ t: 0.6, v: 50, e: 'outExpo' }, { t: 1.4, v: 0 }] }, end: { k: [{ t: 0.6, v: 50, e: 'outExpo' }, { t: 1.4, v: 100 }] } },
      ],
    },
  },
  popsIn: {
    what: 'A thing springs in and settles. The key to the next one says spring: 3 swings, strength 55; give it a second or so.',
    layer: {
      id: 'badge', type: 'shape', transform: { position: [960, 540], scale: { k: [{ t: 0.3, v: [0, 0], e: { spring: 3, strength: 55 } }, { t: 1.5, v: [100, 100] }] } },
      shapes: [{ ty: 'path', path: { shape: 'star', size: 420 } }, { ty: 'fill', color: '#ffcf6b' }],
    },
  },
};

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
