import fs from 'node:fs';
import { runSettings } from './arrangeVideo.js';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { clipLook, keyValue, layerPlacement } from './clipPlacement.js';

/**
 * Export for DaVinci Resolve: a folder Resolve's free version imports with no
 * scripts. The timeline is FCPXML (File › Import › Timeline): the dub's lines
 * as clips in place, one track per speaker, problem lines marked. The WAVs
 * keep every sample as it was; only a BWF `bext` chunk is added, so Resolve
 * reads where the file starts on the timeline.
 */

/** The frame rates offered, as FCPXML frame durations (seconds = num / den per frame). */
export const FRAME_RATES = {
  '23.976': { num: 1001, den: 24000, base: 24 },
  '24': { num: 1, den: 24, base: 24 },
  '25': { num: 1, den: 25, base: 25 },
  '29.97': { num: 1001, den: 30000, base: 30 },
  '30': { num: 1, den: 30, base: 30 },
  '50': { num: 1, den: 50, base: 50 },
  '59.94': { num: 1001, den: 60000, base: 60 },
  '60': { num: 1, den: 60, base: 60 },
};

export const rateOf = (fps) => {
  const rate = FRAME_RATES[String(fps)];
  if (!rate) throw new Error(`Frame rate ${fps} is not one Resolve timelines use.`);
  return rate;
};

/**
 * Frames from midnight for a non-drop timecode "HH:MM:SS:FF" (";" accepted
 * as the last separator). Null for anything that isn't one at this rate.
 */
export const timecodeFrames = (timecode, fps) => {
  const { base } = rateOf(fps);
  const m = /^(\d{1,2})[:.](\d{2})[:.](\d{2})[:;.](\d{2,3})$/.exec(String(timecode || '').trim());
  if (!m) return null;
  const [h, min, s, f] = m.slice(1).map(Number);
  if (min > 59 || s > 59 || f >= base || h > 23) return null;
  return ((h * 60 + min) * 60 + s) * base + f;
};

/** Seconds of `frames` frames at this rate. */
export const framesToSeconds = (frames, fps) => {
  const { num, den } = rateOf(fps);
  return (frames * num) / den;
};

/** An FCPXML time for `frames` frames: a rational, exact at every rate. */
export const fcpTime = (frames, fps) => {
  const { num, den } = rateOf(fps);
  if (frames === 0) return '0s';
  return den === 1 ? `${frames * num}s` : `${frames * num}/${den}s`;
};

const toFrames = (seconds, fps, round = Math.round) => {
  const { num, den } = rateOf(fps);
  return round((seconds * den) / num);
};

/**
 * Cuts one track's file into a clip per line, on frame boundaries, edge to
 * edge: each cut falls halfway between a line's last word and the next one's
 * first, the first clip starts at 0 and the last ends at the file's end. So
 * the clips together play the file exactly as it is: nothing between lines
 * is dropped, and each line can still be moved on its own in Resolve.
 *
 * `lines`: { start, end, name, note? } in seconds, any order. Lines too close
 * to fit a frame of their own join the clip before them.
 */
export const partitionClips = (lines, duration, fps) => {
  const total = toFrames(duration, fps, Math.floor);
  const placed = lines
    .filter((l) => Number.isFinite(l.start) && Number.isFinite(l.end) && l.end > l.start)
    .sort((a, b) => a.start - b.start);
  if (total < 1 || placed.length === 0) return [];
  const clips = [];
  let from = 0;
  placed.forEach((line, i) => {
    const next = placed[i + 1];
    const to = next ? Math.min(total, toFrames((line.end + next.start) / 2, fps)) : total;
    const notes = line.note ? [{ at: toFrames(line.start, fps), note: line.note }] : [];
    if (to <= from) {
      // No frame of its own: it plays inside the clip before it.
      const prev = clips[clips.length - 1];
      if (prev) prev.notes.push(...notes);
      return;
    }
    clips.push({ name: line.name, from, to, notes });
    from = to;
  });
  // A line that ended up with no frame at the very start still has its audio in the next clip.
  if (clips.length && clips[clips.length - 1].to < total) clips[clips.length - 1].to = total;
  return clips;
};

