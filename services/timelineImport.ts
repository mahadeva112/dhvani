/*
 * A timeline from another editor, read: FCPXML (Final Cut, Resolve), XMEML
 * (Premiere's "Final Cut Pro XML", Resolve) and CMX 3600 EDL. Only the video
 * clips are taken: which file, from where in it, where on the timeline, how
 * long, how fast. Titles, effects and sound stay behind, and are counted.
 */

export interface ImportedClip {
  /** The file it plays, by name. */
  file: string;
  /** Seconds into that file, on the timeline, and how long it shows. */
  from: number;
  start: number;
  length: number;
  /** 1 is the lowest video track. */
  track: number;
  speed: number;
}
export interface ImportedTimeline {
  name: string;
  clips: ImportedClip[];
  /** What it had that is not brought in. */
  left: string[];
}

/* ---------- A small XML reader: what these files use of it ---------- */

export interface Node {
  tag: string;
  attrs: Record<string, string>;
  kids: Node[];
  text: string;
}
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, e: string) => {
    if (e[0] !== '#') return NAMED[e] ?? whole;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
export const readXml = (text: string): Node => {
  const root: Node = { tag: '', attrs: {}, kids: [], text: '' };
  const open = [root];
  const parts = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of text.matchAll(parts)) {
    const top = open[open.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      if (open.length < 2 || top.tag !== m[2]) throw new Error('This XML file is broken: its tags do not match.');
      open.pop();
    } else if (m[3]) {
      const node: Node = { tag: m[3], attrs: {}, kids: [], text: '' };
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] ?? a[3] ?? '');
      top.kids.push(node);
      if (!m[5]) open.push(node);
    } else if (m[6]) top.text += decode(m[6]);
  }
  if (open.length > 1) throw new Error('This XML file is cut short.');
  return root;
};
const kid = (n: Node | undefined, tag: string) => n?.kids.find((k) => k.tag === tag);
const kids = (n: Node | undefined, tag: string) => n?.kids.filter((k) => k.tag === tag) ?? [];
const word = (n: Node | undefined, tag: string) => kid(n, tag)?.text.trim() ?? '';
const find = (n: Node, tag: string): Node | undefined => {
  for (const k of n.kids) {
    if (k.tag === tag) return k;
    const deep = find(k, tag);
    if (deep) return deep;
  }
  return undefined;
};

/** The last part of a file's address, as it is on disk. */
export const nameOfPath = (path: string) => {
  let p = path;
  try {
    p = decodeURIComponent(path);
  } catch {
    // A % that is only a %.
  }
  return p.split(/[\\/]/).pop() ?? p;
};

/* ---------- FCPXML ---------- */

/** "1001/30000s", "5s": seconds. */
const time = (v: string | undefined) => {
  const m = /^(-?\d+(?:\.\d+)?)(?:\/(\d+))?s$/.exec(v?.trim() ?? '');
  return m ? Number(m[1]) / Number(m[2] ?? 1) : 0;
};

