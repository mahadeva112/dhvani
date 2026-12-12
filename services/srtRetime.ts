/**
 * An SRT for a timeline that keeps only `cut` of the original (seconds; null
 * for all of it) and starts `lead` seconds in: cues outside the cut are left
 * out, cues across its edges end there, the rest move with it. Numbered again.
 */
export const retimeSrt = (srt: string, cut: { start: number; end: number } | null, lead = 0): string => {
  const from = cut ? Math.max(0, cut.start) : 0;
  const to = cut && cut.end > from ? cut.end : Infinity;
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
    const at = lines.findIndex((line) => time.test(line));
    if (at < 0) continue;
    const m = lines[at].match(time)!;
    const a = Math.max(from, secs(m[1], m[2], m[3], m[4]));
    const b = Math.min(to, secs(m[5], m[6], m[7], m[8]));
    if (b - a < 0.001) continue;
    kept.push([String(kept.length + 1), `${stamp(a - from + lead)} --> ${stamp(b - from + lead)}${m[9]}`, ...lines.slice(at + 1)].join('\n'));
  }
  return kept.length ? `${kept.join('\n\n')}\n` : '';
};
