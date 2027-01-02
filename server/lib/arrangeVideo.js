import fs from 'node:fs';
import path from 'node:path';

/*
 * V1's pieces rearranged in Video edit (services/v1Runs.ts), for the MP4: the
 * video made once as V1 plays it, its stretches where they are and black and
 * silence between them, so everything after (effects, clips, looks, captions,
 * the sound mix) reads it as it reads a video nobody rearranged.
 *
 * It is a file for the export only: a light, very high quality H.264 picture
 * (the MP4 is encoded from it once more) and the sound uncompressed.
 */

/** Stretches joined by one ffmpeg: each is an input of its own. */
const AT_ONCE = 16;

/** Saved runs, checked: in time order, none over another. Null when the request has none. */
export const runSettings = (raw) => {
  if (!Array.isArray(raw)) return null;
  const list = raw
    .slice(0, 20000)
    .map((r) => ({ at: Number(r?.at), from: Number(r?.from), to: Number(r?.to) }))
    .filter((r) => [r.at, r.from, r.to].every(Number.isFinite) && r.at >= 0 && r.from >= 0 && r.to - r.from >= 0.02)
    .sort((a, b) => a.at - b.at);
  const out = [];
  for (const run of list) {
    const last = out[out.length - 1];
    if (last && run.at < last.at + last.to - last.from - 0.002) continue;
    out.push(run);
  }
  return out;
};

/**
 * What the arranged video is made of, in whole frames so no cut drifts from the
 * sound: stretches of the file (`from` seconds) and gaps (`from` null), each
 * `frames` long. Outside `start`–`end`, which the MP4 leaves out, it is a gap.
 * `skip` seconds at the front are not made at all: the file starts there.
 */
export const arrangedPieces = (runs, fps, { start = 0, end = Infinity, skip = 0 } = {}) => {
  const frame = (t) => Math.round(t * fps);
  const out = [];
  let at = frame(skip);
  const gap = (to) => {
    if (to > at) out.push({ from: null, frames: to - at });
    at = Math.max(at, to);
  };
  for (const run of runs) {
    const s = Math.max(run.at, start);
    const e = Math.min(run.at + run.to - run.from, end);
    if (frame(e) <= Math.max(at, frame(s))) continue;
    gap(frame(s));
    out.push({ from: Math.max(run.from, run.from + at / fps - run.at), frames: frame(e) - at });
    at = frame(e);
  }
  // Black on to the MP4's end, where clips or the dub run past V1.
  if (Number.isFinite(end)) gap(frame(end));
  return out;
};

const sec = (v) => v.toFixed(6);