const fromFcpxml = (root: Node): ImportedTimeline => {
  const resources = find(root, 'resources');
  const assets = new Map(
    kids(resources, 'asset').map((a) => [a.attrs.id, { file: nameOfPath(a.attrs.src || kid(a, 'media-rep')?.attrs.src || a.attrs.name || ''), start: time(a.attrs.start), video: a.attrs.hasVideo !== '0' }])
  );
  const project = find(root, 'project');
  const sequence = project ? find(project, 'sequence') : find(root, 'sequence');
  const spine = kid(sequence, 'spine');
  if (!spine) throw new Error('This FCPXML has no timeline in it.');
  const clips: ImportedClip[] = [];
  const left = new Map<string, number>();
  const leave = (what: string) => left.set(what, (left.get(what) ?? 0) + 1);
  /** `base`: the timeline's time where the parent's own clock reads `clock`. */
  const walk = (node: Node, base: number, clock: number, lane: number, room = Infinity) => {
    let next = 0;
    for (const item of node.kids) {
      const inSpine = node.tag === 'spine';
      const offset = item.attrs.offset === undefined ? next : time(item.attrs.offset);
      const at = base + offset - (inSpine ? 0 : clock);
      const length = Math.min(time(item.attrs.duration), room - offset + (inSpine ? 0 : clock));
      const track = lane + (Number(item.attrs.lane) || 0);
      if (inSpine && item.attrs.duration) next = offset + time(item.attrs.duration);
      if (item.tag === 'title') leave('titles');
      else if (item.tag === 'transition') leave('transitions');
      else if (item.tag === 'ref-clip' || item.tag === 'mc-clip') leave('compound or multicam clips');
      else if (item.tag === 'spine') walk(item, at, 0, track);
      else if (item.tag === 'gap') walk(item, at, time(item.attrs.start), lane);
      else if (item.tag === 'asset-clip' || item.tag === 'clip' || item.tag === 'video' || item.tag === 'sync-clip') {
        // A clip's picture may be a <video> or an <asset-clip> inside it, on its own clock.
        const inner = item.attrs.ref ? item : find(item, 'video') ?? find(item, 'asset-clip');
        const asset = inner && assets.get(inner.attrs.ref);
        const start = time(item.attrs.start);
        if (item.attrs.enabled === '0') leave('clips turned off');
        else if (!asset || !asset.video || item.attrs.srcEnable === 'audio') leave(asset ? 'sounds' : 'generated clips');
        else if (length > 0) {
          const map = kids(kid(item, 'timeMap'), 'timept');
          let from = start - asset.start;
          let speed = 1;
          if (inner !== item && inner) from = time(inner.attrs.start) - asset.start + (start - time(inner.attrs.offset));
          if (map.length === 2) {
            const [a, b] = map.map((p) => ({ t: time(p.attrs.time), v: time(p.attrs.value) }));
            const rate = (b.v - a.v) / (b.t - a.t);
            if (rate > 0) {
              speed = rate;
              from = a.v + (start - a.t) * rate - asset.start;
            } else leave('clips played backwards');
          } else if (map.length > 2) leave('speed ramps (played at normal speed)');
          clips.push({ file: asset.file, from: Math.max(0, from), start: at, length, track, speed });
        }
        // What is connected to it hangs on its clock.
        walk({ ...item, tag: 'clip', kids: item.kids.filter((k) => k !== inner && k.attrs.lane) }, at, start, track);
      } else if (item.tag === 'audio') leave('sounds');
    }
  };
  walk(spine, 0, 0, 1);
  // Lanes under the main one come first: the lowest is track 1.
  const low = Math.min(1, ...clips.map((c) => c.track));
  return { name: project?.attrs.name ?? '', clips: clips.map((c) => ({ ...c, track: c.track - low + 1 })), left: [...left].map(([what, n]) => `${n} ${what}`) };
};

/* ---------- XMEML ---------- */

const rateOf = (n: Node | undefined) => {
  const base = Number(word(n, 'timebase')) || 25;
  return /true/i.test(word(n, 'ntsc')) ? (base * 1000) / 1001 : base;
};

const fromXmeml = (root: Node): ImportedTimeline => {
  const sequence = find(root, 'sequence');
  const video = kid(kid(sequence, 'media'), 'video');
  if (!sequence || !video) throw new Error('This XML has no timeline in it.');
  const fps = rateOf(kid(sequence, 'rate'));
  const files = new Map<string, { name: string; rate: number }>();
  const clips: ImportedClip[] = [];
  let titles = 0;
  let off = 0;
  let effects = 0;
  kids(video, 'track').forEach((track, n) => {
    titles += kids(track, 'generatoritem').length;
    effects += kids(track, 'transitionitem').length;
    for (const item of kids(track, 'clipitem')) {
      const file = kid(item, 'file');
      // A file is described once; after that only its id is given.
      if (file && file.kids.length) files.set(file.attrs.id, { name: nameOfPath(word(file, 'pathurl') || word(file, 'name')), rate: kid(file, 'rate') ? rateOf(kid(file, 'rate')) : fps });
      const source = file && files.get(file.attrs.id);
      if (/false/i.test(word(item, 'enabled'))) {
        off++;
        continue;
      }
      if (!source?.name) {
        titles++;
        continue;
      }
      let [start, end] = [Number(word(item, 'start')), Number(word(item, 'end'))];
      const [first, last] = [Number(word(item, 'in')), Number(word(item, 'out'))];
      let speed = 1;
      for (const f of kids(item, 'filter')) {
        const effect = kid(f, 'effect');
        if (word(effect, 'effectid') !== 'timeremap') continue;
        const value = kids(effect, 'parameter').find((p) => word(p, 'parameterid') === 'speed');
        if (Number(word(value, 'value')) > 0) speed = Number(word(value, 'value')) / 100;
      }
      const own = kid(item, 'rate') ? rateOf(kid(item, 'rate')) : fps;
      const frames = last - first;
      // −1: that edge is inside a transition; the clip's own length says where it is.
      if (start < 0 && end >= 0) start = end - frames;
      if (end < 0 && start >= 0) end = start + frames;
      if (!(end > start) || start < 0) continue;
      clips.push({ file: source.name, from: Math.max(0, (first / own) * speed), start: start / fps, length: (end - start) / fps, track: n + 1, speed });
    }
  });
  return {
    name: word(sequence, 'name'),
    clips,
    left: [titles && `${titles} titles or generated clips`, effects && `${effects} transitions`, off && `${off} clips turned off`].filter(Boolean) as string[],
  };
};

/* ---------- EDL ---------- */

