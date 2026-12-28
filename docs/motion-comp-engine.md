# Motion comp engine (After Effects–style layers in Dhvani)

Goal: any motion design an editor would build in After Effects can be built in
Dhvani — not a fixed list of animations. The engine is a small composition
model (comp → layers → property tree → keyframes) drawn on a 2D canvas, so the
Video edit preview and the MP4 export draw the very same frames.

## Where it lives

- `services/comp/` — the engine. Pure TypeScript, no React.
  - `model.ts` — types and `normalizeComp` (untrusted JSON in, safe comp out).
  - `value.ts` — properties, keyframes, bezier/hold/linear easing,
    interpolation of numbers, points, colours and paths.
  - `expression.ts` — expressions (`wiggle`, `loopOut`, `time`, `value`,
    `linear`, `ease`, `thisComp.layer(...)`), run in a closed scope.
  - `textLayout.ts`, `textAnimator.ts` — text per character / word / line,
    Text Animators with range, wiggly and expression selectors, text on path.
  - `shapes.ts` — rect, ellipse, star/polygon, path; fill, stroke, gradient,
    trim paths, repeater, offset path, merge.
  - `effects.ts` — the effect stack.
  - `made.ts` — effects made by AI apps: what their code may do, and the
    shader it becomes.
  - `glb.ts`, `glbDraw.ts`, `modelFile.ts` — 3D models: read, drawn, and brought
    into a comp from a file.
  - `controls.ts`, `settings.ts` — the settings Video edit's Inspector shows
    for a comp (`comp.controls`), and picking them by themselves.
  - `render.ts` — `renderComp(ctx, comp, t, w, h)`: parenting, masks, track
    mattes, blend modes, 3D layers and camera, motion blur, precomps.
  - `lottie.ts` — Bodymovin/Lottie ⇄ comp.
  - `presets.ts` — animation presets (save a layer's animation, apply it to
    any text).
- A text on the picture carries a comp the way it already carries a Lottie:
  `TextItem.comp`. Everything that moves texts (timeline, undo, project file,
  export plan, DaVinci, MCP) carries it unchanged.
- `components/CompEditor.tsx` — the editor window: layer list, property twirl,
  keyframe lanes, graph editor, on-picture handles.
- MCP: `dhvani_app_add_comp`, `dhvani_app_edit_comp`, `dhvani_app_comp_presets`,
  `dhvani_app_effects`, `dhvani_app_my_animations`; `dhvani_app_new_project` for a comp with no video of its
  own (`server/lib/blankVideo.js` makes the empty one it stands on). The guide AI
  apps read first is `mcp/animationGuide.js`.

## Data model (JSON, stored in the project)

```ts
Comp   { w, h, fps, duration, bg?, layers: Layer[] }
Layer  { id, name, type: text|shape|solid|image|null|precomp|camera|adjustment,
         in, out, parent?, threeD?, motionBlur?, blend?, matte?: {layer, mode},
         transform: { anchor, position, scale, rotation, rotationX, rotationY,
                      opacity, skew, skewAxis },
         masks?: Mask[], effects?: Effect[], text?, shapes?, solid?, image?,
         precomp?, camera?, hidden? }
Prop<T> = T | { k: Key<T>[] } | { x: string, v?: T }    // static | keyed | expression
Key<T>  { t, v, e?: 'linear'|'hold'|[x1,y1,x2,y2]|spring|bounce, i?, o?, turn? }    // e eases from this key to the next
```

Units: comp pixels (default 1920×1080); the comp is fitted to the picture.
Times are seconds from the start of the comp.

Pictures are embedded (`image.src`, a data URL up to 16 million letters). An AI app
gives `image: {file, w?, h?}`; the window reads it (`services/agentPicture.ts`), and
`mcp/pictures.js` leaves the data out of every answer and puts it back when the comp
is handed in again.

Letters are cut by `services/graphemes.ts`, shared with captions and texts.

## Rendering

Each layer is drawn on its own offscreen canvas at its time, then effects,
then masks, then its track matte, then blended onto the comp. Parents chain
transforms. 3D layers are projected through the camera and mapped in strips
(the same strip mapping the 3D text tilt already uses). Motion blur averages
sub-frames across the shutter angle.

## Made effects

An effect of type `custom` carries all of itself in `made`: name, settings and
GLSL with `vec4 effect(vec2 uv)`. `checkMade` reads the code before anything
runs it: no preprocessor, no samplers or `gl_` names, loops only with whole
numbers written out, and the work for one pixel added up through loops and
calls (`MAX_COST`). `normalizeComp` leaves out one that fails. The GPU path
keeps its faults apart (`madeFault`), so a bad one never turns the engine's own
effects off. There is no CPU path: `madeTrouble` (`item.ts`) stops an MP4 that
would come out without one.

The kept ones are in `effects.json` beside `formats.json`
(`server/lib/madeEffects.js`, `services/effectStore.ts`). AI apps make them
with `dhvani_app_effects` (`services/agentEffects.ts`).

## My animations

A comp kept to use again: Titles › Mine, Motion › Mine and
`dhvani_app_my_animations` (`services/agentMotions.ts`). Each is a file in
`my-motions` beside `formats.json` (`server/lib/myMotions.js`,
`services/motionStore.ts`), its pictures in it, 24 MB at most. One put on the
video is a copy. Those kept in the window's own storage until 1.6.91
(`dhvani:compPresets`) are brought over the first time the list is read, and
stay there too.