/** The pixel format and colour tags the arranged video keeps from its source (its `-i` report). */
export const pictureFormat = (report = '') => {
  const line = /Video:[^\n]*/.exec(report)?.[0] ?? '';
  const [, chroma = '420', deep = ''] = /\byuvj?(420|422|444)p(1[02]le)?/.exec(line) ?? [];
  const [, matrix, primaries, transfer] = /\((?:tv|pc)?,? ?([\w-]+)(?:\/([\w-]+)\/([\w-]+))?/.exec(line.slice(line.search(/\byuv/)).replace(/^\w+/, '')) ?? [];
  const known = /^(bt709|bt470bg|smpte170m|bt2020nc|bt2020|smpte2084|arib-std-b67|bt2020-10|bt2020-12|iec61966-2-1)$/;
  const tag = (flag, v) => (v && known.test(v) ? [flag, v] : []);
  return {
    pix: `yuv${chroma}p${deep ? '10le' : ''}`,
    colour: [...tag('-colorspace', matrix), ...tag('-color_primaries', primaries ?? (matrix === 'bt709' ? 'bt709' : undefined)), ...tag('-color_trc', transfer ?? (matrix === 'bt709' ? 'bt709' : undefined))],
  };
};

/** ffmpeg's arguments for some of the pieces, back to back in one file. */
export const arrangeArgs = (video, pieces, { fps, width, height, hasAudio, pix = 'yuv420p', sampleRate = 48000, encoder = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12'], colour = [], output }) => {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1'];
  const filters = [];
  const joined = [];
  let input = 0;
  pieces.forEach((piece, n) => {
    const seconds = piece.frames / fps;
    const sound = `aresample=${sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${sec(seconds)},atrim=duration=${sec(seconds)},asetpts=PTS-STARTPTS[a${n}]`;
    if (piece.from === null) {
      filters.push(`color=c=black:s=${width}x${height}:r=${fps}:d=${sec(seconds + 1)},trim=end_frame=${piece.frames},setpts=PTS-STARTPTS,format=${pix},setsar=1[v${n}]`);
      filters.push(`anullsrc=r=${sampleRate}:cl=stereo,atrim=duration=${sec(seconds)},asetpts=PTS-STARTPTS[a${n}]`);
    } else {
      // A little past its end is read, so the last frame is there; held if the file stops short.
      if (piece.from > 0) args.push('-ss', sec(piece.from));
      args.push('-t', sec(seconds + 0.5), '-i', video);
      filters.push(`[${input}:v:0]setpts=PTS-STARTPTS,fps=${fps},scale=${width}:${height}:flags=lanczos,tpad=stop_mode=clone:stop_duration=1,trim=end_frame=${piece.frames},setpts=PTS-STARTPTS,format=${pix},setsar=1[v${n}]`);
      filters.push(hasAudio ? `[${input}:a:0]asetpts=PTS-STARTPTS,${sound}` : `anullsrc=r=${sampleRate}:cl=stereo,atrim=duration=${sec(seconds)}[a${n}]`);
      input++;
    }
    joined.push(`[v${n}][a${n}]`);
  });
  // A newer ffmpeg writes what the frames say, not what it is told; and a black first piece says nothing.
  const says = [['-colorspace', 'colorspace'], ['-color_primaries', 'color_primaries'], ['-color_trc', 'color_trc']].flatMap(([flag, name]) => (colour.includes(flag) ? [`${name}=${colour[colour.indexOf(flag) + 1]}`] : []));
  filters.push(`${joined.join('')}concat=n=${pieces.length}:v=1:a=1[vc][a]`, `[vc]${says.length ? `setparams=${says.join(':')}` : 'null'}[v]`);
  args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', ...encoder, ...colour, '-c:a', 'pcm_s24le', '-y', output);
  return args;
};

/** ffmpeg's arguments for the original's sound alone, some of its pieces back to back (J and L cuts: it is cut elsewhere than the picture). */
export const arrangeSoundArgs = (video, pieces, { fps, sampleRate = 48000, output }) => {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1'];
  const filters = [];
  let input = 0;
  pieces.forEach((piece, n) => {
    const seconds = piece.frames / fps;
    if (piece.from === null) {
      filters.push(`anullsrc=r=${sampleRate}:cl=stereo,atrim=duration=${sec(seconds)},asetpts=PTS-STARTPTS[a${n}]`);
      return;
    }
    if (piece.from > 0) args.push('-ss', sec(piece.from));
    args.push('-t', sec(seconds + 0.5), '-i', video);
    filters.push(`[${input}:a:0]asetpts=PTS-STARTPTS,aresample=${sampleRate},aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=${sec(seconds)},atrim=duration=${sec(seconds)},asetpts=PTS-STARTPTS[a${n}]`);
    input++;
  });
  filters.push(`${pieces.map((_, n) => `[a${n}]`).join('')}concat=n=${pieces.length}:v=0:a=1[a]`);
  args.push('-filter_complex', filters.join(';'), '-map', '[a]', '-c:a', 'pcm_s24le', '-y', output);
  return args;
};

/**
 * `arranged` (arrangeVideo's file) with the sound of `soundRuns` in place of
 * its own: the picture is copied as it is.
 */
export const arrangeSound = async (video, arranged, soundRuns, { dir, run, start, end, fps, sampleRate, graph = async (args) => args }) => {
  const pieces = arrangedPieces(soundRuns, fps, { start, end });
  if (pieces.length === 0) return arranged;
  const parts = [];
  for (let i = 0; i < pieces.length; i += AT_ONCE) {
    const output = path.join(dir, `arranged_sound_${parts.length}.mkv`);
    await run(await graph(arrangeSoundArgs(video, pieces.slice(i, i + AT_ONCE), { fps, sampleRate, output })));
    parts.push(output);
  }
  const list = path.join(dir, 'arranged_sound.ffconcat');
  await fs.promises.writeFile(list, ['ffconcat version 1.0', ...parts.map((p) => `file '${path.basename(p)}'`)].join('\n'));
  const output = path.join(dir, 'arranged_with_sound.mkv');
  await run(['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-i', arranged, '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-y', output]);
  await Promise.all([arranged, ...parts].map((p) => fs.promises.rm(p, { force: true })));
  return output;
};

/**
 * Makes `video` as V1 plays it, in `dir`, and gives the new file's path.
 * `run(args, onTime)` runs one ffmpeg; `onShare` hears how much is made.
 */
export const arrangeVideo = async (video, runs, { dir, run, onShare, start, end, skip, graph = async (args) => args, ...look }) => {
  const pieces = arrangedPieces(runs, look.fps, { start, end, skip });
  const total = pieces.reduce((sum, p) => sum + p.frames, 0) / look.fps || 1;
  const parts = [];
  let before = 0;
  for (let i = 0; i < pieces.length; i += AT_ONCE) {
    const some = pieces.slice(i, i + AT_ONCE);
    const output = path.join(dir, `arranged_${parts.length}.mkv`);
    await run(await graph(arrangeArgs(video, some, { ...look, output })), (seconds) => onShare?.(Math.min(0.999, (before + seconds) / total)));
    before += some.reduce((sum, p) => sum + p.frames, 0) / look.fps;
    parts.push(output);
  }
  if (parts.length === 1) return parts[0];
  const list = path.join(dir, 'arranged.ffconcat');
  await fs.promises.writeFile(list, ['ffconcat version 1.0', ...parts.map((p) => `file '${path.basename(p)}'`)].join('\n'));
  const output = path.join(dir, 'arranged.mkv');
  await run(['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-y', output]);
  await Promise.all(parts.map((p) => fs.promises.rm(p, { force: true })));
  return output;
};
