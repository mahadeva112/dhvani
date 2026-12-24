/*
 * Looks on the person alone, on what is behind them, and the background blur
 * (services/personLook.ts), in the MP4: the picture split, each side coloured
 * and the person laid back over by the cut the page sent as a small video
 * (services/maskVideo.ts), white where they are.
 */

const num = (v, n) => String(Number(v.toFixed(n)));

/** As services/personLook.ts personBlurSigma. */
export const personBlurSigma = (blur) => Math.min(1, Math.max(0, blur)) * 0.028;

/**
 * Statements taking `input` to `output`, `width` × `height`, for one look
 * from `start` to `end` in `input`'s own time. `mask` is the cut's input,
 * whose first frame belongs at `at`. `grade` is the look as filters, or ''.
 */
export const personFilters = ({ input, mask, output, name, width, height, start, end, at, only, blur = 0, grade = '' }) => {
  const n = (s) => `[${name}${s}]`;
  const out = [];
  const span = `trim=start=${num(Math.max(0, start), 4)}:end=${num(end, 4)}`;
  const size = `scale=${width}:${height}:flags=bicubic`;
  // The cut on the picture's clock, a moment longer at both ends so there is always one for a frame.
  const cut = `extractplanes=y,${size},setpts=PTS-STARTPTS,tpad=start_mode=clone:start_duration=0.2:stop_mode=clone:stop_duration=0.5,setpts=PTS-STARTPTS+${num(at - 0.2, 4)}/TB`;
  // Merging goes on with the last picture for as long as the cut lasts: it stops where the look does.
  const stop = `,trim=end=${num(end, 4)}`;
  const lay = "overlay=eof_action=pass:repeatlast=0:format=auto";
  const person = grade && only === 'person' ? `${grade},` : '';
  const behind = grade && only === 'background' ? `${grade},` : '';
  if (!(blur > 0)) {
    // Its colours on one side: a coloured copy, kept where that side is, over the picture as it was.
    out.push(`${input}split=2${n('a')}${n('b')}`, `${mask}${cut}${only === 'background' ? ',negate' : ''}${n('m')}`, `${n('b')}${span},${person}${behind}format=rgb24${n('c')}`, `${n('c')}${n('m')}alphamerge${stop}${n('d')}`, `${n('a')}${n('d')}${lay}${output}`);
    return out;
  }
  const sigma = `sigma=${num(Math.max(0.3, personBlurSigma(blur) * height), 2)}`;
  out.push(
    `${input}split=2${n('a')}${n('s')}`,
    `${n('s')}${span},split=3${n('p')}${n('q')}${n('r')}`,
    `${mask}${cut},split=2${n('m')}${n('k')}`,
    // What is behind, blurred without the person in it: they are taken out, and what is left round them made solid again.
    `${n('k')}negate${n('i')}`,
    `${n('q')}format=rgb24${n('q2')}`,
    `${n('q2')}${n('i')}alphamerge${stop},format=gbrap,premultiply=inplace=1,gblur=${sigma}:planes=15,unpremultiply=inplace=1,format=rgba,lutrgb=a='clip(val*8,0,255)'${n('u')}`,
    `${n('r')}gblur=${sigma}${n('t')}`,
    `${n('t')}${n('u')}${lay},${behind}format=yuv444p${n('v')}`,
    `${n('p')}${person}format=rgb24${n('w')}`,
    `${n('w')}${n('m')}alphamerge${stop}${n('x')}`,
    `${n('v')}${n('x')}${lay}${n('y')}`,
    `${n('a')}${n('y')}${lay}${output}`
  );
  return out;
};
