# A sample engine for Video edit, measured (2027-01-02)

Not part of the app. It decodes with WebCodecs, keeps the frames round the
playhead on the graphics card (`source.ts`) and draws every layer and the look
in one place, in half floats (`draw.ts`). The same drawing makes a film
(`try.ts`, `film`). Made to answer one question: is a new engine worth it?

Measured inside the real app's page (1.7.19 and the light copies), a GTX 1660
SUPER and an i7-12700, made-up 1080p30 footage:

| | the app today | the sample |
|---|---|---|
| V1, two clips, a look: playing | 60 steps a second, 30 of 30 pictures | the same |
| a jump, all layers there | 18 to 44 ms | 19 to 159 ms |
| playing backwards, two clips | 25 to 27 of 30 pictures | 30 |
| playing, four clips | 60, 29 to 30 of 30 | 60, 30 of 30 |
| playing backwards, four clips | 17 of 30 | not measured |
| on the graphics card, two clips | not measured | 664 MB |
| the MP4: V1, two clips, a look | 65 frames a second, all in | 89, with no sound and no file made |
| the MP4: a clip with an oval mask | 7 to 9 | about 205 |
| the MP4: a clip with a green screen | 3 | about 220 |

What it says: the viewer needs no new engine. The MP4 is slow only where
ffmpeg works a sum out for every pixel from its text (`geq`): green screens,
masks, and less so the glow.

What came of it, the same day, without a new engine: those sums are worked out
once or as one matrix (`server/lib/quickMask.js`: two seconds of green screen in
a five-second film, 18.8 s and now 2.8; an oval mask, 9.0 and now 2.5), and
light copies have a key frame every 6 frames (backwards with four clips, 20
pictures a second and now 28).

Not tried: a 4K timeline, 60 pictures a second, a computer without a graphics
card, a Mac, sound.
