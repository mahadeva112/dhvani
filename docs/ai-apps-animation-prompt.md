# Dhvani: one prompt for an animation

Paste the prompt below into Claude, Codex or Antigravity after Tools → "Use from
AI apps" has connected Dhvani. Keep the Dhvani app open. In Claude, the command
`/dhvani-animate` does the same.

```text
Make an animation in the open Dhvani app, using only the dhvani_* tools.

What it shows and says:   <e.g. "দীপাবলির শুভেচ্ছা", then a lamp lights up and sparks rise>
Shape and length:         <9:16, about 8 seconds>
Over a video:             <no, on its own>  or  <D:\Videos\talk.mp4, from 0:12>
Colours, fonts, logo:     <dark blue and gold; D:\Brand\logo.png>
Music:                    <D:\Music\soft.mp3>  or  none
Save the MP4 in:          <D:\Videos\Animations>

First read dhvani_app_comp_presets {guide: true} and work as it says.
Tell me the scenes in a line each before you make them. Use my words as they are.
Look at the frames after every change and fix what is wrong before you show me.
```

## What it can and cannot make

- It can: titles and moving text in every language Dhvani dubs into, charts and
  numbers that count, logos, shapes and simple figures, particles (fire, smoke,
  sparks, confetti), solid 3D letters, camera moves, and effects of its own.
- It cannot draw people, places or footage that look real. Give those as files, or
  let it use the image or video model set in Dhvani's API settings, which may cost.
- An empty project is up to 10 minutes long. A GIF or video inside a comp is short:
  600 frames at most, fewer the bigger it is. Longer ones go on the timeline as clips.