export const fromEdl = (text: string, fps: number): ImportedTimeline => {
  const base = Math.round(fps);
  const drop = /FCM:\s*DROP/i.test(text) && Math.abs(fps - base) > 0.01;
  const tc = (s: string) => {
    const [h, m, sec, f] = s.split(/[:;]/).map(Number);
    let frames = (h * 3600 + m * 60 + sec) * base + f;
    if (drop) {
      const minutes = h * 60 + m;
      frames -= (minutes - Math.floor(minutes / 10)) * (base === 60 ? 4 : 2);
    }
    return frames / fps;
  };
  const clips: (ImportedClip & { event: string })[] = [];
  let dissolves = 0;
  const T = '(\\d{2}[:;]\\d{2}[:;]\\d{2}[:;]\\d{2})';
  const line = new RegExp(`^\\s*(\\d{1,6})\\s+(\\S+)\\s+(\\S+)\\s+(\\S+)(?:\\s+\\d+)?\\s+${T}\\s+${T}\\s+${T}\\s+${T}`);
  for (const row of text.split(/\r?\n/)) {
    const m = line.exec(row);
    if (m) {
      const [, event, reel, channel, how] = m;
      if (/^A/i.test(channel) || /^BL$/i.test(reel)) {
        clips.push({ event: '', file: '', from: 0, start: 0, length: 0, track: 0, speed: 1 });
        continue;
      }
      if (!/^C$/i.test(how)) dissolves++;
      const [a, b, c, d] = m.slice(5, 9).map(tc);
      clips.push({ event, file: reel, from: a, start: c, length: d - c, track: Number(/^V(\d+)/i.exec(channel)?.[1] ?? 1), speed: d - c > 0 && b - a > 0 && Math.abs(b - a - (d - c)) > 1.5 / fps ? (b - a) / (d - c) : 1 });
      continue;
    }
    const last = clips[clips.length - 1];
    if (!last) continue;
    // TO CLIP NAME is what a dissolve goes to: the clip that stays.
    const name = /^\*\s*(?:FROM|TO) CLIP NAME:\s*(.+?)\s*$/i.exec(row) ?? /^\*\s*SOURCE FILE:\s*(.+?)\s*$/i.exec(row);
    if (name) last.file = nameOfPath(name[1]);
    const speed = /^M2\s+\S+\s+(-?\d+(?:\.\d+)?)/i.exec(row);
    if (speed && Number(speed[1]) > 0) last.speed = Number(speed[1]) / fps;
  }
  const kept = clips.filter((c) => c.length > 0);
  if (!kept.length) throw new Error('This cut list has no video cuts in it.');
  // A timeline that starts at 01:00:00:00 starts at 0 here.
  const hour = Math.floor(Math.min(...kept.map((c) => c.start)) / 3600 + 1e-6) * 3600;
  return {
    name: /^\s*TITLE:\s*(.+?)\s*$/im.exec(text)?.[1] ?? '',
    clips: kept.map(({ event: _event, ...c }) => ({ ...c, start: c.start - hour })),
    left: dissolves ? [`${dissolves} transitions`] : [],
  };
};

/** Reads whichever of the three it is. `fps` is what an EDL's timecodes count in: it does not say. */
export const readTimeline = (text: string, fps: number): ImportedTimeline => {
  const body = text.replace(/^\uFEFF/, '');
  if (!/^\s*</.test(body)) return fromEdl(body, fps);
  const root = readXml(body);
  const made = root.kids.some((k) => k.tag === 'fcpxml') ? fromFcpxml(root) : root.kids.some((k) => k.tag === 'xmeml') ? fromXmeml(root) : null;
  if (!made) throw new Error('This is not a timeline Dhvani can read. Export it as FCPXML, Final Cut Pro XML or EDL.');
  if (!made.clips.length) throw new Error('This timeline has no video clips in it.');
  return made;
};

/** Two names of one file: the same, or the same without the ending (a proxy, an EDL that drops it). */
export const sameFileName = (a: string, b: string) => {
  const clean = (s: string) => s.trim().toLowerCase();
  const stem = (s: string) => clean(s).replace(/\.[a-z0-9]{2,5}$/, '');
  return clean(a) === clean(b) || stem(a) === stem(b);
};
/** The files it needs, each once. */
export const wantedFiles = (made: ImportedTimeline) => [...new Map(made.clips.map((c) => [c.file.toLowerCase(), c.file])).values()];

/**
 * Where a clip starts in its file. An EDL or XML may count from the camera's
 * own clock: a time past the file's end is taken back by whole hours, and
 * what still lies outside is left out (null).
 */
export const clipSpan = (clip: ImportedClip, duration: number): { from: number; length: number } | null => {
  const from = clip.from < duration ? clip.from : clip.from % 3600;
  const length = Math.min(clip.length, (duration - from) / clip.speed);
  return length > 0.03 ? { from, length } : null;
};
