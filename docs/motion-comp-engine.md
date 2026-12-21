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
- MCP: `dhvani_app_add_comp`, `dhvani_app_edit_comp`, `dhvani_app_comp_presets`.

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

## Rendering

Each layer is drawn on its own offscreen canvas at its time, then effects,
then masks, then its track matte, then blended onto the comp. Parents chain
transforms. 3D layers are projected through the camera and mapped in strips
(the same strip mapping the 3D text tilt already uses). Motion blur averages
sub-frames across the shutter angle.

## Old projects

Nothing changes for texts without `comp`. Lottie stays as it is; a Lottie can
also be converted into a comp to edit it.

## Tests

Unit tests per module under `services/comp/*.test.ts` (node --test), run by
`npm test`.