What can be changed without opening Motion is `comp.controls`: each has a name,
a kind (text, font, size, color, number, show) and the properties it sets, one
or several, in the comp or in one nested in it (`asset`). The op `settings`
picks them all (`autoControls`: each wording, font and colour once), `setting`
makes, joins, names, moves, sets or takes off one. When a layer's parts or
effects change places, a setting stays on its own part (`controlsAfter`).
`fixedEnds` keeps the way in and out at their pace in a clip of any length;
`autoEnds` finds them when the comp stands still in its middle.

## 3D models

A layer of type `model` holds a glTF 2.0 file whole (`model.src`, a data
address, 12 MB of file at most; `modelFile.ts` makes its pictures smaller when it
is over). `glb.ts` reads it into plain arrays with no library: meshes, sparse and
normalised numbers, strips and fans, metal-and-roughness materials (and the older
specular ones), skins, node animations. Draco, Meshopt and Basis need decoders of
their own and are refused in words. Faces that change shape (morph targets) are
drawn as they rest.

`glbDraw.ts` draws it on a WebGL 2 canvas of its own with the comp's camera, so it
is always `threeD`. The surroundings are worked out in the shader; there is no
picture of them. It has a depth of its own: a model and a 3D text do not cut into
each other, the one higher in the list (or nearer) lies over. The lights are the
layer's own, as for 3D letters. Comps are copied with `copyOf`, which shares their
long strings: a history of a hundred steps holds one model.

## Transitions of both pictures

`services/joins.ts`: code like a made effect's (`made.ts`), but
`vec4 transition(vec2 uv)` with `from(uv)`, `to(uv)` and `progress`. They are kept in
the same `effects.json`, told apart by their code. On V1 one is a cut effect of kind
`made` (`CutFx.join`), between clips the clip's `wipe: 'made'` and `join`; both carry
the code whole. The side that is not playing is held still, so a cut needs no spare
frames: `v1Joins` makes the two sides of a V1 cut, `insertLayers` the clip's. In the
MP4 the exporter sends the held frame before the stretch's own (`lead` in
`server/lib/pageEffects.js`) and the page draws each frame, as for effects.

## Moves

- A key of a place may have handles `i` and `o` (px from the key itself): the
  way between two keys is then a curve (`motionPath.ts`), walked by its length,
  so an ease means the same on a bend as on a line. `even: true` on the
  property is one speed curve over the whole way. `Layer.orient` turns the
  layer to face it, `orientAngle` round from there; its own rotation is added.
- An ease may be `{spring, strength}` or `{bounce, strength}` (`easeAt`).
- Paths with different points turn into each other by their outlines
  (`morph.ts`): both get points where the other has one, and begin where they
  lie nearest. `Key.turn` moves that start. Paths with as many points as each
  other, and no `turn`, go point to point as before. In a path's place a shape
  may be named (`shapeLibrary.ts`) or given as an SVG `d`; `normalizeComp`
  writes the points.
- `svg.ts` opens an SVG as layers, without a browser, so the MCP server does it
  too: a shape layer for every part, about its own middle, under one null.
  What cannot be a layer is named in `left`.
- `several.ts`: layers one after another, quicker or slower, and one layer's
  motion on the rest. The steps `stagger`, `speed`, `sameMotion`, `way` and
  `moveKey` of `ops.ts` are what the editor and the tools both use.

## With the sound

`Layer.moves` moves a layer with the beat, the music or the voice; `Layer.cue`
brings one in on a word. Neither needs sound to draw: the levels and beats are
kept in `Comp.heard`, and a cue has moved the layer's `in`, `start` (and its
words, with `show`). `tuneTexts` (`heard.ts`) works both out again from what the
project sounds like now (`services/compSound.ts`): ExpressDubWizard passes every
text through it before Video edit, the MP4, the frames and Resolve read them, so
a dub or music that moved takes its titles along with nothing to press. A cue
finds its word by line and place, then by its text in the same line; a word that
is gone leaves the layer where it was. Loudness is read from the peaks every
sound is already kept with, never from a whole decoded file.

## Effects on the video

The same `Effect` objects go on a stretch of V1 (`V1Fx.effects`) or on a clip
(`VideoInsert.effects`), cleaned by `services/videoEffects.ts`. They are drawn
on the video's own picture, before green screen, looks, size and place. Lengths
are px of a picture 1080 on its short side. `effectsFrom` is how much of their
clock is gone at the start, so a cut goes through them unseen.

- Preview: `components/VideoEffects.tsx` draws the frame on screen on a canvas
  over the video, smaller while playing where it is slow.
- MP4 and stills: ffmpeg has no such shaders, so frames go through the page.
  `throughPage` (`server/lib/pageEffects.js`) reads a stretch as the timeline
  plays it (speed, steadying, colours brought to normal) and announces it in
  the render's reply; the page (`services/videoEffectPass.ts`) takes the raw
  RGBA frames, draws on them with `drawEffects` and puts them back; they are
  written as a near lossless file that stands in the stretch's place. A clip's
  frames come back twice as tall, colours above and alpha below. Neither side
  holds more than a few frames.

## Old projects

Nothing changes for texts without `comp`. Lottie stays as it is; a Lottie can
also be converted into a comp to edit it.

## Tests

Unit tests per module under `services/comp/*.test.ts` (node --test), run by
`npm test`.
