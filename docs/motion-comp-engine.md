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
  `dhvani_app_effects`; `dhvani_app_new_project` for a comp with no video of its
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
Key<T>  { t, v, e?: 'linear'|'hold'|[x1,y1,x2,y2] }    // e eases from this key to the next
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
