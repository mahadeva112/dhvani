/**
 * An SRT for a timeline that keeps only `cut` of the original (seconds; null
 * for all of it) and starts `lead` seconds in: cues outside the cut are left
 * out, cues across its edges end there, the rest move with it. Numbered again.
 * Pieces of V1 the cut leaves out in between (`removed`) go too: what follows
 * moves up by as much, and a cue across one is joined round it.
 */
export const retimeSrt = (
  srt: string,
  cut: { start: number; end: number; removed?: { start: number; end: number }[] } | null,
  lead = 0
): string => {
  const from = cut ? Math.max(0, cut.start) : 0;
  const to = cut && cut.end > from ? cut.end : Infinity;
  // The kept stretches and where each starts in the export.
  const spans: { start: number; end: number; at: number }[] = [];
  let at = from;
  let out = 0;
  for (const gap of [...(cut?.removed ?? [])].sort((a, b) => a.start - b.start)) {
    if (gap.start > at) {
      spans.push({ start: at, end: Math.min(gap.start, to), at: out });
      out += Math.min(gap.start, to) - at;
    }
    at = Math.max(at, gap.end);
  }
  if (to > at) spans.push({ start: at, end: to, at: out });
  const secs = (h: string, m: string, s: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
  const stamp = (t: number) => {
    const total = Math.max(0, Math.round(t * 1000));
    const pad = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${pad(Math.floor(total / 3600000))}:${pad(Math.floor(total / 60000) % 60)}:${pad(Math.floor(total / 1000) % 60)},${pad(total % 1000, 3)}`;
  };
  const time = /^(\d{2,}):(\d{2}):(\d{2}),(\d{3}) --> (\d{2,}):(\d{2}):(\d{2}),(\d{3})(.*)$/;
  const kept: string[] = [];
  for (const block of srt.replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const line = lines.findIndex((l) => time.test(l));
    if (line < 0) continue;
    const m = lines[line].match(time)!;
    const cueStart = secs(m[1], m[2], m[3], m[4]);
    const cueEnd = secs(m[5], m[6], m[7], m[8]);
    // The cue's parts in the export; parts that meet (across a removed piece) are one.
    const parts: { a: number; b: number }[] = [];
    for (const span of spans) {
      const a = Math.max(span.start, cueStart);
      const b = Math.min(span.end, cueEnd);
      if (b - a < 0.001) continue;
      const pa = a - span.start + span.at;
      const pb = b - span.start + span.at;
      const last = parts[parts.length - 1];
      if (last && Math.abs(last.b - pa) < 0.0015) last.b = pb;
      else parts.push({ a: pa, b: pb });
    }
    for (const part of parts) kept.push([String(kept.length + 1), `${stamp(part.a + lead)} --> ${stamp(part.b + lead)}${m[9]}`, ...lines.slice(line + 1)].join('\n'));
  }
  return kept.length ? `${kept.join('\n\n')}\n` : '';
};