const xml = (text) =>
  String(text ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** The FRAME_RATES key for a rate ffmpeg reports ("25", "29.97", "23.98"), or null when Resolve has no such timeline rate. */
export const rateFromFps = (fps) => {
  const value = Number(fps);
  if (!Number.isFinite(value) || value <= 0) return null;
  // The nearest one: 23.98 is 23.976, not 24.
  const [best] = Object.entries(FRAME_RATES)
    .map(([key, r]) => [key, Math.abs(r.den / r.num - value)])
    .sort((a, b) => a[1] - b[1]);
  return best && best[1] < 0.015 ? best[0] : null;
};

/**
 * What ffmpeg says about a media file (its `-i` report): length, the first
 * video stream's size and rate, the first audio stream's rate and channels,
 * and a start timecode if the file carries one. Fields it doesn't find are null.
 */
export const parseMediaInfo = (text) => {
  const report = String(text || '');
  const dur = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(report);
  const videoLine = report.split(/\r?\n/).find((l) => /Stream #.*: Video:/.test(l) && !/attached pic/.test(l)) || null;
  const audioLine = report.split(/\r?\n/).find((l) => /Stream #.*: Audio:/.test(l)) || null;
  const size = videoLine && /\b(\d{2,5})x(\d{2,5})\b/.exec(videoLine);
  const fps = videoLine && (/(\d+(?:\.\d+)?) fps/.exec(videoLine) || /(\d+(?:\.\d+)?) tbr/.exec(videoLine));
  const channels = audioLine
    ? /\bmono\b/.test(audioLine)
      ? 1
      : /\bstereo\b/.test(audioLine)
        ? 2
        : /\b7\.1\.4\b/.test(audioLine) ? 12
        : /\b7\.1\.2\b|\b5\.1\.4\b/.test(audioLine) ? 10
        : /\b7\.1\b|\b5\.1\.2\b/.test(audioLine) ? 8
        : /\b5\.1\b/.test(audioLine)
          ? 6
          : Number(/(\d+) channels/.exec(audioLine)?.[1]) || 2
    : null;
  const tc = /timecode\s*:\s*(\d{2}:\d{2}:\d{2}[:;.]\d{2})/.exec(report);
  return {
    duration: dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : null,
    hasVideo: Boolean(videoLine),
    width: size ? Number(size[1]) : null,
    height: size ? Number(size[2]) : null,
    fps: fps ? Number(fps[1]) : null,
    rate: fps ? rateFromFps(fps[1]) : null,
    hasAudio: Boolean(audioLine),
    sampleRate: audioLine ? Number(/(\d+) Hz/.exec(audioLine)?.[1]) || 48000 : null,
    channels,
    timecode: tc ? tc[1] : null,
  };
};

// A single linked picture and mix for effects that editable FCPXML cannot express.
export function renderedTimeline(file, info) {
  if (!info.hasVideo || !info.rate || !info.width || !info.height || !(info.duration > 0))
    throw new Error('Choose a supported Resolve frame rate and export again.');
  const { num, den } = rateOf(info.rate);
  const duration = fcpTime(Math.max(1, Math.round(info.duration * den / num)), info.rate);
  const start = fcpTime(timecodeFrames(info.timecode, info.rate) ?? 0, info.rate);
  const name = xml(path.basename(file));
  const audio = info.hasAudio ? ` hasAudio="1" audioSources="1" audioChannels="${info.channels}" audioRate="${info.sampleRate}"` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" name="Dhvani ${info.height}p${info.rate}" frameDuration="${fcpTime(1, info.rate)}" width="${info.width}" height="${info.height}"/>
    <asset id="r2" name="${name}" start="${start}" duration="${duration}" format="r1" hasVideo="1"${audio}>
      <media-rep kind="original-media" src="${xml(pathToFileURL(file).href)}"/>
    </asset>
  </resources>
  <library><event name="Dhvani"><project name="${name}">
    <sequence format="r1" duration="${duration}" tcStart="0s" tcFormat="NDF">
      <spine><asset-clip ref="r2" name="${name}" offset="0s" start="${start}" duration="${duration}"/></spine>
    </sequence>
  </project></event></library>
</fcpxml>`;
}

/** An FCPXML time for a frame count that may have a fraction (a sped-up clip's source end): to a hundredth of a frame. */
export const fcpTimeFraction = (frames, fps) => {
  if (Math.abs(frames - Math.round(frames)) < 1e-6) return fcpTime(Math.round(frames), fps);
  const { num, den } = rateOf(fps);
  return `${Math.round(frames * 100) * num}/${den * 100}s`;
};

const dec = (n) => String(Math.round(n * 10000) / 10000);

/** How much faster than its file a sound part plays: 1 unless set, kept within 0.25–4. */
const soundSpeed = (part) => Math.min(4, Math.max(0.25, Number(part.speed) || 1));

/**
 * A V2+ clip's settings as FCPXML asks for them, in the DTD's order (timeMap,
 * adjust-crop, adjust-transform, adjust-blend); none for a clip that uses none.
 * `from` and `len` are its in point (in its asset's time) and its length on
 * the timeline, in timeline frames; `picture` the timeline's frame.
 *
 * Returns { start, lines }: `start` is the clip's start attribute, in frames
 * of its own (retimed) time, and `lines` its settings.
 *
 * - Speed: the timeMap runs from the file's first frame (clip time 0) at the
 *   clip's speed, and the clip starts where that reaches its in point. Resolve
 *   reads only that form: it takes the in point as `start` × the slope and
 *   ignores the timeMap's values (21.2, 2026-12-03: a map starting at the in
 *   point came in from the file's first frame).
 * - Freeze: the map runs at 1× from the file's start to the held frame, then
 *   holds it; the clip starts at the held frame. A map that only holds showed
 *   the file's first frame in Resolve.
 * - Crop: trim mode, each side a percentage of the frame height (Apple's
 *   unit), measured on the clip fitted into the timeline's frame.
 * - Position: also a percentage of the frame height, from the middle, y up;
 *   Dhvani's x, y are shares of the frame's width and height, y down.
 *   Rotation: degrees counter-clockwise (Dhvani's turn clockwise). Scale:
 *   the zoom, after Resolve fits the clip in the frame as Dhvani does.
 * - Opacity: adjust-blend's amount, 0–1. `fadeIn` / `fadeOut` (frames) ramp
 *   it from and to clear with keyframes in the clip's own time, as Dhvani's
 *   preview does: how a sped-up or frozen clip fades, since Resolve nests one
 *   with a Cross Dissolve in a compound clip.
 * - Keyframes (`clip.keys`, seconds from the clip's start on the timeline;
 *   `toFrames` turns seconds into timeline frames): each keyed setting as a
 *   keyframeAnimation in the clip's own time, position from x and y at
 *   either one's keyframe times; opacity keys times the fades.
 */
export const clipAdjustments = (clip, { from, len, picture, t, assetStart = 0, fadeIn = 0, fadeOut = 0, toFrames = null, frameView = null }) => {
  const look = clipLook(clip);
  // With Video edit's Frame the timeline is its window (`frameView.view`): Resolve fits each clip in
  // that, so the zoom is scaled back to the size it had in the whole picture, and every clip moves as
  // the window does (`frameView.shiftAt(s)`: pixels of the picture, s seconds into the clip).
  const view = frameView?.view ?? picture;
  const out = [];
  const speed = clip.freeze ? 0 : Math.min(4, Math.max(0.25, Number(clip.speed) || 1));
  let start = from;
  if (clip.freeze) {
    start = from - assetStart;
    out.push('<timeMap>', `  <timept time="0s" value="${t(assetStart)}" interp="linear"/>`);
    if (start > 0) out.push(`  <timept time="${t(start)}" value="${t(from)}" interp="linear"/>`);
    out.push(`  <timept time="${t(start + len)}" value="${t(from)}" interp="linear"/>`, '</timeMap>');
  } else if (Math.abs(speed - 1) > 0.0005) {
    start = (from - assetStart) / speed;
    out.push('<timeMap>', `  <timept time="0s" value="${t(assetStart)}" interp="linear"/>`, `  <timept time="${t(start + len)}" value="${t(assetStart + (start + len) * speed)}" interp="linear"/>`, '</timeMap>');
  }
  const { left, right, top, bottom } = look.crop;
  const keys = toFrames ? clip.keys || null : null;
  // A keyframe's time in the clip's own time, from seconds after its start on the timeline.
  const own = (seconds) => start + Math.min(len, Math.max(0, toFrames(seconds)));
  // Keyframe times; between an eased (or held) keyframe and the next, more points, so Resolve's straight lines follow the curve.
  const frame = toFrames ? 1 / Math.max(1, toFrames(1)) : 1 / 25;
  const timesOf = (...params) => {
    const times = new Set(params.flatMap((p) => keys?.[p]?.map((k) => k.t) ?? []));
    for (const p of params) {
      const list = keys?.[p] ?? [];
      for (let n = 0; n + 1 < list.length; n++) {
        const a = list[n];
        const b = list[n + 1];
        if (!a.e || a.e === 'linear' || !(b.t - a.t > frame * 2)) continue;
        if (a.e === 'hold') times.add(b.t - frame);
        else {
          const steps = Math.min(24, Math.max(2, Math.round((b.t - a.t) / 0.2)));
          for (let i = 1; i < steps; i++) times.add(a.t + ((b.t - a.t) * i) / steps);
        }
      }
    }
    return [...times].sort((a, b) => a - b);
  };
  const cropKeyed = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some((p) => keys?.[p]?.length > 0);
  if (cropKeyed || left > 0 || right > 0 || top > 0 || bottom > 0) {
    const size = clip.info?.width > 0 && clip.info?.height > 0 ? { width: clip.info.width, height: clip.info.height } : picture;
    const { w, h } = layerPlacement(look, size, view);
    const pct = (share, side) => dec(((Math.min(0.45, Math.max(0, share)) * side) / view.height) * 100);
    if (cropKeyed) {
      const sides = [
        ['left', 'cropLeft', left, w],
        ['top', 'cropTop', top, h],
        ['right', 'cropRight', right, w],
        ['bottom', 'cropBottom', bottom, h],
      ];
      const first = Math.min(...sides.flatMap(([, p]) => keys?.[p]?.map((k) => k.t) ?? []));
      out.push(
        '<adjust-crop mode="trim">',
        `  <trim-rect ${sides.map(([name, p, plain, side]) => `${name}="${pct(keyValue(keys?.[p], first, plain), side)}"`).join(' ')}>`,
        ...sides
          .filter(([, p]) => keys?.[p]?.length > 0)
          .flatMap(([name, p, plain, side]) => [
            `    <param name="${name}">`,
            '      <keyframeAnimation>',
            ...timesOf(p).map((s) => `        <keyframe time="${t(own(s))}" value="${pct(keyValue(keys[p], s, plain), side)}"/>`),
            '      </keyframeAnimation>',
            '    </param>',
          ]),
        '  </trim-rect>',
        '</adjust-crop>'
      );
    } else out.push('<adjust-crop mode="trim">', `  <trim-rect left="${pct(left, w)}" top="${pct(top, h)}" right="${pct(right, w)}" bottom="${pct(bottom, h)}"/>`, '</adjust-crop>');
  }
  const { zoom, x, y, rotation } = look.transform;
  const animation = (name, times, value) => [
    `  <param name="${name}">`,
    '    <keyframeAnimation>',
    ...times.map((s) => `      <keyframe time="${t(own(s))}" value="${value(s)}"/>`),
    '    </keyframeAnimation>',
    '  </param>',
  ];
  // How much bigger than Resolve's fit in the window the clip was in the whole picture.
  const own0 = clip.info?.width > 0 && clip.info?.height > 0 ? { width: clip.info.width, height: clip.info.height } : picture;
  const fitBack = frameView ? Math.min(picture.width / own0.width, picture.height / own0.height) / Math.min(view.width / own0.width, view.height / own0.height) : 1;
  const shift = (s) => (frameView ? frameView.shiftAt(s) : { dx: 0, dy: 0 });
  const posOf = (s) => {
    const { dx, dy } = shift(s);
    return `${dec(((keyValue(keys?.x, s, x) * picture.width + dx) / view.height) * 100)} ${dec((-(keyValue(keys?.y, s, y) * picture.height + dy) / view.height) * 100)}`;
  };
  const scaleOf = (s) => `${dec(keyValue(keys?.zoom, s, zoom) * fitBack)} ${dec(keyValue(keys?.zoom, s, zoom) * fitBack)}`;
  const turnOf = (s) => dec(-keyValue(keys?.rotation, s, rotation));
  const windowTimes = toFrames && frameView?.times?.length ? frameView.times : [];
  const positionTimes = windowTimes.length ? [...new Set([...timesOf('x', 'y'), ...windowTimes, ...(keys?.x?.length || keys?.y?.length ? [] : [0])])].sort((a, b) => a - b) : timesOf('x', 'y');
  const keyed = { position: positionTimes, scale: timesOf('zoom'), rotation: timesOf('rotation') };
  const moving = keyed.position.length > 0 || keyed.scale.length > 0 || keyed.rotation.length > 0;
  if (moving) {
    const first = Math.min(...[...keyed.position, ...keyed.scale, ...keyed.rotation]);
    out.push(
      `<adjust-transform position="${posOf(first)}" scale="${scaleOf(first)}" rotation="${turnOf(first)}">`,
      ...(keyed.position.length > 0 ? animation('position', keyed.position, posOf) : []),
      ...(keyed.scale.length > 0 ? animation('scale', keyed.scale, scaleOf) : []),
      ...(keyed.rotation.length > 0 ? animation('rotation', keyed.rotation, turnOf) : []),
      '</adjust-transform>'
    );
  } else if (frameView || Math.abs(zoom - 1) > 0.00005 || x !== 0 || y !== 0 || rotation !== 0) {
    out.push(`<adjust-transform position="${posOf(0)}" scale="${scaleOf(0)}" rotation="${dec(-rotation)}"/>`);
  }
  const opacityKeys = keys?.opacity?.length > 0 ? keys.opacity : null;
  const fades = fadeIn > 0 || fadeOut > 0;
  if (opacityKeys) {
    // Opacity keyframes, times the fades at the fades' own corners (own time, frames).
    const fade = (f) => (fadeIn > 0 && f < start + fadeIn ? Math.max(0, (f - start) / fadeIn) : 1) * (fadeOut > 0 && f > start + len - fadeOut ? Math.max(0, (start + len - f) / fadeOut) : 1);
    const at = new Map();
    for (const s of timesOf('opacity')) at.set(own(s), s);
    const backTo = (f) => (f - start) / Math.max(1e-9, toFrames(1));
    if (fadeIn > 0) for (const f of [start, start + fadeIn]) if (!at.has(f)) at.set(f, backTo(f));
    if (fadeOut > 0) for (const f of [start + len - fadeOut, start + len]) if (!at.has(f)) at.set(f, backTo(f));
    const points = [...at.entries()].sort((a, b) => a[0] - b[0]);
    out.push(
      `<adjust-blend amount="${dec(keyValue(opacityKeys, points[0][1], look.opacity))}">`,
      '  <param name="amount">',
      '    <keyframeAnimation>',
      ...points.map(([f, s]) => `      <keyframe time="${t(f)}" value="${dec(Math.min(1, Math.max(0, keyValue(opacityKeys, s, look.opacity))) * fade(f))}"/>`),
      '    </keyframeAnimation>',
      '  </param>',
      '</adjust-blend>'
    );
  } else if (fades) {
    const keys = [];
    if (fadeIn > 0) keys.push([start, 0], [start + fadeIn, look.opacity]);
    if (fadeOut > 0) keys.push([start + len - fadeOut, look.opacity], [start + len, 0]);
    out.push(
      `<adjust-blend amount="${dec(look.opacity)}">`,
      '  <param name="amount">',
      '    <keyframeAnimation>',
      ...keys.map(([at, value]) => `      <keyframe time="${t(at)}" value="${dec(value)}"/>`),
      '    </keyframeAnimation>',
      '  </param>',
      '</adjust-blend>'
    );
  } else if (look.opacity < 1) out.push(`<adjust-blend amount="${dec(look.opacity)}"/>`);
  return { start, lines: out };
};

/** Final Cut's Cross Dissolve; Resolve brings it in as its own Cross Dissolve. */
export const CROSS_DISSOLVE_UID = 'FxPlug:4731E73A-8DAC-4113-9A30-AE85B1761265';
/** Final Cut's Fade To Color; Resolve's importer reads it by name as its Dip To Color Dissolve. */
export const FADE_TO_COLOR_UID = '.../Transitions.localized/Dissolves.localized/Fade To Color.localized/Fade To Color.motr';

/**
 * V2+ clips as Resolve gets them, in timeline frames: each track's clips in
 * time order, clips joined by a cross dissolve in one chain, a fade in or out
 * at a chain's ends. `storyline` is false for a lone clip with neither.
 *
 * Resolve, like Final Cut, centres a transition on its edit. So a fade's edit
 * sits half the fade inside the clip: the clip starts that much later in its
 * file (and a fade out ends it that much sooner), and the dissolve from the
 * clear gap shows the clip from its own first frame, as Dhvani does. A cross
 * dissolve takes half its length from each side's file past the cut, so it is
 * only as long as both files have; no transition takes more than its clips
 * have. Each clip: { clip, at, len, from (its asset's frame), fadeIn,
 * fadeOut, dissolve (with the clip before) }, the last three as halves.
 *
 * Resolve nests a storyline holding a sped-up or frozen clip in a compound
 * clip (21.2, 2026-12-03). So such a clip on its own fades by opacity
 * keyframes instead (`keyIn` / `keyOut`, whole fades in frames) and stays a
 * plain clip; one joined by a cross dissolve still goes in a storyline, and
 * `nested` says Resolve will show that chain as one compound clip.
 */
export const insertChains = (pictures, { near, frames }) => {
  const items = [...pictures]
    .sort((a, b) => a.track - b.track || a.start - b.start)
    .map((clip) => {
      // A picture (PNG, JPEG) is one frame for as long as its clip: no in point, speed or end.
      const image = clip.info?.image === true;
      const speed = image ? 1 : clip.freeze ? 0 : Math.min(4, Math.max(0.25, Number(clip.speed) || 1));
      const len = Math.max(1, near(clip.length));
      const into = image ? 0 : near(clip.from);
      const fileLen = frames(clip.info?.duration || 0);
      return {
        clip: image ? { ...clip, from: 0, speed: 1, freeze: false } : clip,
        image,
        retimed: !image && (speed === 0 || Math.abs(speed - 1) > 0.0005),
        at: near(clip.start),
        len,
        from: image ? 0 : (clip.info?.start || 0) + into,
        speed,
        // Timeline frames of its file before the in point and after the out point (a freeze holds one frame: no end).
        before: speed === 0 || image ? Infinity : Math.floor(into / speed),
        after: speed === 0 || image ? Infinity : Math.floor(Math.max(0, fileLen - into - len * speed) / speed),
        fadeIn: 0,
        fadeOut: 0,
        dissolve: 0,
        keyIn: 0,
        keyOut: 0,
      };
    });
  const chains = [];
  for (const c of items) {
    const prev = chains.length > 0 ? chains[chains.length - 1].clips.at(-1) : null;
    if (prev && prev.clip.track === c.clip.track && Math.abs(prev.at + prev.len - c.at) <= 1 && (Number(c.clip.dissolve) || 0) > 0) {
      const half = Math.floor(Math.min(near(c.clip.dissolve) / 2, prev.after, c.before, prev.len / 2, c.len / 2));
      if (half >= 1) {
        c.dissolve = half;
        chains[chains.length - 1].clips.push(c);
        continue;
      }
    }
    chains.push({ clips: [c] });
  }
  for (const chain of chains) {
    const first = chain.clips[0];
    const last = chain.clips.at(-1);
    if (first === last && first.retimed) {
      let keyIn = near(first.clip.fadeIn || 0);
      let keyOut = near(first.clip.fadeOut || 0);
      if (keyIn + keyOut > first.len) {
        const k = first.len / (keyIn + keyOut);
        keyIn = Math.floor(keyIn * k);
        keyOut = Math.floor(keyOut * k);
      }
      first.keyIn = keyIn;
      first.keyOut = keyOut;
      chain.storyline = false;
      chain.nested = false;
      continue;
    }
    let fadeIn = Math.floor(near(first.clip.fadeIn || 0) / 2);
    let fadeOut = Math.floor(near(last.clip.fadeOut || 0) / 2);
    // A fade uses twice its half of the clip (its edit sits inside, and the transition past it).
    if (first === last) {
      const want = 2 * (fadeIn + fadeOut);
      if (want > first.len) {
        const k = first.len / want;
        fadeIn = Math.floor(fadeIn * k);
        fadeOut = Math.floor(fadeOut * k);
      }
    } else {
      fadeIn = Math.min(fadeIn, Math.floor((first.len - chain.clips[1].dissolve) / 2));
      fadeOut = Math.min(fadeOut, Math.floor((last.len - last.dissolve) / 2));
    }
    if (fadeIn > 0) {
      first.at += fadeIn;
      first.len -= fadeIn;
      if (!first.image) first.from += Math.round(fadeIn * first.speed);
      first.fadeIn = fadeIn;
    }
    if (fadeOut > 0) {
      last.len -= fadeOut;
      last.fadeOut = fadeOut;
    }
    chain.storyline = chain.clips.length > 1 || fadeIn > 0 || fadeOut > 0;
    chain.nested = chain.storyline && chain.clips.some((c) => c.retimed);
  }
  return chains;
};

/**
 * The FCPXML timeline. `tracks`: { name, file (absolute path), duration
 * (seconds), sampleRate, channels, lines: [{ start, end, name, note? }] }, in
 * track order: the first is the top audio track. Every file starts at the
 * timeline's start timecode, as its `bext` says.
 *
 * `video` (the original's picture on V1) and `guide` (the original's sound
 * on a track of its own, turned off) are { file, duration, start (the file's
 * own first frame, in timeline frames), hasVideo, hasAudio, width, height,
 * rate, sampleRate, channels }; both may be the same file. Without them the
 * timeline is the dub alone, as before.
 *
 * `inserts` are Video edit's clips on V2 and up: { file, info (as `video`,
 * with `start`), track (2 = V2), start (timeline seconds), from (seconds
 * into the file), length (seconds), enabled }. `insertSounds` are their sound
 * as Dhvani plays it: { file, info, lane (0 = the first track under the dub's),
 * name, start, from, to (seconds into the file), speed?, gainDb, enabled }:
 * a Video edit clip's sound or a clip of a track added in Edit timing (music,
 * room tone…), WAVs starting at the timeline's start as their bext says. Each file
 * is one picture asset and one sound asset, however many clips use it.
 */
/**
 * Video edit's cut (V1 trim, seconds of the original) applied to the clips
 * laid over the video: what lies outside it is left out, what crosses its
 * edges is shortened there (its in point moved on as far, at its speed), and
 * everything is moved to start where the cut does. Each kept item is a copy.
 * With `frame` (seconds per frame) the cut and every kept clip's edges fall on
 * whole frames, so nothing kept runs a frame past the cut's end.
 */
export const cutClips = ({ inserts = [], insertSounds = [], stills = [] }, cut, frame = 0) => {
  if (!cut) return { inserts, insertSounds, stills };
  const snap = frame > 0 ? (x) => Math.round(x / frame) * frame : (x) => x;
  const from = snap(Math.max(0, Number(cut.start) || 0));
  const to = Number.isFinite(Number(cut.end)) && Number(cut.end) > from ? snap(Number(cut.end)) : Infinity;
  const near0 = (x) => Math.round(x * 1e6) / 1e6;
  const span = (start, length) => {
    const a = Math.max(snap(start), from);
    const b = Math.min(snap(start + length), to);
    if (b - a <= Math.max(1e-6, frame / 2)) return null;
    // How far into the clip the cut starts it; under half a frame is only rounding.
    const head = a - start > Math.max(1e-6, frame / 2) ? a - start : 0;
    return { head, start: near0(a - from), length: near0(b - a) };
  };
  const shiftKeys = (keys, by) =>
    keys ? Object.fromEntries(Object.entries(keys).map(([p, list]) => [p, list.map((k) => ({ ...k, t: near0(k.t - by) }))])) : keys;
  return {
    inserts: inserts.flatMap((clip) => {
      const kept = span(clip.start, clip.length);
      if (!kept) return [];
      const speed = clip.freeze ? 0 : Math.min(4, Math.max(0.25, Number(clip.speed) || 1));
      return [{
        ...clip,
        start: kept.start,
        length: kept.length,
        from: near0(clip.from + kept.head * speed),
        ...(kept.head > 0 && { fadeIn: 0, dissolve: 0 }),
        ...(snap(clip.start + clip.length) > to && { fadeOut: 0 }),
        ...(clip.keys && kept.head > 0 && { keys: shiftKeys(clip.keys, kept.head) }),
      }];
    }),
    insertSounds: insertSounds.flatMap((part) => {
      const speed = soundSpeed(part);
      const kept = span(part.start, (part.to - part.from) / speed);
      if (!kept) return [];
      const inAt = part.from + kept.head * speed;
      return [{ ...part, start: kept.start, from: near0(inAt), to: near0(inAt + kept.length * speed) }];
    }),
    stills: stills.flatMap((still) => {
      const kept = span(still.start, still.length);
      if (!kept) return [];
      return [{ ...still, start: kept.start, length: kept.length, ...(kept.head > 0 && { fadeIn: 0 }), ...(snap(still.start + still.length) > to && { fadeOut: 0 }) }];
    }),
  };
};

/**
 * The stretches of the original Video edit's cut keeps (seconds): its start to its end, less the
 * V1 pieces left out in between (`cut.removed`). One stretch, from 0 with no end, without a cut.
 */
export const cutSegments = (cut) => {
  if (!cut) return [{ start: 0, end: Infinity }];
  const from = Math.max(0, Number(cut.start) || 0);
  const to = Number.isFinite(Number(cut.end)) && Number(cut.end) > from ? Number(cut.end) : Infinity;
  const gaps = (Array.isArray(cut.removed) ? cut.removed : [])
    .map((r) => ({ start: Number(r?.start), end: Number(r?.end) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const out = [];
  let at = from;
  for (const gap of gaps) {
    if (gap.start > at) out.push({ start: at, end: Math.min(gap.start, to) });
    at = Math.max(at, gap.end);
  }
  if (to > at) out.push({ start: at, end: to });
  return out.filter((seg) => seg.end - seg.start > 1e-6);
};

/** Video edit's Frame shapes, width over height (services/videoFrame.ts). */
const FRAME_RATIO = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 };

/** The window a Frame keeps of a `width` × `height` picture: as large as fits, even numbers (services/videoFrame.ts cropSize). */
export const frameWindow = (video, ratio) => {
  const r = FRAME_RATIO[ratio];
  const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
  if (!r) return { width: even(video.width), height: even(video.height) };
  if (r < video.width / video.height) return { width: even(video.height * r), height: even(video.height) };
  return { width: even(video.width), height: even(video.width / r) };
};

/** The window's centre at `t` (seconds on the dub's clock): straight between keyframes, held outside them. */
export const frameCentreAt = (frame, t) => {
  const keys = Array.isArray(frame?.keys) ? frame.keys : [];
  if (keys.length === 0) return { x: Number(frame?.x ?? 0.5), y: Number(frame?.y ?? 0.5) };
  if (t <= keys[0].t) return { x: keys[0].x, y: keys[0].y };
  const last = keys[keys.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  const b = keys.findIndex((k) => k.t > t);
  const a = keys[b - 1];
  const k = keys[b].t > a.t ? (t - a.t) / (keys[b].t - a.t) : 0;
  return { x: a.x + (keys[b].x - a.x) * k, y: a.y + (keys[b].y - a.y) * k };
};

/** How far the whole picture moves so the window's middle is the timeline's middle, in its pixels (x right, y down). */
export const frameShift = (frame, picture, view, t) => {
  const c = frameCentreAt(frame, t);
  const left = Math.min(Math.max(c.x * picture.width - view.width / 2, 0), picture.width - view.width);
  const top = Math.min(Math.max(c.y * picture.height - view.height / 2, 0), picture.height - view.height);
  return { dx: picture.width / 2 - (left + view.width / 2), dy: picture.height / 2 - (top + view.height / 2) };
};

/**
 * Video edit's Frame cleaned: { ratio, x, y, keys: [{ t, x, y }] } with a
 * shape Resolve can have, null for the picture's own shape or none.
 */
export const cleanFrame = (raw) => {
  if (!raw || !FRAME_RATIO[raw.ratio]) return null;
  const unit = (v, d) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : d);
  const keys = Array.isArray(raw.keys)
    ? raw.keys
        .slice(0, 500)
        .filter((k) => Number.isFinite(Number(k?.t)) && Number(k.t) >= 0)
        .map((k) => ({ t: Number(k.t), x: unit(k.x, 0.5), y: unit(k.y, 0.5) }))
        .sort((a, b) => a.t - b.t)
    : [];
  return { ratio: raw.ratio, x: unit(raw.x, 0.5), y: unit(raw.y, 0.5), keys };
};

/** Video edit's V1 Transform cleaned: { transform, keys } with finite numbers, or null when it changes nothing. */
export const cleanTransform = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const transform = { zoom: Math.min(20, Math.max(0.05, n(raw.zoom, 1))), x: n(raw.x, 0), y: n(raw.y, 0), rotation: n(raw.rotation, 0) };
  const keys = {};
  for (const p of ['zoom', 'x', 'y', 'rotation', 'opacity']) {
    const list = Array.isArray(raw.keys?.[p])
      ? raw.keys[p]
          .slice(0, 500)
          .filter((k) => Number.isFinite(Number(k?.t)) && Number.isFinite(Number(k?.v)))
          .map((k) => ({ t: Number(k.t), v: Number(k.v), ...(['in', 'out', 'inOut', 'hold'].includes(k.e) && { e: k.e }) }))
          .sort((a, b) => a.t - b.t)
      : [];
    if (list.length > 0) keys[p] = list;
  }
  const still = Math.abs(transform.zoom - 1) < 0.00005 && transform.x === 0 && transform.y === 0 && transform.rotation === 0;
  if (still && Object.keys(keys).length === 0) return null;
  return { transform, ...(Object.keys(keys).length > 0 && { keys }) };
};

/** V1's fades as Dhvani placed them (services/v1Fades.ts), checked. */
const fadesPlaced = (raw) =>
  (Array.isArray(raw) ? raw.slice(0, 4000) : [])
    .map((f) => ({ side: f?.side === 'out' ? 'out' : 'in', start: Number(f?.start), end: Number(f?.end), until: Number(f?.until) }))
    .filter((f) => [f.start, f.end, f.until].every(Number.isFinite) && f.end > f.start && f.until >= f.end);

/**
 * V1's fades over `len` seconds from `clock` as opacity keyframes (seconds
 * from there), or null with none there. A frame before each corner is keyed
 * too, so a cut from black to a picture stays a cut.
 */
export const fadeKeys = (fades, clock, len, frame) => {
  const on = fades.filter((f) => f.until > clock + frame / 2 && f.start < clock + len - frame / 2);
  if (on.length === 0) return null;
  const level = (t) =>
    on.reduce((all, f) => {
      if (t < f.start - 1e-6 || t >= f.until - 1e-6) return all;
      const share = Math.min(1, Math.max(0, (t - f.start) / (f.end - f.start)));
      return all * (f.side === 'in' ? share : 1 - share);
    }, 1);
  const times = new Map([0, len].map((s) => [Math.round(s / frame), s]));
  for (const f of on) for (const at of [f.start, f.end, f.until]) for (const s of [at - clock - frame, at - clock]) if (s > 0 && s < len) times.set(Math.round(s / frame), s);
  // At its very end a stretch is what its last moment was, not what comes after it.
  return [...times.values()].sort((a, b) => a - b).map((s) => ({ t: s, v: Math.round(level(clock + (s >= len ? len - 1e-5 : s)) * 1e4) / 1e4 }));
};

export const buildFcpxml = ({ title, fps, startTimecode = '01:00:00:00', width = 1920, height = 1080, tracks, video = null, guide = null, inserts = [], insertSounds = [], stills = [], lead = 0, cut = null, runs = null, soundRuns = null, videoTransform = null, frame = null, onNote = null }) => {
  const startFrames = timecodeFrames(startTimecode, fps);
  if (startFrames === null) throw new Error(`"${startTimecode}" is not a timecode at ${fps} fps.`);
  const t = (frames) => fcpTime(frames, fps);
  const frames = (seconds) => toFrames(seconds || 0, fps, Math.floor);
  const near = (seconds) => toFrames(seconds || 0, fps, Math.round);
  const frameSeconds = rateOf(fps).num / rateOf(fps).den;
  // The cut in frames of the original, as the stretches it keeps: each is read from s to e of the
  // video, the guide and the dub's files, and comes at p frames into the timeline, right after the
  // one before it (V1 pieces cut away in Video edit close up; one stretch without them).
  const segs = [];
  for (const seg of cutSegments(cut)) {
    const s = Math.max(0, near(seg.start));
    const e = seg.end === Infinity ? Infinity : near(seg.end);
    if (!(e > s)) continue;
    const prev = segs[segs.length - 1];
    segs.push({ s, e, p: prev ? prev.p + (prev.e - prev.s) : 0, start: seg.start, end: seg.end });
  }
  if (segs.length === 0) segs.push({ s: 0, e: Infinity, p: 0, start: 0, end: Infinity });
  // The clips laid over the video: those inside each stretch, moved to where it comes.
  if (cut) {
    const moved = { inserts: [], insertSounds: [], stills: [] };
    for (const seg of segs) {
      const part = cutClips({ inserts, insertSounds, stills }, { start: seg.start, end: seg.end }, frameSeconds);
      const by = seg.p * frameSeconds;
      const shift = (x) => (by > 0 ? { ...x, start: Math.round((x.start + by) * 1e6) / 1e6 } : x);
      moved.inserts.push(...part.inserts.map(shift));
      moved.insertSounds.push(...part.insertSounds.map(shift));
      moved.stills.push(...part.stills.map(shift));
    }
    ({ inserts, insertSounds, stills } = moved);
  }
  const kept = (len) => segs.reduce((sum, seg) => sum + Math.max(0, Math.min(len, seg.e) - seg.s), 0);
  const keptAll = segs.reduce((sum, seg) => sum + (seg.e - seg.s), 0);
  // V1's pieces rearranged in Video edit: stretches of the file, each where it is on the timeline. Unset, all of it from 0.
  const inFrames = (list) => runSettings(list)?.map((run) => ({ at: near(run.at), end: near(run.at + run.to - run.from), from: near(run.from) })) ?? null;
  const pieces = inFrames(runs);
  // Its sound, where that is cut apart from the picture (J and L cuts).
  const soundPieces = inFrames(soundRuns) ?? pieces;
  /** A file `len` frames long that plays with V1, inside one stretch of the cut: where each part goes (frames of the project) and what it reads. */
  const withV1 = (len, seg, list = pieces) =>
    (list ?? [{ at: 0, end: len, from: 0 }]).flatMap((p) => {
      const s = Math.max(seg.s, p.at);
      const e = Math.min(seg.e, p.end, p.at + len - p.from);
      return e > s ? [{ at: seg.p + s - seg.s, len: e - s, from: p.from + s - p.at }] : [];
    });
  const videoFrames = video ? (pieces ? Math.max(1, ...pieces.map((p) => p.end)) : frames(video.duration)) : 0;
  const videoLen = video ? Math.max(1, kept(videoFrames)) : 0;
  // The project's lead-in: this many frames of nothing before the video, every clip as much later.
  const leadF = Math.max(0, near(lead));
  // With a cut nothing runs past its end.
  const length = leadF + Math.min(keptAll, Math.max(
    1,
    ...tracks.map((tr) => kept(frames(tr.duration))),
    videoLen,
    guide ? kept(soundPieces ? Math.max(1, ...soundPieces.map((p) => p.end)) : frames(guide.duration)) : 0,
    ...inserts.map((clip) => near(clip.start) + Math.max(1, near(clip.length))),
    ...insertSounds.map((part) => near(part.start) + Math.max(1, near((part.to - part.from) / soundSpeed(part)))),
    ...stills.map((still) => near(still.start) + Math.max(1, near(still.length)))
  ));
  const picture = video ? { width: video.width || width, height: video.height || height } : { width, height };
  // Video edit's Frame (9:16…): the timeline is its window; every picture under the texts moves as the window does.
  const framed = cleanFrame(frame);
  const view = framed ? frameWindow(picture, framed.ratio) : picture;
  /** Seconds on the dub's clock for a frame into the project (after the lead-in): through the cut's stretches. */
  const clockAt = (at) => {
    const seg = segs.find((g) => at < g.p + (g.e - g.s)) || segs[segs.length - 1];
    return (seg.s + (at - seg.p)) * frameSeconds;
  };
  /**
   * The window for a clip `at` frames into the project, `len` frames long: its shift at s seconds
   * into the clip, and the window's keyframes inside it (seconds into the clip). Null without a Frame.
   */
  const windowFor = (at, len) => {
    if (!framed) return null;
    const seg = segs.find((g) => at < g.p + (g.e - g.s)) || segs[segs.length - 1];
    // A moving window: a point at each of its keyframes inside the clip and at the clip's two ends, straight between, as Dhvani glides it.
    const end = len * frameSeconds;
    const inside = framed.keys.map((k) => (seg.p + (k.t / frameSeconds - seg.s) - at) * frameSeconds).filter((s) => s > 1e-6 && s < end - 1e-6);
    const times = framed.keys.length > 1 ? [0, ...inside, end] : [];
    return { view, times, shiftAt: (s) => frameShift(framed, picture, view, clockAt(at) + s) };
  };

  // The original's picture and its sound are separate assets, even from one file: Resolve
  // ignores srcEnable and brings in every stream an asset declares (checked on 21.2, 2026-11-26),
  // so one shared asset put the picture in twice and left the original's sound playing on A1.
  const media = [];
  const addMedia = (m, part) => {
    const id = `s${media.length + 1}`;
    media.push({ ...m, id, part });
    return id;
  };
  const videoId = video ? addMedia(video, 'picture') : null;
  const guideId = guide ? addMedia(guide, 'sound') : null;
  const ownRate = video?.rate && video.rate !== String(fps) && FRAME_RATES[video.rate] ? video.rate : null;
  const formats = [`    <format id="r1" name="${xml(`Dhvani ${view.height}p${fps}`)}" frameDuration="${t(1)}" width="${view.width}" height="${view.height}"/>`];
  if (ownRate) formats.push(`    <format id="r2" name="${xml(`Dhvani ${picture.height}p${ownRate}`)}" frameDuration="${fcpTime(1, ownRate)}" width="${picture.width}" height="${picture.height}"/>`);
  // Inserted videos: one format for each size and rate that isn't the timeline's, one asset per file and part.
  const formatIds = new Map();
  const formatFor = (info) => {
    const w = info.width || width;
    const h = info.height || height;
    // A picture: a still format with no rate of its own, as the Screen page's PNGs.
    if (info.image) {
      const key = `still:${w}x${h}`;
      if (!formatIds.has(key)) {
        const id = `r${formats.length + 1}`;
        formatIds.set(key, id);
        formats.push(`    <format id="${id}" name="FFVideoFormatRateUndefined" width="${w}" height="${h}"/>`);
      }
      return formatIds.get(key);
    }
    const rate = info.rate && FRAME_RATES[info.rate] ? info.rate : String(fps);
    if (w === view.width && h === view.height && rate === String(fps)) return 'r1';
    const key = `${w}x${h}@${rate}`;
    if (!formatIds.has(key)) {
      const id = `r${formats.length + 1}`;
      formatIds.set(key, id);
      formats.push(`    <format id="${id}" name="${xml(`Dhvani ${h}p${rate}`)}" frameDuration="${fcpTime(1, rate)}" width="${w}" height="${h}"/>`);
    }
    return formatIds.get(key);
  };
  const insertAssets = new Map();
  const insertAsset = (file, info, part) => {
    const key = `${part}:${file}`;
    if (!insertAssets.has(key)) insertAssets.set(key, addMedia({ ...info, file, format: part === 'picture' ? formatFor(info) : null }, part));
    return insertAssets.get(key);
  };
  const pictures = inserts.filter((clip) => clip.info?.hasVideo && near(clip.length) > 0).map((clip) => ({ ...clip, ref: insertAsset(clip.file, clip.info, 'picture') }));
  const sounds = insertSounds.filter((part) => part.info?.hasAudio && near(part.to - part.from) > 0).map((part) => ({ ...part, ref: insertAsset(part.file, part.info, 'sound') }));

  // The Screen page's replacements: one picture each (PNG, clear round them), a still with no rate of its own.
  const stillPictures = stills.filter((still) => near(still.length) > 0).map((still, i) => ({ ...still, ref: `p${i + 1}`, format: `rs${i + 1}` }));
  for (const still of stillPictures)
    formats.push(`    <format id="${still.format}" name="FFVideoFormatRateUndefined" width="${still.width || picture.width}" height="${still.height || picture.height}"/>`);

  const assets = tracks.map(
    (track, i) =>
      `    <asset id="a${i + 1}" name="${xml(path.basename(track.file))}" start="${t(startFrames)}" duration="${t(frames(track.duration))}" hasAudio="1" audioSources="1" audioChannels="${track.channels || 1}" audioRate="${track.sampleRate || 48000}">\n` +
      `      <media-rep kind="original-media" src="${xml(pathToFileURL(track.file).href)}"/>\n` +
      `    </asset>`
  );
  for (const still of stillPictures)
    assets.push(
      `    <asset id="${still.ref}" name="${xml(path.basename(still.file))}" start="0s" duration="0s" hasVideo="1" format="${still.format}">\n` +
        `      <media-rep kind="original-media" src="${xml(pathToFileURL(still.file).href)}"/>\n` +
        `    </asset>`
    );
  for (const m of media) {
    const pic = m.part === 'picture' && m.hasVideo ? ` hasVideo="1" format="${m.format || (ownRate ? 'r2' : framed ? formatFor(m) : 'r1')}" hasAudio="0"` : '';
    const sound = m.part === 'sound' && m.hasAudio ? ` hasAudio="1" audioSources="1" audioChannels="${m.channels || 2}" audioRate="${m.sampleRate || 48000}"` : '';
    // A picture's asset has no length, as Resolve reads a still.
    const span = m.image ? 'start="0s" duration="0s"' : `start="${t(m.start || 0)}" duration="${t(Math.max(1, frames(m.duration)))}"`;
    assets.push(
      `    <asset id="${m.id}" name="${xml(path.basename(m.file))}" ${span}${pic}${sound}>\n` +
        `      <media-rep kind="original-media" src="${xml(pathToFileURL(m.file).href)}"/>\n` +
        `    </asset>`
    );
  }

  // The primary storyline: the video when there is one (then a gap if the dub runs longer), else one gap.
  // With a lead-in, a gap that long comes first and the video after it.
  // Each kept stretch of the video is a clip of its own, back to back.
  const videoParts = video
    ? segs.flatMap((seg) => withV1(frames(video.duration), seg).map((p) => ({ kind: 'video', at: leadF + p.at, len: p.len, start: (video.start || 0) + p.from, children: [] })))
    : [];
  if (video && videoParts.length === 0 && !pieces) videoParts.push({ kind: 'video', at: leadF, len: videoLen, start: (video.start || 0) + segs[0].s, children: [] });
  // Gaps before, between (V1's own empty stretches) and after the video's clips.
  const spine = [];
  const gapTo = (from, to) => {
    if (to > from) spine.push({ kind: 'gap', at: from, len: to - from, start: startFrames + from, children: [] });
  };
  let filled = 0;
  for (const part of videoParts) {
    gapTo(filled, part.at);
    spine.push(part);
    filled = part.at + part.len;
  }
  gapTo(filled, length);
  /** The spine element a clip starting `frame` frames into the project (after the lead-in) hangs from, and that frame in its own time. */
  const anchor = (at) => {
    const frame = at + leadF;
    const el = spine.find((e) => frame < e.at + e.len) || spine[spine.length - 1];
    return { el, local: el.start + (frame - el.at) };
  };

  tracks.forEach((track, i) => {
    for (const whole of partitionClips(track.lines, track.duration, fps)) {
      // Only the parts inside the cut's stretches, read from the same place in the file; a line's notes go on its first part.
      const pieces = segs
        .map((seg) => ({ seg, from: Math.max(whole.from, seg.s), to: Math.min(whole.to, seg.e) }))
        .filter((piece) => piece.to > piece.from);
      pieces.forEach(({ seg, from, to }, n) => {
        const clip = { ...whole, from, to, notes: n === 0 ? whole.notes : [] };
        const at = startFrames + clip.from;
        const { el, local } = anchor(seg.p + clip.from - seg.s);
        const attrs = `ref="a${i + 1}" lane="${-(i + 1)}" name="${xml(clip.name)}" offset="${t(local)}" start="${t(at)}" duration="${t(clip.to - clip.from)}" audioRole="dialogue"`;
        if (clip.notes.length === 0) {
          el.children.push(`<asset-clip ${attrs}/>`);
          return;
        }
        const markers = clip.notes.map((note) => {
          const frame = startFrames + Math.min(Math.max(note.at, clip.from), clip.to - 1);
          return `  <marker start="${t(frame)}" duration="${t(1)}" value="${xml(note.note)}"/>`;
      });
      el.children.push([`<asset-clip ${attrs}>`, ...markers, '</asset-clip>'].join('\n'));
      });
    }
  });
  const indent = (text, pad) => text.split('\n').map((l) => pad + l).join('\n');
  // Video clips over the original: V2 is lane 1, V3 lane 2, …; each starts at its in point.
  // A clip that fades, and clips joined by a cross dissolve, go in a storyline of their own on
  // that lane, with Resolve's Cross Dissolve between them (checked on 21.2, 2026-12-03).
  let dissolveId = null;
  let dipId = null;
  for (const chain of insertChains(pictures, { near, frames })) {
    if (chain.nested) onNote?.('A cross dissolve next to a sped-up or frozen clip comes into Resolve inside a compound clip ("Secondary Storyline")');
    const lane = Math.max(1, chain.clips[0].clip.track - 1);
    const opensAt = chain.clips[0].at - chain.clips[0].fadeIn;
    const { el, local } = anchor(opensAt);
    const toLocal = (frame) => local + (frame - opensAt);
    const clipXml = (c, attrs) => {
      const off = c.clip.enabled === false ? ' enabled="0"' : '';
      const time = (f) => fcpTimeFraction(f, fps);
      // A text made at the window's size sits on the window; everything else moves with it.
      const frameView = c.clip.onWindow ? (framed ? { view, times: [], shiftAt: () => ({ dx: 0, dy: 0 }) } : null) : windowFor(c.at, c.len);
      const { start, lines: looks } = clipAdjustments(c.clip, { from: c.from, len: c.len, picture: c.clip.onWindow && framed ? view : picture, t: time, assetStart: c.clip.info.start || 0, fadeIn: c.keyIn, fadeOut: c.keyOut, toFrames: near, frameView: c.clip.onWindow ? null : frameView });
      const all = `ref="${c.clip.ref}"${attrs} name="${xml(path.basename(c.clip.file))}" offset="${t(toLocal(c.at))}" start="${time(start)}" duration="${t(c.len)}"${off}`;
      return looks.length === 0 ? `<asset-clip ${all}/>` : [`<asset-clip ${all}>`, ...looks.map((l) => `  ${l}`), '</asset-clip>'].join('\n');
    };
    if (!chain.storyline) {
      el.children.push(clipXml(chain.clips[0], ` lane="${lane}"`));
      continue;
    }
    const dissolve = (at, half, dip = null) => {
      if (dip) {
        dipId = dipId || 'x2';
        if (dip === 'white') onNote?.('A dip to white comes into Resolve as Dip To Color Dissolve: set its colour to white in the Inspector');
        return `  <transition name="Fade To Color" offset="${t(toLocal(at - half))}" duration="${t(2 * half)}"><filter-video ref="${dipId}" name="Fade To Color"/></transition>`;
      }
      dissolveId = dissolveId || 'x1';
      return `  <transition name="Cross Dissolve" offset="${t(toLocal(at - half))}" duration="${t(2 * half)}"><filter-video ref="${dissolveId}" name="Cross Dissolve"/></transition>`;
    };
    const gap = (at, len) => `  <gap name="Gap" offset="${t(toLocal(at))}" start="${t(startFrames)}" duration="${t(len)}"/>`;
    const first = chain.clips[0];
    const last = chain.clips[chain.clips.length - 1];
    const body = [];
    if (first.fadeIn > 0) body.push(gap(first.at - first.fadeIn, first.fadeIn), dissolve(first.at, first.fadeIn));
    chain.clips.forEach((c, i) => {
      if (i > 0 && c.dissolve > 0) body.push(dissolve(c.at, c.dissolve, c.clip.dip === 'black' || c.clip.dip === 'white' ? c.clip.dip : null));
      body.push(indent(clipXml(c, ''), '  '));
    });
    if (last.fadeOut > 0) body.push(dissolve(last.at + last.len, last.fadeOut), gap(last.at + last.len, last.fadeOut));
    el.children.push([`<spine lane="${lane}" offset="${t(toLocal(opensAt))}">`, ...body, '</spine>'].join('\n'));
  }
  // The replacements on a track over every video clip, fading in and out as Dhvani shows them.
  const stillLane = pictures.reduce((top, clip) => Math.max(top, clip.track - 1), 0) + 1;
  for (const still of stillPictures) {
    const at = near(still.start);
    const len = Math.max(1, near(still.length));
    const { el, local } = anchor(at);
    const fadeIn = Math.min(Math.floor(len / 2), near(still.fadeIn || 0));
    const fadeOut = Math.min(Math.floor(len / 2), near(still.fadeOut || 0));
    const keys = [];
    if (fadeIn > 0) keys.push([0, 0], [fadeIn, 1]);
    if (fadeOut > 0) keys.push([len - fadeOut, 1], [len, 0]);
    const attrs = `ref="${still.ref}" lane="${stillLane + (Number(still.track) || 0)}" name="${xml(still.name || path.basename(still.file))}" offset="${t(local)}" start="0s" duration="${t(len)}"`;
    el.children.push(
      keys.length === 0
        ? `<asset-clip ${attrs}/>`
        : [
            `<asset-clip ${attrs}>`,
            '  <adjust-blend amount="1">',
            '    <param name="amount">',
            '      <keyframeAnimation>',
            ...keys.map(([f, v]) => `        <keyframe time="${t(f)}" value="${v}"/>`),
            '      </keyframeAnimation>',
            '    </param>',
            '  </adjust-blend>',
            '</asset-clip>',
          ].join('\n')
    );
  }
  // Their sound where Dhvani plays it, on tracks under the dub's, at its level; muted parts are there, turned off.
  const soundLanes = sounds.reduce((most, part) => Math.max(most, part.lane + 1), 0);
  for (const part of [...sounds].sort((a, b) => a.lane - b.lane || a.start - b.start)) {
    const at = near(part.start);
    const { el, local } = anchor(at);
    const off = part.enabled === false ? ' enabled="0"' : '';
    const assetStart = part.info.start || 0;
    const from = assetStart + near(part.from);
    const speed = soundSpeed(part);
    const len = Math.max(1, near((part.to - part.from) / speed));
    // A sped-up part: the same timeMap form as a sped-up picture (from the file's first frame at its speed).
    const retimed = Math.abs(speed - 1) > 0.0005;
    const start = retimed ? Math.round((from - assetStart) / speed) : from;
    const attrs = `ref="${part.ref}" lane="${-(tracks.length + part.lane + 1)}" name="${xml(part.name || path.basename(part.file))}" offset="${t(local)}" start="${t(start)}" duration="${t(len)}"${off} audioRole="dialogue"`;
    const gain = Number(part.gainDb) || 0;
    const inner = [
      ...(retimed ? ['<timeMap>', `  <timept time="0s" value="${t(assetStart)}" interp="linear"/>`, `  <timept time="${t(start + len)}" value="${t(Math.round(assetStart + (start + len) * speed))}" interp="linear"/>`, '</timeMap>'] : []),
      ...(part.vol?.length
        ? (() => {
            // The volume line (pack 6) as keyframes of the clip's volume, in its own time, on top of its gain.
            const level = (s) => {
              const keys = part.vol;
              if (s <= keys[0].t) return keys[0].db;
              const last = keys[keys.length - 1];
              if (s >= last.t) return last.db;
              const b = keys.findIndex((k) => k.t > s);
              const a = keys[b - 1];
              return a.db + ((keys[b].db - a.db) * (s - a.t)) / (keys[b].t - a.t);
            };
            const own = (s) => start + Math.min(len, Math.max(0, near((s - part.from) / speed)));
            const times = [...new Set([part.from, ...part.vol.map((k) => k.t).filter((s) => s > part.from && s < part.to), part.to])].sort((a, b) => a - b);
            return [
              `<adjust-volume amount="${(gain + level(part.from)).toFixed(1)}dB">`,
              '  <param name="amount">',
              '    <keyframeAnimation>',
              ...times.map((s) => `      <keyframe time="${t(own(s))}" value="${(gain + level(s)).toFixed(1)}dB"/>`),
              '    </keyframeAnimation>',
              '  </param>',
              '</adjust-volume>',
            ];
          })()
        : Math.abs(gain) < 0.05
          ? []
          : [`<adjust-volume amount="${gain.toFixed(1)}dB"/>`]),
    ];
    el.children.push(inner.length === 0 ? `<asset-clip ${attrs}/>` : [`<asset-clip ${attrs}>`, ...inner.map((l) => `  ${l}`), '</asset-clip>'].join('\n'));
  }
  if (guide) {
    const guideFrames = frames(guide.duration);
    const parts = segs.flatMap((seg) => withV1(guideFrames, seg, soundPieces));
    for (const [n, part] of (parts.length > 0 || pieces ? parts : [{ at: segs[0].p, len: Math.max(1, kept(guideFrames)), from: segs[0].s }]).entries()) {
      const { el, local } = anchor(part.at);
      const len = part.len;
      el.children.push(
        `<asset-clip ref="${guideId}" lane="${-(tracks.length + soundLanes + 1)}" name="Original (guide)${n > 0 ? ` ${n + 1}` : ''}" offset="${t(local)}" start="${t((guide.start || 0) + part.from)}" duration="${t(Math.max(1, len))}" enabled="0" audioRole="dialogue"/>`
      );
    }
  }

  // V1's own Transform (zoom, place, turn, keyframes on the dub's clock) and the Frame's window, on each of its clips.
  const v1Look = cleanTransform(videoTransform);
  const v1Fades = fadesPlaced(videoTransform?.placed);
  const v1Lines = (el) => {
    if (el.kind !== 'video' || (!v1Look && !framed && v1Fades.length === 0)) return [];
    const at = el.at - leadF;
    const clock = clockAt(at);
    const opacity = fadeKeys(v1Fades, clock, el.len * frameSeconds, frameSeconds);
    const moves = v1Look?.keys
      ? Object.fromEntries(Object.entries(v1Look.keys).map(([p, list]) => [p, list.map((k) => ({ ...k, t: k.t - clock }))]))
      : null;
    const keys = opacity ? { ...moves, opacity } : moves;
    const pseudo = { info: video, transform: v1Look?.transform ?? {}, crop: {}, opacity: 1, ...(keys && { keys }) };
    const { lines } = clipAdjustments(pseudo, { from: el.start, len: el.len, picture, t, assetStart: video.start || 0, toFrames: near, frameView: windowFor(at, el.len) });
    return lines;
  };
  const spineXml = spine.map((el) => {
    const open =
      el.kind === 'video'
        ? `            <asset-clip ref="${videoId}" name="${xml(path.basename(video.file))}" offset="${t(startFrames + el.at)}" start="${t(el.start)}" duration="${t(el.len)}"${video.off ? ' enabled="0"' : ''}>`
        : `            <gap name="Gap" offset="${t(startFrames + el.at)}" start="${t(el.start)}" duration="${t(el.len)}">`;
    return [open, ...v1Lines(el).map((l) => `              ${l}`), ...el.children.map((c) => indent(c, '              ')), el.kind === 'video' ? '            </asset-clip>' : '            </gap>'].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE fcpxml>',
    '<fcpxml version="1.9">',
    '  <resources>',
    ...formats,
    ...(dissolveId ? [`    <effect id="${dissolveId}" name="Cross Dissolve" uid="${CROSS_DISSOLVE_UID}"/>`] : []),
    ...(dipId ? [`    <effect id="${dipId}" name="Fade To Color" uid="${FADE_TO_COLOR_UID}"/>`] : []),
    ...assets,
    '  </resources>',
    '  <library>',
    '    <event name="DHVANI">',
    `      <project name="${xml(title)}">`,
    `        <sequence format="r1" duration="${t(length)}" tcStart="${t(startFrames)}" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
    '          <spine>',
    ...spineXml,
    '          </spine>',
    '        </sequence>',
    '      </project>',
    '    </event>',
    '  </library>',
    '</fcpxml>',
    '',
  ].join('\n');
};

/** A file name Windows, macOS and Resolve all take: the name kept, only what they refuse swapped. */
export const safeFileName = (name, fallback = 'Dhvani dub') => {
  const clean = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 120);
  return clean || fallback;
};

/**
 * A BWF `bext` chunk (version 1): the description, Dhvani as originator, and
 * the time reference, samples from midnight, which is where Resolve puts the
 * file's start timecode.
 */
export const bextChunk = ({ timeReference, description = '', date = new Date() }) => {
  const body = Buffer.alloc(602);
  body.write(String(description).slice(0, 255), 0, 256, 'latin1');
  body.write('DHVANI', 256, 32, 'latin1');
  const pad = (n) => String(n).padStart(2, '0');
  body.write(`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`, 320, 10, 'latin1');
  body.write(`${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`, 330, 8, 'latin1');
  const ref = BigInt(Math.max(0, Math.round(timeReference)));
  body.writeUInt32LE(Number(ref & 0xffffffffn), 338);
  body.writeUInt32LE(Number(ref >> 32n), 342);
  body.writeUInt16LE(1, 346);
  const head = Buffer.alloc(8);
  head.write('bext', 0, 4, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
};

/**
 * Reads a WAV's chunks up to its audio: the format and where the samples
 * start. Null until `head` holds the `data` chunk's header, or for anything
 * that isn't a RIFF WAV.
 */
export const wavLayout = (head) => {
  if (head.length < 12 || head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') return { wav: false };
  let format = null;
  let hasBext = false;
  let timeReference = null;
  for (let at = 12; at + 8 <= head.length; ) {
    const id = head.toString('latin1', at, at + 4);
    const size = head.readUInt32LE(at + 4);
    if (id === 'fmt ' && at + 24 <= head.length) {
      format = {
        channels: head.readUInt16LE(at + 10),
        sampleRate: head.readUInt32LE(at + 12),
        blockAlign: head.readUInt16LE(at + 20),
      };
    }
    if (id === 'bext') {
      hasBext = true;
      // Where the file starts, in samples from midnight.
      if (at + 8 + 346 <= head.length) timeReference = head.readUInt32LE(at + 8 + 338) + head.readUInt32LE(at + 8 + 342) * 2 ** 32;
    }
    if (id === 'data') return { wav: true, format, hasBext, timeReference, dataAt: at, dataSize: size };
    at += 8 + size + (size % 2);
  }
  return { wav: true, incomplete: true };
};

/** Seconds of audio a WAV's layout holds. */
export const wavDuration = (layout) =>
  layout?.format?.blockAlign && layout.format.sampleRate ? layout.dataSize / layout.format.blockAlign / layout.format.sampleRate : null;

/**
 * Passes a WAV through with a `bext` chunk put in just before its audio and
 * the RIFF size grown to match; the samples go through byte for byte. Anything
 * that isn't a WAV (an MP3), or a WAV that already has a `bext`, passes
 * through untouched. `onLayout` gets the WAV's layout once it is read.
 */
export const withBextTimecode = ({ timeReferenceSeconds, description, onLayout = () => {} }) => {
  let head = Buffer.alloc(0);
  let done = false;
  const MAX_HEAD = 1024 * 1024;
  return new Transform({
    transform(chunk, _enc, callback) {
      if (done) return callback(null, chunk);
      head = Buffer.concat([head, chunk]);
      if (head.length < 12) return callback();
      const layout = wavLayout(head);
      if (layout.incomplete && head.length < MAX_HEAD) return callback();
      done = true;
      if (!layout.wav || layout.incomplete || !layout.format || layout.hasBext) {
        onLayout(layout.wav && !layout.incomplete ? layout : null);
        return callback(null, head);
      }
      onLayout(layout);
      const bext = bextChunk({ timeReference: timeReferenceSeconds * layout.format.sampleRate, description });
      const before = Buffer.from(head.subarray(0, layout.dataAt));
      before.writeUInt32LE((head.readUInt32LE(4) + bext.length) >>> 0, 4);
      callback(null, Buffer.concat([before, bext, head.subarray(layout.dataAt)]));
    },
    flush(callback) {
      if (!done && head.length) {
        onLayout(null);
        this.push(head);
      }
      callback();
    },
  });
};

/**
 * Chunks besides a `bext` that can say where a WAV starts: `iXML` (its
 * TIMESTAMP) and the XMP Adobe writes (`_PMX`, its startTimecode).
 */
const START_CHUNKS = new Set(['bext', 'iXML', '_PMX']);

/**
 * Every chunk of a WAV on disk, the ones after its audio too: { id, at (its
 * header's byte), size }. Null for anything that isn't a RIFF WAV. Stops at a
 * chunk that runs past the end (a cut-short file, or RF64's 0xFFFFFFFF size).
 */
export const readWavChunks = async (handle) => {
  const { size: fileSize } = await handle.stat();
  const h = Buffer.alloc(12);
  const { bytesRead } = await handle.read(h, 0, 12, 0);
  if (bytesRead < 12 || h.toString('latin1', 0, 4) !== 'RIFF' || h.toString('latin1', 8, 12) !== 'WAVE') return null;
  const chunks = [];
  for (let at = 12; at + 8 <= fileSize && chunks.length < 10000; ) {
    if ((await handle.read(h, 0, 8, at)).bytesRead < 8) break;
    const size = h.readUInt32LE(4);
    chunks.push({ id: h.toString('latin1', 0, 4), at, size });
    if (at + 8 + size > fileSize) break;
    at += 8 + size + (size % 2);
  }
  return chunks;
};

/**
 * Leaves a WAV on disk with one place that says where it starts: its first
 * `bext`, the one before its audio (Dhvani's, or the file's own). Any other
 * bext, iXML or XMP is renamed JUNK, which every reader skips: only those 4
 * bytes change, never the file's size or a sample. Adobe Media Encoder puts
 * its own bext (00:00:00:00), iXML and XMP after the audio; Resolve took that
 * start over Dhvani's 01:00:00:00, so the clips asked for a part of the file
 * it "didn't have" and showed red as Media Offline (2026-12-11). Returns the
 * ids renamed, in file order.
 */
export const keepOneStartTimecode = async (file) => {
  const handle = await fs.promises.open(file, 'r+');
  try {
    const chunks = await readWavChunks(handle);
    if (!chunks) return [];
    const dataAt = chunks.find((c) => c.id === 'data')?.at ?? Infinity;
    const kept = chunks.find((c) => c.id === 'bext' && c.at < dataAt);
    const renamed = [];
    for (const chunk of chunks) {
      if (!START_CHUNKS.has(chunk.id) || chunk === kept) continue;
      await handle.write(Buffer.from('JUNK', 'latin1'), 0, 4, chunk.at);
      renamed.push(chunk.id);
    }
    return renamed;
  } finally {
    await handle.close();
  }
};
