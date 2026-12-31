// Made by scripts/build-batch-shared.mjs from services/batchShared.ts. Change that, not this.

// services/batchRules.ts
var CHARS_PER_MINUTE = 900;
var CREDITS_PER_CHAR = 1.5;
var RETAKE_SHARE = 0.1;
var dubCredits = (seconds, { retake, factor = 1 }) => Math.round(Math.max(0, seconds) / 60 * CHARS_PER_MINUTE * CREDITS_PER_CHAR * factor * (retake ? 1 + RETAKE_SHARE : 1));
var dubMinutes = (seconds) => Math.max(0, seconds) / 60 * 0.9 + 2;
var usualLimit = (credits) => Math.max(1e3, Math.ceil(credits * 1.25 / 1e3) * 1e3);

// services/syncEditModel.ts
import { driftSummary } from "./syncDrift.js";
var autoMark = (parts) => {
  const text = parts.map((p) => [p.start, p.from, p.to, p.rate, p.gainDb, p.fadeIn, p.fadeOut].map((n) => Math.round((n ?? 0) * 1e3)).join(",") + (p.muted ? "m" : "") + (p.copy ? "c" : "") + (p.vol?.length ? "v" + p.vol.map((k) => `${k.t}/${k.db}`).join("/") : "")).join(";");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619) >>> 0;
  return hash.toString(36);
};
var isAutoEdit = (edit) => Boolean(edit?.auto && !edit.locked && !edit.trim && !edit.standsFor && edit.auto === autoMark(edit.parts));
var basePart = (line, sampleRate) => ({
  id: `${line.key}#0`,
  start: line.startSample / sampleRate,
  from: 0,
  to: line.length / sampleRate,
  rate: 1,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
  muted: false
});
var syncedParts = (line, sampleRate) => line.chunks?.length ? line.chunks.map((chunk, n) => ({
  id: `${line.key}#c${n}`,
  start: chunk.startSample / sampleRate,
  from: chunk.from / sampleRate,
  to: chunk.to / sampleRate,
  rate: 1,
  gainDb: 0,
  fadeIn: 0,
  fadeOut: 0,
  muted: false
})) : [basePart(line, sampleRate)];
var partsOf = (edits, line, sampleRate) => edits?.[line.key]?.parts ?? syncedParts(line, sampleRate);
var audioOfLine = (line) => ({
  bankStart: line.bankStart,
  length: line.length,
  lead: line.lead,
  speech: line.speech,
  gain: line.gain
});
var partLine = (line, part) => part.audio ? { ...line, ...part.audio } : line;
var keptCopies = (parts, line) => (parts ?? []).filter((part) => part.copy).map((part) => part.audio ? part : { ...part, audio: audioOfLine(line) });
var partLength = (part) => (part.to - part.from) / part.rate;
var partEnd = (part) => part.start + partLength(part);
var partTime = (part, t) => part.start + (t - part.from) / part.rate;
var hasEdits = (edits) => Boolean(edits && Object.keys(edits).length > 0);
var spokenParts = (line, parts) => {
  const said = [];
  parts.forEach((part, index) => {
    const own2 = part.audio ?? line;
    const first = own2.lead;
    const last = own2.lead + own2.speech;
    if (part.muted || part.to <= first || part.from >= last) return;
    said.push({ index, from: Math.max(part.from, first), to: Math.min(part.to, last) });
  });
  const own = said.filter(({ index }) => !parts[index].copy);
  return own.length > 0 ? own : said;
};
var spokenSpan = (line, parts) => {
  let start = Infinity;
  let end = -Infinity;
  for (const { index, from, to } of spokenParts(line, parts)) {
    start = Math.min(start, partTime(parts[index], from));
    end = Math.max(end, partTime(parts[index], to));
  }
  return Number.isFinite(start) ? { start, end } : null;
};
var percentile = (sorted, p) => sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
var heardAt = (line, parts, from, to) => {
  let first = null;
  let last = null;
  for (const said of spokenParts(line, parts)) {
    const part = parts[said.index];
    if (part.audio) continue;
    const start = Math.max(from, said.from);
    const end = Math.min(to, said.to);
    if (end <= start) continue;
    if (!first || start < first.at) first = { at: start, t: partTime(part, start) };
    if (!last || end > last.at) last = { at: end, t: partTime(part, end) };
  }
  return first && last ? { start: first.t, end: last.t } : null;
};
var ms = (seconds) => Math.round(seconds * 1e3) / 1e3;
var movedCues = (unit, line, parts, sampleRate, moved) => {
  const synced = syncedParts(line, sampleRate);
  const from = spokenSpan(line, synced);
  const apart = from && unit.offset !== null ? from.start - unit.srcStart - unit.offset : 0;
  const by = Math.abs(apart) > 5e-3 ? apart : 0;
  return (unit.cueOffsets ?? []).flatMap((cue) => {
    if (cue.from === void 0 || cue.to === void 0) return [{ ...cue, start: ms(cue.start + moved), end: ms(cue.end + moved) }];
    const was = heardAt(line, synced, cue.from, cue.to);
    const now = heardAt(line, parts, cue.from, cue.to);
    return was && now ? [{ ...cue, start: ms(cue.start + by + now.start - was.start), end: ms(cue.end + by + now.end - was.end) }] : [];
  });
};
var measureUnit = (base, n, line, edits, sampleRate) => {
  const unit = base.units[n];
  if (unit.cutAway) return { ...unit, timingConflict: null, placedStart: null, placedEnd: null, offset: null, overrun: null, joinAfter: null, tightJoin: false, inSync: true, silent: false, late: false };
  const parts = partsOf(edits, line, sampleRate);
  const span = spokenSpan(line, parts);
  const wordTiming = unit.wordTiming ? { status: "unavailable", reason: "Timing was edited or a take changed after verification. Sync again with word verification enabled." } : void 0;
  if (!span) return { ...unit, ...unit.cueOffsets && { cueOffsets: [] }, wordTiming, timingConflict: null, placedStart: null, placedEnd: null, offset: null, overrun: null, inSync: false, silent: true, late: false };
  const nextStart = base.units[n + 1]?.srcStart ?? null;
  const offset = span.start - unit.srcStart;
  const overrun = nextStart === null ? 0 : Math.max(0, span.end - nextStart);
  return {
    ...unit,
    ...unit.cueOffsets && { cueOffsets: movedCues(unit, line, parts, sampleRate, unit.offset === null ? 0 : offset - unit.offset) },
    wordTiming,
    // Sync's timing conflict was about where it put the line; the user has placed it since.
    timingConflict: null,
    placedStart: span.start,
    placedEnd: span.end,
    offset,
    overrun,
    inSync: Math.abs(offset) <= base.tolerance && overrun <= base.tolerance,
    silent: false,
    late: offset > base.join.maxLateStart
  };
};
var withJoin = (unit, join, base) => join === unit.joinAfter || join !== null && unit.joinAfter !== null && Math.abs(join - unit.joinAfter) < 1e-6 ? unit : { ...unit, joinAfter: join, tightJoin: join !== null && join < base.join.flagJoin };
var measureEdits = (base, bank, edits, remeasure = []) => {
  if (!hasEdits(edits) && remeasure.length === 0) return base;
  const lineByKey = new Map(bank.lines.map((line) => [line.key, line]));
  const again = new Set(remeasure);
  const units = base.units.map((unit, n) => {
    const line = lineByKey.get(unit.key);
    if (!line || !edits?.[unit.key] && !again.has(unit.key)) return unit;
    return measureUnit(base, n, line, edits, bank.sampleRate);
  });
  const spoken = units.filter((unit) => unit.placedStart !== null && unit.placedEnd !== null);
  const joinAfter = /* @__PURE__ */ new Map();
  spoken.forEach((unit, n) => {
    const next = spoken[n + 1];
    if (next) joinAfter.set(unit.key, next.placedStart - unit.placedEnd);
  });
  const withJoins = units.map((unit) => {
    const join = joinAfter.has(unit.key) ? joinAfter.get(unit.key) : null;
    return withJoin(unit, join, base);
  });
  const placed = bank.lines.flatMap((line) => partsOf(edits, line, bank.sampleRate).filter((part) => !part.muted)).sort((a, b) => a.start - b.start);
  let overlaps = 0;
  for (let i = 1; i < placed.length; i++) if (placed[i].start < partEnd(placed[i - 1]) - 1e-6) overlaps++;
  const errors = withJoins.filter((unit) => unit.offset !== null).map((unit) => Math.abs(unit.offset)).sort((a, b) => a - b);
  return {
    ...base,
    units: withJoins,
    summary: {
      ...base.summary,
      inSync: withJoins.filter((unit) => unit.inSync).length,
      medianError: percentile(errors, 0.5),
      p90Error: percentile(errors, 0.9),
      maxError: errors.length ? errors[errors.length - 1] : 0,
      overlaps,
      late: withJoins.filter((unit) => unit.late).length,
      tightJoins: withJoins.filter((unit) => unit.tightJoin).length,
      silent: withJoins.filter((unit) => unit.silent).length,
      // Every cue where it is now, not where Sync left it; lines taken off with their piece of V1 are not said on purpose.
      ...base.summary.drift && { drift: driftSummary(withJoins.filter((unit) => !unit.cutAway), base.tolerance) },
      ...base.summary.timingConflicts !== void 0 && { timingConflicts: withJoins.filter((unit) => unit.timingConflict).length },
      ...base.summary.wordTimingMeasured !== void 0 && {
        wordTimingMeasured: withJoins.filter((unit) => unit.wordTiming?.status === "measured").length,
        wordTimingUnavailable: withJoins.filter((unit) => unit.wordTiming?.status === "unavailable").length,
        boundaryMismatches: withJoins.filter((unit) => unit.wordTiming?.boundaryMismatch).length,
        endMismatches: withJoins.filter((unit) => unit.wordTiming?.endMismatch).length
      }
    }
  };
};
var byStart = (a, b) => a.start - b.start || a.line - b.line || a.part - b.part;
var speaks = (unit) => unit.placedStart !== null && unit.placedEnd !== null;
var joined = (raw, n, base) => {
  let join = null;
  if (speaks(raw[n])) {
    let next = n + 1;
    while (next < raw.length && !speaks(raw[next])) next++;
    if (next < raw.length) join = raw[next].placedStart - raw[n].placedEnd;
  }
  return withJoin(raw[n], join, base);
};
var placedParts = (bank, line, edits) => partsOf(edits, bank.lines[line], bank.sampleRate).flatMap((part, n) => part.muted ? [] : [{ start: part.start, end: partEnd(part), line, part: n }]);
var measureOf = (measure, edits) => {
  const { base, units, placed, inSync } = measure;
  if (!hasEdits(edits)) return { ...measure, report: base };
  let overlaps = 0;
  for (let i = 1; i < placed.length; i++) if (placed[i].start < placed[i - 1].end - 1e-6) overlaps++;
  return { ...measure, report: { ...base, units, summary: { ...base.summary, inSync, overlaps } } };
};
var measureDub = (base, bank, edits) => {
  const lineAt = new Map(bank.lines.map((line, i) => [line.key, i]));
  const raw = base.units.map((unit, n) => {
    const line = lineAt.get(unit.key);
    return line === void 0 || !edits?.[unit.key] ? unit : measureUnit(base, n, bank.lines[line], edits, bank.sampleRate);
  });
  return measureOf(
    {
      base,
      bank,
      raw,
      units: raw.map((_, n) => joined(raw, n, base)),
      placed: bank.lines.flatMap((_, i) => placedParts(bank, i, edits)).sort(byStart),
      inSync: raw.filter((unit) => unit.inSync).length,
      unitAt: new Map(base.units.map((unit, n) => [unit.key, n])),
      lineAt
    },
    edits
  );
};
var remeasureDub = (from, edits, keys) => {
  const { base, bank, unitAt, lineAt } = from;
  if (unitAt.size !== base.units.length || lineAt.size !== bank.lines.length) return measureDub(base, bank, edits);
  const raw = [...from.raw];
  const units = [...from.units];
  let { inSync } = from;
  const changed = [];
  const lines = /* @__PURE__ */ new Set();
  for (const key of keys) {
    const line = lineAt.get(key);
    if (line === void 0 || lines.has(line)) continue;
    lines.add(line);
    const n = unitAt.get(key);
    if (n === void 0) continue;
    raw[n] = edits?.[key] ? measureUnit(base, n, bank.lines[line], edits, bank.sampleRate) : base.units[n];
    inSync += Number(raw[n].inSync) - Number(from.raw[n].inSync);
    changed.push(n);
  }
  for (const n of changed) {
    units[n] = joined(raw, n, base);
    let prev = n - 1;
    while (prev >= 0 && !speaks(raw[prev])) prev--;
    if (prev >= 0) units[prev] = joined(raw, prev, base);
  }
  const fresh = [...lines].flatMap((line) => placedParts(bank, line, edits)).sort(byStart);
  const placed = [];
  let f = 0;
  for (const part of from.placed) {
    if (lines.has(part.line)) continue;
    while (f < fresh.length && byStart(fresh[f], part) < 0) placed.push(fresh[f++]);
    placed.push(part);
  }
  while (f < fresh.length) placed.push(fresh[f++]);
  return measureOf({ base, bank, raw, units, placed, inSync, unitAt, lineAt }, edits);
};
var renderPayload = (bank, edits) => {
  const rate = bank.sampleRate;
  const lines = bank.lines.map(
    ({ bankStart, length, maxStartShift, gain, speaker }) => ({ bankStart, length, maxStartShift, gain, speaker })
  );
  const own = /* @__PURE__ */ new Map();
  const lineFor = (index, part) => {
    if (!part.audio) return index;
    const { bankStart, length, gain } = part.audio;
    const id = `${bank.lines[index].speaker}\0${bankStart}:${length}:${gain}`;
    if (!own.has(id)) {
      own.set(id, lines.length);
      lines.push({ bankStart, length, gain, speaker: bank.lines[index].speaker });
    }
    return own.get(id);
  };
  const parts = bank.lines.flatMap(
    (base, index) => partsOf(edits, base, rate).filter((part) => !part.muted).map((part) => {
      const line = partLine(base, part);
      const from = Math.max(0, Math.min(line.length - 1, Math.round(part.from * rate)));
      return {
        line: lineFor(index, part),
        from,
        to: Math.max(from + 1, Math.min(line.length, Math.round(part.to * rate))),
        startSample: Math.max(0, Math.round(part.start * rate)),
        rate: part.rate,
        gainDb: part.gainDb,
        fadeIn: part.fadeIn,
        fadeOut: part.fadeOut,
        // Points at times of the line, as `from` and `to` are.
        ...part.vol?.length && { vol: part.vol }
      };
    })
  );
  return { lines, parts };
};

// services/syncTakes.ts
var readNeighbours = (units, n, several) => {
  const near = (step) => {
    for (let j = n + step; j >= 0 && j < units.length; j += step) {
      if (!several || units[j].speaker === units[n].speaker) return j;
    }
    return null;
  };
  return { before: near(-1), after: near(1) };
};
var SYNC_TAKE_ID = "sync";
var round4 = (seconds) => Math.round(seconds * 1e4) / 1e4;
var spokenToken = (token) => /[\p{L}\p{N}]/u.test(token);
var sayWords = (text) => text.split(/\s+/).filter(spokenToken);
var syncTakeWords = (line, readWords, sampleRate) => {
  if (!readWords?.length) return void 0;
  const shift = (line.dropped || 0) / sampleRate;
  const end = line.length / sampleRate;
  const words = readWords.filter(([text, start, stop]) => spokenToken(String(text)) && Number.isFinite(start) && Number.isFinite(stop)).map(([, start, stop]) => [round4(Math.min(end, Math.max(0, start - shift))), round4(Math.min(end, Math.max(0, stop - shift)))]);
  return words.length > 0 ? words : void 0;
};
var syncTakeOf = (line, text, words) => ({
  id: SYNC_TAKE_ID,
  kind: "sync",
  bankStart: line.bankStart,
  length: line.length,
  lead: line.lead,
  speech: line.speech,
  gain: line.gain,
  hash: line.hash,
  cutOff: false,
  cuts: line.cuts,
  crossfade: line.crossfade,
  dropped: line.dropped,
  ...line.maxStartShift !== void 0 && { maxStartShift: line.maxStartShift },
  ...line.chunks?.length && { chunks: line.chunks },
  ...words?.length && { words },
  ...line.speaker && { speaker: line.speaker },
  text
});
var takesOf = (takes, line, unit, sampleRate) => takes?.[line.key] ?? {
  takes: [{ ...syncTakeOf(line, unit.text, sampleRate ? syncTakeWords(line, unit.readWords, sampleRate) : void 0), cutOff: Boolean(unit.cutOff) }],
  active: SYNC_TAKE_ID
};
var HEADER_BYTES = 44;
var wavHeader = (dataBytes, sampleRate, float) => {
  const view = new DataView(new ArrayBuffer(HEADER_BYTES));
  const text = (at, value) => [...value].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  const bytes = float ? 4 : 2;
  text(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytes, true);
  view.setUint16(32, bytes, true);
  view.setUint16(34, bytes * 8, true);
  text(36, "data");
  view.setUint32(40, dataBytes, true);
  return view.buffer;
};
var samplesIn = async (wav, float) => {
  const head = new DataView(await wav.slice(0, HEADER_BYTES).arrayBuffer());
  const tag = (at) => String.fromCharCode(...[0, 1, 2, 3].map((i) => head.getUint8(at + i)));
  const bytes = float ? 4 : 2;
  if (head.byteLength < HEADER_BYTES || tag(0) !== "RIFF" || tag(8) !== "WAVE" || tag(36) !== "data" || head.getUint16(20, true) !== (float ? 3 : 1)) {
    throw new Error("The saved lines of this dub are not in the form takes need. Sync again to retake its lines.");
  }
  return (wav.size - HEADER_BYTES) / bytes;
};
var appendToBank = async (bankBlob, takesWav, { sampleRate, float, baseLength }) => {
  const had = await samplesIn(bankBlob, float);
  const added = await samplesIn(takesWav, float);
  if (had !== baseLength) {
    throw new Error("The saved lines of this dub don't match the server's copy. Sync again to retake its lines.");
  }
  const bytes = float ? 4 : 2;
  return new Blob([wavHeader((had + added) * bytes, sampleRate, float), bankBlob.slice(HEADER_BYTES), takesWav.slice(HEADER_BYTES)], { type: "audio/wav" });
};
var SHORT_SHARE = 0.6;
var MIN_SHORT_GAP = 1;
var isShort = (speech, spoken) => speech < spoken * SHORT_SHARE && spoken - speech >= MIN_SHORT_GAP;
var firstWordAt = (line, edits, sampleRate) => spokenSpan(line, partsOf(edits, line, sampleRate))?.start ?? line.startSample / sampleRate + line.lead;
var takeFit = (take, unit, firstWord, nextStart, tolerance) => {
  const spoken = Math.max(0, unit.srcEnd - unit.srcStart);
  const over = nextStart === null ? 0 : firstWord + take.speech - nextStart;
  const score = (take.cutOff ? 1e3 : 0) + Math.max(0, over) * 10 + Math.abs(take.speech - spoken);
  if (take.cutOff) return { tone: "cut", label: "Last word cut off", score, over };
  if (over > tolerance) return { tone: "over", label: `Runs ${over.toFixed(1)} s over`, score, over };
  if (isShort(take.speech, spoken)) return { tone: "short", label: "Ends early", score, over };
  return { tone: "fits", label: "Fits", score, over };
};
var putTake = ({
  bank,
  edits,
  baseReport,
  key,
  take
}) => {
  const rate = bank.sampleRate;
  const index = bank.lines.findIndex((line2) => line2.key === key);
  if (index === -1) return { bank, edits: edits ?? null, baseReport };
  const old = bank.lines[index];
  const firstWord = firstWordAt(old, edits, rate);
  const startSample = Math.max(0, Math.round((firstWord - take.lead) * rate));
  const { maxStartShift: _shift, chunks: _chunks, ...rest } = old;
  const line = {
    ...rest,
    bankStart: take.bankStart,
    length: take.length,
    startSample,
    lead: take.lead,
    speech: take.speech,
    gain: take.gain,
    hash: take.hash,
    cuts: take.cuts,
    crossfade: take.crossfade,
    dropped: take.dropped,
    locked: false,
    // The line is voiced as the speaker the take was read as: a take in a new speaker's voice moves it to their stem.
    ...take.speaker && { speaker: take.speaker },
    // Sync's own take keeps the edge limit Sync gave it, where it still starts where Sync put it.
    ...take.maxStartShift !== void 0 && startSample === old.startSample && { maxStartShift: take.maxStartShift }
  };
  if (take.chunks?.length) {
    const placed = spokenSpan(line, syncedParts({ ...line, chunks: take.chunks }, rate))?.start;
    const shift = placed === void 0 ? 0 : Math.round((firstWord - placed) * rate);
    line.chunks = take.chunks.map((chunk) => ({ ...chunk, startSample: Math.max(0, chunk.startSample + shift) }));
  }
  const lines = bank.lines.map((l, n) => n === index ? line : l);
  const nextBank = { ...bank, lines };
  const nextEdits = { ...edits ?? {} };
  const before = edits?.[key];
  delete nextEdits[key];
  const gainDb = before?.parts.find((part) => !part.copy)?.gainDb ?? 0;
  const copies = keptCopies(before?.parts, old);
  if (before && (before.locked || gainDb !== 0 || copies.length > 0)) {
    nextEdits[key] = { locked: before.locked, parts: [{ ...basePart(line, rate), gainDb }, ...copies] };
  }
  const cleanEdits = Object.keys(nextEdits).length > 0 ? nextEdits : null;
  const measured = measureTake(baseReport, nextBank, key, take);
  const voicedAs = take.speaker && take.speaker !== old.speaker ? { ...measured, units: measured.units.map((unit) => unit.key === key ? { ...unit, speaker: take.speaker } : unit) } : measured;
  return { bank: nextBank, edits: cleanEdits, baseReport: voicedAs };
};
var measureTake = (baseReport, bank, key, take) => {
  const n = baseReport.units.findIndex((unit2) => unit2.key === key);
  const from = baseReport.units[n]?.cueOffsets ? { ...baseReport, units: baseReport.units.map((u, i) => i === n ? { ...u, cueOffsets: void 0 } : u) } : baseReport;
  const measured = measureEdits(from, bank, null, [key]);
  const unit = measured.units[n];
  const spoken = Math.max(0, unit.srcEnd - unit.srcStart);
  const short = !unit.silent && (unit.overrun ?? 0) <= baseReport.tolerance && isShort(take.speech, spoken);
  const exceeded = !unit.silent && (unit.overrun ?? 0) > baseReport.tolerance;
  const units = measured.units.map(
    (u, i) => i === n ? {
      ...u,
      speech: take.speech,
      cutOff: take.cutOff,
      exceeded,
      exceededBy: exceeded ? unit.overrun ?? 0 : 0,
      short,
      shortBy: short ? spoken - take.speech : 0,
      // A suggestion was for the take it was made for, and only while the line still needs one.
      suggestion: exceeded || short ? u.suggestion : null,
      suggestionOver: exceeded || short ? u.suggestionOver ?? null : null,
      pauseTrimmed: 0,
      retakes: 0,
      fromDub: false,
      picked: take.kind !== "sync"
    } : u
  );
  return {
    ...measured,
    units,
    summary: {
      ...measured.summary,
      exceeded: units.filter((u) => u.exceeded).length,
      short: units.filter((u) => u.short).length,
      cutOff: units.filter((u) => u.cutOff).length
    }
  };
};

// services/autoDirector.ts
import { stripPauses } from "./linePauses.js";
import { stripTags } from "./lineTags.js";
import { kindOf } from "./chunkSync.js";

// services/lineJams.ts
var CLOSE_STEP = 0.05;
var RATE_STEP = 0.01;
var EPS = 1e-9;
var nonDecreasing = (values, by) => {
  const middle = (list) => {
    if (by === "squares") return list.reduce((a, b) => a + b, 0) / list.length;
    const sorted = [...list].sort((a, b) => a - b);
    const m = sorted.length >> 1;
    return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
  };
  const blocks = [];
  for (const value of values) {
    blocks.push({ list: [value], value });
    while (blocks.length > 1 && blocks[blocks.length - 2].value > blocks[blocks.length - 1].value) {
      const last = blocks.pop();
      const prev = blocks.pop();
      const list = [...prev.list, ...last.list];
      blocks.push({ list, value: middle(list) });
    }
  }
  return blocks.flatMap((block) => block.list.map(() => block.value));
};
var place = (lines, close, rate, from, to, by) => {
  const offsets = [];
  let running = 0;
  lines.forEach((line, i) => {
    offsets.push(running);
    running += line.step(close[i], rate[i]);
  });
  const high = to - running;
  if (from > high + EPS) return { at: null, offsets, running };
  const solved = nonDecreasing(lines.map((line, i) => line.want - offsets[i]), by);
  return { at: solved.map((u, i) => Math.min(high, Math.max(from, u)) + offsets[i]), offsets, running };
};
var jamPlans = (lines, { from, to, tolerance }) => {
  const close = lines.map(() => 0);
  const rate = lines.map(() => 1);
  const plans = [];
  const most = lines.reduce((sum, line) => sum + Math.ceil(line.maxClose / CLOSE_STEP) + Math.ceil((line.maxRate - 1) / RATE_STEP) + 1, 1);
  for (let round = 0; round <= most; round++) {
    let guide = null;
    for (const by of ["squares", "distance"]) {
      const { at } = place(lines, close, rate, from, to, by);
      if (!at) continue;
      guide ??= at;
      plans.push({ at, close: [...close], rate: [...rate] });
    }
    const step = lines.map((line, i) => line.step(close[i], rate[i]));
    const room = lines.map((line, i) => (i + 1 < lines.length ? lines[i + 1].src : Number.isFinite(to) ? to : Infinity) - line.src);
    const over = step.map((s, i) => s - room[i]);
    const useful = lines.map(() => guide === null);
    if (guide) {
      let start = 0;
      for (let i = 0; i < lines.length; i++) {
        const touches = i + 1 < lines.length && guide[i + 1] - guide[i] <= step[i] + 5e-3;
        if (touches) continue;
        const off = lines.some((line, k) => k >= start && k <= i && Math.abs(guide[k] - line.src) > tolerance);
        for (let k = start; k <= i; k++) useful[k] = off || over[k] > tolerance;
        start = i + 1;
      }
    }
    let pick = -1;
    lines.forEach((line, i) => {
      const spare = close[i] < line.maxClose - EPS || rate[i] < line.maxRate - EPS;
      if (useful[i] && spare && (pick < 0 || over[i] > over[pick])) pick = i;
    });
    if (pick < 0) break;
    if (close[pick] < lines[pick].maxClose - EPS) close[pick] = Math.min(lines[pick].maxClose, close[pick] + CLOSE_STEP);
    else rate[pick] = Math.min(lines[pick].maxRate, Math.round((rate[pick] + RATE_STEP) * 1e3) / 1e3);
  }
  return plans;
};

// services/linePlaces.ts
var QUICK_RATE = 1.15;

// services/autoDirector.ts
var fasterOf = (limits) => Math.max(limits.maxStretch, limits.maxFaster ?? 0);
var DEFAULT_AUTO_FIX_LIMITS = { maxMove: 0.25, maxStretch: 0.08 };
var lockedWords = (text) => stripTags(stripPauses(String(text || ""))).normalize("NFC").split(/\s+/).map((token) => token.replace(/[^\p{L}\p{N}\p{M}]+/gu, "").toLowerCase()).filter(Boolean);
var sameWords = (take, line) => {
  const a = lockedWords(take);
  const b = lockedWords(line);
  return a.length > 0 && a.length === b.length && a.every((word, i) => word === b[i]);
};
var takeWords = (take) => take.spoken ?? take.text;
var SILENT_BADNESS = 10;
var CUT_OFF_BADNESS = 5;
var MIN_GAIN = 0.03;
var EPS2 = 5e-3;
var MARGIN = 0.02;
var MOVE_COST = 0.1;
var STRETCH_COST = 2;
var CLOSE_COST = 0.05;
var JAM_SLACK = 0.3;
var MAX_PASSES = 3;
var lineBadness = (unit, report, margin = 0) => badnessOf(unit, report, margin)(unit.offset, unit.overrun, unit.joinAfter);
var badnessOf = (unit, report, margin) => {
  const { silent } = unit;
  const cutOff = unit.cutOff ? CUT_OFF_BADNESS : 0;
  const tolerance = report.tolerance - margin;
  const flagJoin = (report.join?.flagJoin ?? 0.15) + margin;
  const short = unit.short ? unit.shortBy * 0.5 : 0;
  return (offset, overrun, joinAfter) => {
    if (silent) return SILENT_BADNESS;
    const off = Math.max(0, Math.abs(offset ?? 0) - tolerance);
    const over = Math.max(0, (overrun ?? 0) - tolerance);
    const tight = joinAfter !== null && joinAfter !== void 0 && joinAfter < flagJoin ? flagJoin - joinAfter : 0;
    return cutOff + off + over * 1.5 + tight * 0.5 + short;
  };
};
var fitLabel = (unit, report) => {
  if (unit.silent) return "silent";
  if (unit.cutOff) return "cut off";
  const over = (unit.overrun ?? 0) - report.tolerance;
  if (over > EPS2) return `+${(unit.overrun ?? 0).toFixed(1)} s over`;
  const offset = unit.offset ?? 0;
  if (Math.abs(offset) - report.tolerance > EPS2) return offset > 0 ? `late ${offset.toFixed(2)} s` : `early ${(-offset).toFixed(2)} s`;
  if (unit.joinAfter !== null && unit.joinAfter !== void 0 && unit.joinAfter < (report.join?.flagJoin ?? 0.15)) return "tight join";
  if (unit.short) return `${unit.shortBy.toFixed(1)} s short`;
  return "fits";
};
var fitTone = (unit, report) => {
  if (unit.silent || unit.cutOff) return "silent";
  if ((unit.overrun ?? 0) - report.tolerance > EPS2) return "over";
  if (Math.abs(unit.offset ?? 0) - report.tolerance > EPS2) return "off";
  if (unit.joinAfter !== null && unit.joinAfter !== void 0 && unit.joinAfter < (report.join?.flagJoin ?? 0.15)) return "over";
  if (unit.short) return "short";
  return "ok";
};
var stripOf = (before, after) => before.units.map((unit) => {
  const now = after.units.find((u) => u.key === unit.key) ?? unit;
  return { key: unit.key, cueIds: unit.cueIds, start: unit.srcStart, end: unit.srcEnd, before: fitTone(unit, before), after: fitTone(now, after) };
});
var shiftParts = (parts, anchor, move, rate) => parts.map((part) => ({
  ...part,
  start: anchor + (part.start - anchor) / rate + move,
  rate: part.rate * rate
}));
var partJoinKinds = (line, unit, parts, sampleRate) => {
  const joins = Math.max(0, parts.length - 1);
  const words = syncTakeWords(line, unit.readWords, sampleRate);
  const tokens = sayWords(unit.text);
  if (!words?.length || words.length !== tokens.length) return Array(joins).fill("stop");
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  return sorted.slice(0, -1).map((part) => {
    let w = -1;
    words.forEach(([, end], i) => {
      if (end <= part.to + 0.03) w = i;
    });
    return w === -1 ? "stop" : kindOf(tokens[w]);
  });
};
var joinFloor = (kind, join) => {
  const j = join ?? {};
  const want = kind === "stop" ? j.stopGap ?? 0.25 : kind === "comma" ? j.commaGap ?? 0.18 : j.wordGap ?? 0.12;
  return Math.max(0, want - (j.leadPad ?? 0.01) - (j.trailPad ?? 0.02));
};
var pauseRoom = (parts, kinds, join) => {
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  return sorted.slice(0, -1).map((part, i) => Math.max(0, sorted[i + 1].start - partEnd(part) - joinFloor(kinds[i] ?? "stop", join)));
};
var closeUpParts = (parts, room, amount) => {
  const total = room.reduce((a, b) => a + b, 0);
  if (!(amount > 0) || !(total > 0)) return parts;
  const share = Math.min(1, amount / total);
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  let shift = 0;
  const moved = /* @__PURE__ */ new Map();
  sorted.forEach((part, i) => {
    if (i > 0) shift += room[i - 1] * share;
    moved.set(part, part.start - shift);
  });
  return parts.map((part) => ({ ...part, start: moved.get(part) ?? part.start }));
};
var round3 = (n) => Math.round(n * 1e3) / 1e3;
var overlapSeconds = (mine, others) => {
  let total = 0;
  for (const a of mine) {
    if (a.muted || a.copy) continue;
    for (const b of others) {
      if (b.muted) continue;
      total += Math.max(0, Math.min(partEnd(a), partEnd(b)) - Math.max(a.start, b.start));
    }
  }
  return total;
};
var tryParts = (line, unit, parts, around, report) => {
  const span = spokenSpan(line, parts);
  if (!span || parts.some((part) => part.start < 0)) return null;
  const offset = span.start - unit.srcStart;
  const overrun = around.nextSrc === null ? 0 : Math.max(0, span.end - around.nextSrc);
  const joinAfter = around.next?.placedStart !== null && around.next?.placedStart !== void 0 ? around.next.placedStart - span.end : null;
  const mine = lineBadness({ ...unit, offset, overrun, joinAfter, silent: false }, report, MARGIN);
  const prevJoin = around.prev?.placedEnd !== null && around.prev?.placedEnd !== void 0 ? span.start - around.prev.placedEnd : null;
  const prev = around.prev ? lineBadness({ ...around.prev, joinAfter: prevJoin }, report, MARGIN) : 0;
  return { mine, prev, joinAfter, overlap: overlapSeconds(parts, around.near) };
};
var CLOSE_STEPS = 15;
var bestTiming = (line, unit, base, current, kinds, around, report, limits, fullRoom = false) => {
  const now = tryParts(line, unit, current, around, report);
  if (!now) return null;
  const anchor = spokenSpan(line, base)?.start ?? 0;
  const room = pauseRoom(base, kinds, report.join);
  const total = room.reduce((a, b) => a + b, 0);
  const closes = [0];
  if (total >= 0.02) {
    const step = Math.max(0.02, total / CLOSE_STEPS);
    for (let c = step; c < total - 1e-9; c += step) closes.push(round3(c));
    closes.push(round3(total));
  }
  const movesBy = (step) => {
    const out = [];
    for (let m = -limits.maxMove; m <= limits.maxMove + 1e-9; m += step) out.push(round3(m));
    if (!out.includes(0)) out.push(0);
    return out;
  };
  const fine = movesBy(0.01);
  const coarse = movesBy(0.02);
  const rates = [1];
  const maxFaster = limits.maxFaster ?? limits.maxStretch;
  for (let s = 0.01; s <= Math.max(limits.maxStretch, maxFaster) + 1e-9; s += 0.01)
    rates.push(...s <= maxFaster + 1e-9 ? [round3(1 + s)] : [], ...s <= limits.maxStretch + 1e-9 ? [round3(1 - s)] : []);
  const same = base === current;
  const words = spokenParts(line, base);
  const heard = base.map((part, i) => part.muted || part.copy ? -1 : i).filter((i) => i >= 0);
  const near = around.near.filter((part) => !part.muted).map((part) => ({ start: part.start, end: partEnd(part) }));
  const errorOf = badnessOf({ ...unit, silent: false }, report, MARGIN);
  const prevErrorOf = around.prev ? badnessOf(around.prev, report, MARGIN) : null;
  const prevEnd = around.prev?.placedEnd ?? null;
  const nextStart = around.next?.placedStart ?? null;
  const roomJoin = (report.join?.flagJoin ?? 0.15) + MARGIN;
  let best = null;
  for (const close of closes) {
    if (best && !(close * CLOSE_COST < best.cost - 1e-9)) break;
    const closed = closeUpParts(base, room, close);
    for (const rate of rates) {
      if (best && !(close * CLOSE_COST + Math.abs(rate - 1) * STRETCH_COST < best.cost - 1e-9)) continue;
      const starts = closed.map((part) => anchor + (part.start - anchor) / rate);
      const lengths = closed.map((part) => (part.to - part.from) / (part.rate * rate));
      const said = words.map(({ index, from, to }) => {
        const part = closed[index];
        return { start: starts[index], first: (from - part.from) / (part.rate * rate), last: (to - part.from) / (part.rate * rate) };
      });
      for (const move of close === 0 ? fine : coarse) {
        if (same && close === 0 && move === 0 && rate === 1) continue;
        if (best && !(close * CLOSE_COST + Math.abs(move) * MOVE_COST + Math.abs(rate - 1) * STRETCH_COST < best.cost - 1e-9)) continue;
        if (said.length === 0 || starts.some((start) => start + move < 0)) continue;
        let first = Infinity;
        let last = -Infinity;
        for (const part of said) {
          first = Math.min(first, part.start + move + part.first);
          last = Math.max(last, part.start + move + part.last);
        }
        const joinAfter = nextStart === null ? null : nextStart - last;
        const mine = errorOf(first - unit.srcStart, around.nextSrc === null ? 0 : Math.max(0, last - around.nextSrc), joinAfter);
        const prev = prevErrorOf ? prevErrorOf(around.prev.offset, around.prev.overrun, prevEnd === null ? null : first - prevEnd) : 0;
        if (prev > now.prev + EPS2) continue;
        const cost = mine + prev + close * CLOSE_COST + Math.abs(move) * MOVE_COST + Math.abs(rate - 1) * STRETCH_COST;
        if (best && !(cost < best.cost - 1e-9)) continue;
        let overlap = 0;
        for (const i of heard) {
          const start = starts[i] + move;
          const end = start + lengths[i];
          for (const other of near) overlap += Math.max(0, Math.min(end, other.end) - Math.max(start, other.start));
        }
        if (overlap > now.overlap + 1e-6) continue;
        if (fullRoom && (overlap > 1e-6 || joinAfter !== null && joinAfter < roomJoin)) continue;
        best = { closed, close, move, rate, cost, mine, prev };
      }
    }
  }
  if (!best) return null;
  const gain = now.mine + now.prev - (best.mine + best.prev);
  if (gain < MIN_GAIN) return null;
  return { close: best.close, move: best.move, rate: best.rate, parts: shiftParts(best.closed, anchor, best.move, best.rate) };
};
var timingWords = (close, move, rate) => {
  const parts = [];
  if (close > 0) parts.push(`closed up ${close.toFixed(2)} s of the pauses Sync added inside it`);
  if (move !== 0) parts.push(`moved ${move > 0 ? "+" : "−"}${Math.abs(move).toFixed(2)} s`);
  if (rate !== 1) parts.push(`stretched to ${rate.toFixed(2)}×, pitch kept`);
  const text = parts.length ? parts.join(", ") : "put back where Sync placed it";
  const kind = parts.length === 0 ? null : parts.length > 1 ? "timing" : close > 0 ? "pauses" : move !== 0 ? "move" : "stretch";
  return { text: text.charAt(0).toUpperCase() + text.slice(1), kind };
};
var spokenAt = (units, from, step) => {
  for (let i = from; i >= 0 && i < units.length; i += step) if (units[i].placedStart !== null && units[i].placedEnd !== null) return units[i];
  return null;
};
var windowOf = (report, n) => [n - 1, n, n + 1].filter((i) => i >= 0 && i < report.units.length);
var better = (before, after, n) => {
  let gain = 0;
  for (const i of windowOf(before, n)) {
    const was = lineBadness(before.units[i], before);
    const is = lineBadness(after.units[i], after);
    if (is > was + EPS2) return null;
    gain += was - is;
  }
  return gain;
};
var leftFor = (unit, report, reason, retakes = { retaken: 0, held: false }) => {
  const made = leftForTiming(unit, report, reason);
  if (made.reason === "by_hand" || made.reason === "changed") return made;
  if (retakes.held) return { ...made, why: `${made.why} Not read again: the next retake would have gone over your credit ceiling.` };
  if (retakes.retaken > 0)
    return {
      ...made,
      why: `Read again ${retakes.retaken === 1 ? "once" : `${retakes.retaken} times`} in the same words, and no take fits yet. ${made.reason === "too_long" ? "It needs fewer words, and Auto-fix never changes words." : made.reason === "too_short" ? "A fuller wording would fill it; Auto-fix never changes words." : made.why}`
    };
  return made;
};
var leftForTiming = (unit, report, reason) => {
  const label = fitLabel(unit, report);
  const base = { key: unit.key, cueIds: unit.cueIds, text: unit.text, label, suggestion: unit.suggestion ?? null };
  if (reason === "by_hand") return { ...base, reason, why: "You placed or locked this line by hand, so Auto-fix left it as you have it." };
  if (reason === "changed") return { ...base, reason, why: "The line changed since Sync: Dub & sync voices it again first." };
  if (unit.silent || unit.cutOff)
    return { ...base, reason: "needs_retake", why: unit.silent ? "The line came back silent: it needs a retake." : "Its last word is cut off: it needs a retake." };
  const over = (unit.overrun ?? 0) - report.tolerance;
  if (over > EPS2)
    return {
      ...base,
      reason: "too_long",
      why: `It still runs ${(unit.overrun ?? 0).toFixed(1)} s into the next line. Moving and stretching within your limits can't fit it: it needs a faster read or fewer words, and Auto-fix never changes words.`
    };
  if (unit.short)
    return { ...base, reason: "too_short", why: `It ends ${unit.shortBy.toFixed(1)} s before the speaker stops. A slower read or a fuller wording fills it; Auto-fix never changes words.` };
  if (Math.abs(unit.offset ?? 0) - report.tolerance > EPS2)
    return { ...base, reason: "off_sync", why: `It starts ${Math.abs(unit.offset ?? 0).toFixed(2)} s ${(unit.offset ?? 0) > 0 ? "late" : "early"}. Moving it further would crowd the line beside it or go past your limit.` };
  return { ...base, reason: "tight_join", why: "It ends right against the next line. There is no silence to move it into within your limits." };
};
var autoDirect = (state, limits = DEFAULT_AUTO_FIX_LIMITS) => {
  const startBank = state.syncBank;
  const startEdits = state.syncEdits ?? null;
  const rate = startBank.sampleRate;
  let bank = startBank;
  let base = state.syncBaseReport;
  let edits = startEdits;
  let takes = state.syncTakes ?? null;
  let dub = measureDub(base, bank, edits);
  let report = dub.report;
  const dubBefore = report;
  const lineIndex = /* @__PURE__ */ new Map();
  startBank.lines.forEach((l, i) => lineIndex.has(l.key) || lineIndex.set(l.key, i));
  const lineOf = (key) => bank.lines[lineIndex.get(key) ?? -1];
  const pending = new Set((state.syncPendingLines ?? []).map(String));
  const own = /* @__PURE__ */ new Set([...state.ownEdits ?? [], ...Object.entries(startEdits ?? {}).filter(([, edit]) => isAutoEdit(edit)).map(([key]) => key)]);
  const byHand = new Set(Object.entries(startEdits ?? {}).filter(([key, edit]) => edit && !own.has(key)).map(([key]) => key));
  const rejected = new Set(state.rejectedTakes ?? []);
  const changes = /* @__PURE__ */ new Map();
  const log = [];
  const left = [];
  const isBad = (unit, r) => lineBadness(unit, r) > EPS2;
  const badBefore = dubBefore.units.filter((unit) => isBad(unit, dubBefore)).length;
  const noteChange = (unit, before, patch) => {
    const had = changes.get(unit.key);
    changes.set(unit.key, {
      key: unit.key,
      cueIds: unit.cueIds,
      text: unit.text,
      after: "",
      ...had,
      ...patch,
      before: had?.before ?? before,
      kind: had?.kind === "take" ? "take" : patch.kind ?? had?.kind ?? "move"
    });
  };
  const baseParts = /* @__PURE__ */ new Map();
  const originOf = (key, line) => {
    if (!own.has(key) || line.hash !== startBank.lines[lineIndex.get(key) ?? -1]?.hash) return null;
    return state.origin?.[key] ?? (isAutoEdit(startEdits?.[key]) ? syncedParts(line, rate) : null);
  };
  const skipped = /* @__PURE__ */ new Map();
  const planTiming = (n, nextShift = 0, fullRoom = false) => {
    const unit = report.units[n];
    const key = unit.key;
    if (byHand.has(key) || pending.has(key)) return "skip";
    const line = lineOf(key);
    if (!line || edits?.[key]?.locked) return "skip";
    const parts = partsOf(edits, line, rate);
    if (parts.some((part) => part.copy)) {
      skipped.set(key, "by_hand");
      return "skip";
    }
    const origin = originOf(key, line);
    const start = baseParts.get(key) ?? { parts: origin ?? parts, hadEdit: origin ? false : Boolean(edits?.[key]) };
    const prev = n > 0 ? spokenAt(report.units, n - 1, -1) : null;
    const nextNow = spokenAt(report.units, n + 1, 1);
    const next = nextNow && nextShift > 0 && nextNow.placedStart !== null ? { ...nextNow, placedStart: nextNow.placedStart - nextShift } : nextNow;
    const nearKeys = new Set([prev?.key, next?.key, base.units[n - 1]?.key, base.units[n + 1]?.key].filter((k) => Boolean(k) && k !== key));
    const near = [...nearKeys].map((k) => lineIndex.get(k) ?? -1).filter((i) => i >= 0).sort((a, b) => a - b).map((i) => bank.lines[i]).flatMap((l) => partsOf(edits, l, rate).map((part) => nextShift > 0 && l.key === nextNow?.key ? { ...part, start: part.start - nextShift } : part));
    const kinds = takes?.[key] && takes[key].active !== SYNC_TAKE_ID ? Array(Math.max(0, start.parts.length - 1)).fill("stop") : partJoinKinds(line, unit, start.parts, rate);
    const timing = bestTiming(line, unit, start.parts, parts, kinds, { prev, next, nextSrc: base.units[n + 1]?.srcStart ?? null, near }, report, { ...limits, maxFaster: maxRateOf(unit) - 1 }, fullRoom);
    if (!timing) return null;
    const backToSync = timing.close === 0 && timing.move === 0 && timing.rate === 1 && !start.hadEdit;
    const tried = { ...edits ?? {} };
    if (backToSync) delete tried[key];
    else tried[key] = { ...edits?.[key] ?? {}, locked: false, parts: timing.parts, auto: autoMark(timing.parts) };
    const triedDub = remeasureDub(dub, tried, [key]);
    return { timing, start, edits: tried, dub: triedDub, report: triedDub.report, gain: better(report, triedDub.report, n) ?? -1, what: timingWords(timing.close, timing.move, timing.rate) };
  };
  const applyTiming = (n, plan, before, forLine) => {
    const key = report.units[n].key;
    const was = fitLabel(report.units[n], report);
    if (!baseParts.has(key)) baseParts.set(key, plan.start);
    edits = plan.edits;
    dub = plan.dub;
    report = plan.report;
    const { timing, what } = plan;
    if (!what.kind && changes.get(key)?.kind !== "take") changes.delete(key);
    else
      noteChange(report.units[n], before, {
        kind: what.kind ?? "take",
        move: timing.move !== 0 ? timing.move : void 0,
        rate: timing.rate !== 1 ? timing.rate : void 0,
        closed: timing.close > 0 ? timing.close : void 0
      });
    const why = forLine === void 0 ? "" : ` to make room for line ${report.units[forLine]?.cueIds[0] ?? forLine + 1}`;
    log.push({ key, text: `${what.text}${why}: ${was} → ${fitLabel(report.units[n], report)}.`, result: "kept" });
  };
  const maxRateOf = (unit) => Math.max(1, Math.min(1 + fasterOf(limits), Math.floor(QUICK_RATE / Math.max(1, unit.stretched ?? 1) * 100 + 1e-6) / 100));
  const mayMove = (unit, anchor, anchorEnd, at, end) => Math.abs(at - anchor) <= limits.maxMove + 1e-6 || Math.max(Math.abs(at - unit.srcStart), Math.abs(end - unit.srcEnd)) < Math.max(Math.abs(anchor - unit.srcStart), Math.abs(anchorEnd - unit.srcEnd)) + EPS2;
  const releaseJams = () => {
    if (limits.maxMove <= 0) return false;
    const tolerance = report.tolerance - MARGIN;
    const flagJoin = report.join?.flagJoin ?? 0.15;
    const shapeOf = (n) => {
      const unit = report.units[n];
      const line = lineOf(unit.key);
      if (!line || unit.silent || unit.placedStart === null || byHand.has(unit.key) || pending.has(unit.key) || edits?.[unit.key]?.locked) return null;
      const now = partsOf(edits, line, rate);
      if (now.some((part) => part.copy || part.muted)) return null;
      const origin = originOf(unit.key, line);
      const start = baseParts.get(unit.key) ?? { parts: origin ?? now, hadEdit: origin ? false : Boolean(edits?.[unit.key]) };
      const span = spokenSpan(line, start.parts);
      if (!span) return null;
      const anchor = span.start;
      const kinds = takes?.[unit.key] && takes[unit.key].active !== SYNC_TAKE_ID ? Array(Math.max(0, start.parts.length - 1)).fill("stop") : partJoinKinds(line, unit, start.parts, rate);
      const room = pauseRoom(start.parts, kinds, report.join);
      const partsAt = (close, r, at) => shiftParts(closeUpParts(start.parts, room, close), anchor, at - anchor, r);
      const reach = (close, r) => {
        const parts = partsAt(close, r, 0);
        return { head: -Math.min(...parts.map((p) => p.start)), words: spokenSpan(line, parts).end, tail: Math.max(...parts.map(partEnd)) };
      };
      return { n, unit, line, start, anchor, anchorEnd: span.end, partsAt, reach, maxClose: room.reduce((a, b) => a + b, 0) };
    };
    const reachNow = (n) => {
      const unit = report.units[n];
      const line = lineOf(unit.key);
      if (!line || unit.placedStart === null || unit.placedEnd === null) return null;
      const parts = partsOf(edits, line, rate).filter((p) => !p.muted && !p.copy);
      if (parts.length === 0) return null;
      return { at: unit.placedStart, head: unit.placedStart - Math.min(...parts.map((p) => p.start)), words: unit.placedEnd - unit.placedStart, tail: Math.max(...parts.map(partEnd)) - unit.placedStart };
    };
    const stepBetween = (a, headB, na, nb) => {
      const least = Math.max(a.words + flagJoin + MARGIN, a.tail + headB);
      const [ua, ub] = [report.units[na], report.units[nb]];
      const talkOver = (ua.speaker || "") !== (ub.speaker || "") && ub.srcStart < ua.srcEnd;
      return talkOver && ua.placedStart !== null && ub.placedStart !== null ? Math.min(least, ub.placedStart - ua.placedStart) : least;
    };
    const spokenLines = report.units.map((unit, n) => ({ unit, n })).filter(({ unit }) => unit.placedStart !== null && !unit.silent).map(({ n }) => n);
    const shapes = spokenLines.map(shapeOf);
    const reaches = spokenLines.map(reachNow);
    let any = false;
    for (let a = 0; a < shapes.length; ) {
      if (!shapes[a]) {
        a++;
        continue;
      }
      let b = a;
      while (b + 1 < shapes.length && shapes[b + 1] && reaches[b] && reaches[b + 1] && reaches[b + 1].at - reaches[b].at - stepBetween(reaches[b], reaches[b + 1].head, spokenLines[b], spokenLines[b + 1]) < JAM_SLACK) b++;
      const run = shapes.slice(a, b + 1);
      const [first, last] = [a, b];
      a = b + 1;
      if (!run.some(({ unit }) => Math.abs(unit.offset ?? 0) > report.tolerance + EPS2 || (unit.overrun ?? 0) > report.tolerance + EPS2)) continue;
      const before = first > 0 ? reaches[first - 1] : null;
      const after = last + 1 < reaches.length ? reaches[last + 1] : null;
      const head = run[0].reach(0, 1).head;
      const from = Math.max(head, before ? before.at + stepBetween(before, head, spokenLines[first - 1], run[0].n) : -Infinity);
      const lines = run.map((shape, i) => {
        const { unit } = shape;
        const now = unit.placedStart;
        const own2 = mayMove(unit, shape.anchor, shape.anchorEnd, unit.srcStart, shape.anchorEnd + unit.srcStart - shape.anchor) ? unit.srcStart : Math.min(shape.anchor + limits.maxMove, Math.max(shape.anchor - limits.maxMove, unit.srcStart));
        return {
          src: unit.srcStart,
          want: Math.abs(now - unit.srcStart) <= tolerance ? now : own2,
          maxClose: shape.maxClose,
          maxRate: maxRateOf(unit),
          step: (close, r) => {
            const reach = shape.reach(close, r);
            if (i + 1 < run.length) return stepBetween(reach, run[i + 1].reach(0, 1).head, shape.n, run[i + 1].n);
            return after ? stepBetween(reach, after.head, shape.n, spokenLines[last + 1]) : reach.tail;
          }
        };
      });
      const plans = jamPlans(lines, { from, to: after ? after.at : Infinity, tolerance });
      const costOf = (plan) => {
        let bad = 0;
        let changed = 0;
        run.forEach((shape, i) => {
          const { unit } = shape;
          const end = plan.at[i] + shape.reach(plan.close[i], plan.rate[i]).words;
          const next = i + 1 < run.length ? plan.at[i + 1] : after?.at ?? null;
          const nextSrc = base.units[shape.n + 1]?.srcStart ?? null;
          bad += lineBadness({ ...unit, offset: plan.at[i] - unit.srcStart, overrun: nextSrc === null ? 0 : Math.max(0, end - nextSrc), joinAfter: next === null ? null : next - end }, report, MARGIN);
          changed += plan.close[i] * CLOSE_COST + (plan.rate[i] - 1) * STRETCH_COST;
        });
        return bad + changed;
      };
      const ranked = plans.map((plan) => ({ plan, cost: costOf(plan) })).sort((x, y) => x.cost - y.cost).slice(0, 12);
      const near = [first - 1, last + 1].filter((k) => k >= 0 && k < spokenLines.length).map((k) => spokenLines[k]);
      const watched = [...run.map((shape) => shape.n), ...near];
      const errorsOf = (r) => watched.map((n) => lineBadness(r.units[n], r));
      const was = errorsOf(report);
      const fitted = errorsOf(dubBefore).map((bad) => bad <= EPS2);
      for (const { plan } of ranked) {
        const tried = { ...edits ?? {} };
        const moved = run.map((shape, i) => Math.abs(plan.at[i] - shape.unit.placedStart) > 2e-3 || plan.close[i] > 0 || plan.rate[i] !== 1 || baseParts.has(shape.unit.key));
        run.forEach((shape, i) => {
          if (!moved[i]) return;
          const parts = shape.partsAt(plan.close[i], plan.rate[i], plan.at[i]);
          tried[shape.unit.key] = { ...edits?.[shape.unit.key] ?? {}, locked: false, parts, auto: autoMark(parts) };
        });
        if (run.some((shape, i) => moved[i] && !mayMove(shape.unit, shape.anchor, shape.anchorEnd, plan.at[i], plan.at[i] + shape.reach(plan.close[i], plan.rate[i]).words))) continue;
        const triedDub = remeasureDub(dub, tried, run.filter((_, i) => moved[i]).map((shape) => shape.unit.key));
        const triedReport = triedDub.report;
        const is = errorsOf(triedReport);
        if (is.some((bad, k) => fitted[k] && bad > EPS2 && bad > was[k] + EPS2) || Math.max(...is) > Math.max(...was) + EPS2) continue;
        if (was.reduce((x, y) => x + y, 0) - is.reduce((x, y) => x + y, 0) < MIN_GAIN) continue;
        if (triedReport.summary.inSync < report.summary.inSync || triedReport.summary.overlaps > report.summary.overlaps) continue;
        const previous = report;
        edits = tried;
        dub = triedDub;
        report = triedReport;
        run.forEach((shape, i) => {
          if (!moved[i]) return;
          const { key } = shape.unit;
          if (!baseParts.has(key)) baseParts.set(key, shape.start);
          const move = round3(plan.at[i] - shape.anchor);
          const close = round3(plan.close[i]);
          const what = timingWords(close, Math.abs(move) < 5e-3 ? 0 : move, plan.rate[i]);
          if (!what.kind && changes.get(key)?.kind !== "take") changes.delete(key);
          else
            noteChange(shape.unit, fitLabel(previous.units[shape.n], previous), {
              kind: what.kind ?? "take",
              move: Math.abs(move) < 5e-3 ? void 0 : move,
              rate: plan.rate[i] !== 1 ? plan.rate[i] : void 0,
              closed: close > 0 ? close : void 0
            });
          log.push({ key, text: `${what.text}, placed with the lines run into it: ${fitLabel(previous.units[shape.n], previous)} → ${fitLabel(report.units[shape.n], report)}.`, result: "kept" });
        });
        any = true;
        break;
      }
    }
    return any;
  };
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changedThisPass = false;
    for (let n = 0; n < base.units.length; n++) {
      const unit0 = report.units[n];
      if (!isBad(unit0, report)) continue;
      const key = unit0.key;
      if (byHand.has(key)) {
        skipped.set(key, "by_hand");
        continue;
      }
      if (pending.has(key)) {
        skipped.set(key, "changed");
        continue;
      }
      const before = fitLabel(unit0, report);
      const line0 = lineOf(key);
      const baseUnit = base.units[n];
      const list2 = line0 && baseUnit ? takesOf(takes, line0, baseUnit, rate) : null;
      if (line0 && list2 && list2.active === SYNC_TAKE_ID && list2.takes.length > 1 && !baseParts.has(key)) {
        let pick = null;
        list2.takes.forEach((take, i) => {
          if (take.id === list2.active || take.cutOff || rejected.has(take.id)) return;
          if (!sameWords(takeWords(take), unit0.text) || !sameWords(take.text, unit0.text)) {
            if (pass === 0) log.push({ key, text: `Take ${i + 1} says other words, so it is not used.`, result: "undone" });
            return;
          }
          const put = putTake({ bank, edits, baseReport: base, key, take });
          const tried = measureDub(put.baseReport, put.bank, put.edits);
          const gain = better(report, tried.report, n);
          if (gain !== null && gain >= MIN_GAIN && (!pick || gain > pick.gain)) pick = { take, number: i + 1, put, dub: tried, gain };
        });
        if (pick) {
          const chosen = pick;
          ({ bank, edits } = chosen.put);
          base = chosen.put.baseReport;
          dub = chosen.dub;
          report = dub.report;
          takes = { ...takes ?? {}, [key]: { ...takes?.[key] ?? list2, active: chosen.take.id } };
          noteChange(unit0, before, { kind: "take", takeId: chosen.take.id, takeNumber: chosen.number, ...chosen.take.direction && { takeDirection: chosen.take.direction } });
          log.push({ key, text: `Played take ${chosen.number}${chosen.take.direction ? ` (${chosen.take.direction})` : ""}, already in the project: ${before} → ${fitLabel(report.units[n], report)}.`, result: "kept" });
          changedThisPass = true;
        }
      }
      const own2 = planTiming(n);
      if (own2 === "skip") continue;
      if (own2 && own2.gain >= MIN_GAIN && own2.report.summary.overlaps <= report.summary.overlaps) {
        applyTiming(n, own2, before);
        changedThisPass = true;
      } else if (own2 && pass === 0) {
        log.push({ key, text: `${own2.what.text}: a line beside it got worse. Put back.`, result: "undone" });
      }
      const still = report.units[n];
      const late = (still.offset ?? 0) - (report.tolerance - MARGIN);
      if (n === 0 || !isBad(still, report) || late <= EPS2) continue;
      const p = n - 1;
      const full = planTiming(p, late, true);
      const room = full && full !== "skip" ? full : planTiming(p, late);
      if (!room || room === "skip") continue;
      const saved = { bank, base, edits, dub, report };
      edits = room.edits;
      dub = room.dub;
      report = room.report;
      const then = planTiming(n);
      const joint = then && then !== "skip" ? then : null;
      const gainPrev = joint ? better(saved.report, joint.report, p) : null;
      const gainHere = joint ? better(saved.report, joint.report, n) : null;
      if (joint && gainPrev !== null && gainHere !== null && gainHere >= MIN_GAIN && joint.report.summary.overlaps <= saved.report.summary.overlaps) {
        ({ bank, base, edits, dub, report } = saved);
        applyTiming(p, room, fitLabel(saved.report.units[p], saved.report), n);
        applyTiming(n, joint, before);
        changedThisPass = true;
      } else {
        ({ bank, base, edits, dub, report } = saved);
      }
    }
    if (releaseJams()) changedThisPass = true;
    if (!changedThisPass) break;
  }
  const settled = measureEdits(base, bank, edits);
  for (const unit of settled.units) {
    if (!isBad(unit, settled)) continue;
    left.push(leftFor(unit, settled, skipped.get(unit.key), { retaken: state.retaken?.[unit.key] ?? 0, held: Boolean(state.held?.includes(unit.key)) }));
    if (!skipped.has(unit.key)) log.push({ key: unit.key, text: `Still ${fitLabel(unit, settled)}: left for you.`, result: "left" });
  }
  const final = measureEdits(base, bank, edits);
  const worse = final.summary.inSync < dubBefore.summary.inSync || final.summary.overlaps > dubBefore.summary.overlaps;
  const list = [...changes.values()].map((change) => {
    const n = final.units.findIndex((u) => u.key === change.key);
    return { ...change, after: n === -1 ? change.after : fitLabel(final.units[n], final) };
  });
  const outcome = {
    at: Date.now(),
    strip: stripOf(dubBefore, worse ? dubBefore : final),
    lines: dubBefore.units.length,
    inSyncBefore: dubBefore.summary.inSync,
    inSyncAfter: worse ? dubBefore.summary.inSync : final.summary.inSync,
    badBefore,
    changes: worse ? [] : list,
    left: worse ? dubBefore.units.filter((unit) => isBad(unit, dubBefore)).map((unit) => leftFor(unit, dubBefore)) : left,
    log
  };
  if (worse || list.length === 0) return { outcome, updates: null };
  return {
    outcome,
    updates: {
      syncBank: bank,
      syncBaseReport: base,
      syncEdits: edits && Object.keys(edits).length > 0 ? edits : null,
      syncReport: final,
      syncTakes: takes
    }
  };
};

// services/autoRetake.ts
import { kindOf as kindOf2 } from "./chunkSync.js";
import { sourcePauseCuts } from "./sourceCuts.js";
import { takeDiffers } from "./takeChecks.js";
var INNER_PAUSE = 0.3;
var withInnerPauses = (text, seconds = INNER_PAUSE) => {
  const tokens = String(text || "").trim().split(/\s+/).filter(Boolean);
  let marked = false;
  const out = tokens.map((token, i) => {
    if (i === tokens.length - 1 || kindOf2(token) === "word" || /\[pause/.test(tokens[i + 1] ?? "")) return token;
    marked = true;
    return `${token} [pause ${seconds}s]`;
  });
  return marked ? out.join(" ") : null;
};
var lettersIn = (text) => text.normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "").length;
var withPhraseCommas = (text, cues) => {
  const cuts = sourcePauseCuts(cues, text, { minPause: 0.3 });
  const at = new Set(cuts.map((cut) => cut.letters));
  const tokens = String(text || "").trim().split(/\s+/).filter(Boolean);
  let letters = 0;
  let marked = false;
  const out = tokens.map((token, i) => {
    letters += lettersIn(token);
    if (i === tokens.length - 1 || !at.has(letters) || kindOf2(token) !== "word" || lettersIn(token) === 0) return token;
    marked = true;
    return `${token},`;
  });
  return marked ? out.join(" ") : null;
};
var retakeAsks = (item, text, perLine, commas = null) => {
  const asks = item.reason === "too_long" ? [{ direction: "faster" }, { direction: "faster" }, { direction: "faster" }] : item.reason === "too_short" ? (() => {
    const paused = withInnerPauses(text);
    if (commas) return [{ direction: "same", text: commas }, { direction: "slower", text: commas }, { direction: "slower" }];
    return paused ? [{ direction: "slower" }, { direction: "slower", text: paused }, { direction: "slower" }] : [{ direction: "slower" }, { direction: "slower" }, { direction: "slower" }];
  })() : item.reason === "needs_retake" ? [{ direction: "same" }, { direction: "same" }, { direction: "same" }] : [];
  return asks.slice(0, Math.max(0, perLine));
};
var creditsFor = (text, factor = 1) => Math.max(1, Math.ceil(String(text || "").length * (factor > 0 ? factor : 1)));
var planRetakes = (left, report, limits, factor = 1, segments = null) => left.flatMap((item) => {
  const unit = report.units.find((u) => u.key === item.key);
  if (!unit) return [];
  const ids = new Set(unit.cueIds.map(String));
  const commas = segments && item.reason === "too_short" ? withPhraseCommas(unit.text, segments.filter((seg) => ids.has(String(seg.id)))) : null;
  const asks = item.reason === "too_short" && unit.voiceCommas?.length ? Array.from({ length: Math.max(0, Math.min(3, limits.perLine)) }, () => ({ direction: "slower" })) : retakeAsks(item, unit.text, limits.perLine, commas);
  if (asks.length === 0) return [];
  return [{ key: item.key, cueIds: item.cueIds, text: unit.text, reason: item.reason, asks, creditsEach: creditsFor(unit.pausedText || unit.text, factor) }];
});
var HEADER_BYTES2 = 44;
var takeSamples = async (bankBlob, take, float) => {
  const bytes = float ? 4 : 2;
  const from = HEADER_BYTES2 + take.bankStart * bytes;
  const buffer = await bankBlob.slice(from, from + take.length * bytes).arrayBuffer();
  if (float) return new Float32Array(buffer);
  const ints = new Int16Array(buffer);
  const out = new Float32Array(ints.length);
  for (let i = 0; i < ints.length; i++) out[i] = ints[i] / 32768;
  return out;
};
var notSameRead = (before, after, sampleRate, { level = true } = {}) => takeDiffers(before, after, sampleRate, { level });

// services/apiClient.ts
var API_BASE = "/api";
var GB = 1024 ** 3;
var logToBackend = (message) => {
  try {
    void fetch(`${API_BASE}/client-log`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message.slice(0, 500) }),
      keepalive: true
    }).catch(() => {
    });
  } catch {
  }
};
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("offline", () => logToBackend("The computer went offline."));
  window.addEventListener("online", () => logToBackend("The computer is online again."));
}

// services/waveform.ts
var DETAIL_MAX_FRAMES = 1 << 21;

// services/audioService.ts
var WHOLE_DECODE_MAX_BYTES = 1024 ** 3;
var FROM_POSITIVE = Math.fround(1 / 32767);
var FROM_NEGATIVE = Math.fround(1 / 32768);
var WAV_HEAD_BYTES = 64 * 1024;
var WAV_SLICE_BYTES = 4 << 20;

// services/indianVoices.ts
var INDIAN_LANGUAGE_CODES = {
  Hindi: "hi",
  Bengali: "bn",
  Tamil: "ta",
  Telugu: "te",
  Marathi: "mr",
  Gujarati: "gu",
  Kannada: "kn",
  Malayalam: "ml",
  Punjabi: "pa",
  Odia: "or",
  Assamese: "as",
  Nepali: "ne",
  Sanskrit: "sa",
  Sindhi: "sd",
  Konkani: "kok",
  Maithili: "mai"
};
var INDIAN_CODES = new Set(Object.values(INDIAN_LANGUAGE_CODES));
var INDIAN_WORDS = "indian|hindi|hinglish|desi|bengali|bangla|tamil|telugu|marathi|gujarati|kannada|malayalam|punjabi|odia|assamese";
var INDIAN_ACCENT = new RegExp(INDIAN_WORDS, "i");
var INDIAN_NAME = new RegExp(`\\b(${INDIAN_WORDS})\\b`, "i");
var baseCode = (code) => String(code || "").toLowerCase().split(/[-_]/)[0];
var NON_INDIAN_ACCENT = /american|british|latin|australian|canadian|irish|scottish|african|spanish|mexican|argentin/i;
var isIndianVoice = (voice) => {
  const labels = voice.labels || {};
  const accent = labels.accent || "";
  if (INDIAN_ACCENT.test(accent) || INDIAN_CODES.has(baseCode(labels.language))) return true;
  return !NON_INDIAN_ACCENT.test(accent) && INDIAN_NAME.test(voice.name || "");
};
var languageFit = (voice, languageName) => {
  const code = INDIAN_LANGUAGE_CODES[languageName];
  if (!code) return 0;
  if (baseCode(voice.labels?.language) === code) return 2;
  if (new RegExp(`\\b${languageName}\\b`, "i").test(voice.name || "")) return 2;
  return (voice.verified_languages || []).some((l) => baseCode(l.language) === code) ? 1 : 0;
};

// services/speakerVoice.ts
import { isLastingVoice } from "./endingVoices.js";

// services/speakers.ts
var DEFAULT_SPEAKER = "Speaker";
var speakerOf = (segment) => (segment.speaker || "").trim() || DEFAULT_SPEAKER;

// services/voicePitch.ts
var FRAME_SECONDS = 0.04;
var HOP_SECONDS = 0.02;
var LOWEST_HZ = 70;
var HIGHEST_HZ = 400;
var VOICED = 0.6;
var MIN_FRAMES = 25;
var MAN_BELOW_HZ = 155;
var WOMAN_ABOVE_HZ = 175;
var middlePitch = (samples, rate) => {
  const size = Math.round(FRAME_SECONDS * rate);
  const hop = Math.round(HOP_SECONDS * rate);
  const shortest = Math.floor(rate / HIGHEST_HZ);
  const longest = Math.ceil(rate / LOWEST_HZ);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  if (peak === 0) return null;
  const quiet = (peak * 0.05) ** 2 * size;
  const found = [];
  for (let at = 0; at + size + longest < samples.length; at += hop) {
    let energy = 0;
    for (let i = 0; i < size; i += 1) energy += samples[at + i] ** 2;
    if (energy < quiet) continue;
    const alike = [];
    let best = 0;
    for (let lag = shortest; lag <= longest; lag += 1) {
      let cross = 0;
      let later = 0;
      for (let i = 0; i < size; i += 1) {
        cross += samples[at + i] * samples[at + i + lag];
        later += samples[at + i + lag] ** 2;
      }
      const score = later > 0 ? cross / Math.sqrt(energy * later) : 0;
      alike.push(score);
      best = Math.max(best, score);
    }
    if (best < VOICED) continue;
    const first = alike.findIndex((s, i) => s >= best * 0.9 && s >= (alike[i - 1] ?? -1) && s >= (alike[i + 1] ?? -1));
    if (first > 0) found.push(rate / (shortest + first));
  }
  if (found.length < MIN_FRAMES) return null;
  return found.sort((a, b) => a - b)[Math.floor(found.length / 2)];
};
var genderOfPitch = (hz) => hz === null ? null : hz < MAN_BELOW_HZ ? "man" : hz > WOMAN_ABOVE_HZ ? "woman" : null;

// services/speakerVoice.ts
var SADHGURU_SURE_ENOUGH = 0.8;
var SADHGURU_LIKELY = 0.5;
var SADHGURU_MAYBE = 0.2;
var WANT_SECONDS = 12;
var MAX_SECONDS = 20;
var MIN_LINE_SECONDS = 0.8;
var speakerClipRanges = (segments, speaker) => {
  const mine = segments.filter((s) => speakerOf(s) === speaker && s.endTime - s.startTime >= MIN_LINE_SECONDS);
  const others = segments.filter((s) => speakerOf(s) !== speaker);
  const clear = mine.filter((s) => !others.some((o) => o.startTime < s.endTime && o.endTime > s.startTime));
  const pool = (clear.length ? clear : mine).slice().sort((a, b) => b.endTime - b.startTime - (a.endTime - a.startTime));
  const picked = [];
  let total = 0;
  for (const s of pool) {
    if (total >= WANT_SECONDS) break;
    const length = Math.min(s.endTime - s.startTime, MAX_SECONDS - total);
    if (length < MIN_LINE_SECONDS) break;
    picked.push({ start: s.startTime, end: s.startTime + length });
    total += length;
  }
  return picked.sort((a, b) => a.start - b.start);
};
var voiceGender = (voice) => {
  const g = String(voice.labels?.gender || "").trim().toLowerCase();
  return g === "male" || g === "man" ? "man" : g === "female" || g === "woman" ? "woman" : null;
};
var SADHGURU = /sadh?guru/i;
var CHILD = /\b(little|small|tiny|baby|first[- ]grade) (girl|boy|kid|child)\b|\byoung (\w+ )?(boy|kid|child)\b|\b(kid|child) (narrator|character|voice|actor)\b|\bthe kid\b|\bkids?\b.*\bcharacter\b|\btoddler\b/i;
var CHILD_TOLD = /\bvoice of an? (\w+ )?(little|young) (girl|boy|child|kid)\b|\bchild['’]s voice\b/i;
var GROWN_UP = /middle|old|adult/i;
var PLAYFUL = /\b(child|children|kids?|boy|girl|teen|teenager|teenage)\b/i;
var CROWD = /\b(crowd|chorus|choir|group|audience|ensemble)\b/i;
var isSadhguruName = (name) => SADHGURU.test(name || "");
var isSadhguruVoice = (voice) => SADHGURU.test(voice.name || "");
var speakerIsSadhguru = (name, heard) => isSadhguruName(name) || (heard?.sadhguru ?? 0) >= SADHGURU_SURE_ENOUGH;
var voiceKind = (voice) => {
  const l = voice.labels || {};
  const words = [voice.name, l.description, l.descriptive, l.use_case];
  if (words.some((w) => CROWD.test(w || ""))) return "crowd";
  const age = String(l.age || "");
  if (/child|kid/i.test(age) || !GROWN_UP.test(age) && (words.some((w) => CHILD.test(w || "")) || CHILD_TOLD.test(voice.description || ""))) return "child";
  return voiceGender(voice);
};
var onEngine = (voice, engine) => engine === "cartesia" ? voice.provider === "cartesia" : voice.provider !== "cartesia";
var languageScore = (voice, language) => (language && new RegExp(`\\b${language.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(voice.name || "") ? 3 : 0) + languageFit(voice, language);
var usedRank = (used, voice) => {
  const at = used.indexOf(voice.voice_id);
  return at < 0 ? used.length : at;
};
var LANGUAGE_NAMES = { Bengali: "bengali|bangla", Odia: "odia|oriya" };
var namesLanguage = (voice, language) => new RegExp(`\\b(${LANGUAGE_NAMES[language] ?? language})\\b`, "i").test(voice.name || "");
var madeForOtherLanguage = (voice, language) => {
  if (!INDIAN_LANGUAGE_CODES[language] || namesLanguage(voice, language) || languageFit(voice, language) === 2) return false;
  const label = String(voice.labels?.language || "").toLowerCase().split(/[-_]/)[0];
  return Object.entries(INDIAN_LANGUAGE_CODES).some(([name, code]) => name !== language && (code === label || namesLanguage(voice, name)));
};
var hasWord = (name, words) => new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, "iu").test(name);
var SHORT_NAMES = { Telugu: "tel", Kannada: "kan", Malayalam: "mal", Gujarati: "guj", Nepali: "nep" };
var FOREIGN_NAMES = "arabic|chinese|czech|dutch|french|fr|german|indonesian|italian|ita|japanese|korean|kr|persian|polish|portuguese|romanian|ro|russian|slovak|spanish|es|thai|turkish|ukrainian|ua|vietnamese";
var hisNameSays = (name, language) => hasWord(name, [LANGUAGE_NAMES[language] ?? language, SHORT_NAMES[language]].filter(Boolean).join("|"));
var hisLanguageFit = (voice, language) => {
  const name = voice.name || "";
  const label = String(voice.labels?.language || "").toLowerCase().split(/[-_]/)[0];
  const named = hisNameSays(name, language);
  const another = hasWord(name, FOREIGN_NAMES) || Object.keys(INDIAN_LANGUAGE_CODES).some((other) => other !== language && hisNameSays(name, other));
  if (label && label === (language === "English" ? "en" : INDIAN_LANGUAGE_CODES[language])) return hasWord(name, LANGUAGE_NAMES[language] ?? language) && !another ? 5 : 4;
  if (label && label !== "en") return named ? 1 : 0;
  if (named) return 3;
  return another ? 0 : 2;
};
var TRIAL = "test|sample|demo|prova|trial|copy|older";
var hisMake = (voice, fit) => hasWord(voice.name || "", TRIAL) ? 0 : fit === 2 && voice.category === "professional" ? 2 : 1;
var sadhguruVoiceKept = (voices, { engine, remembered = {} }) => voices.find((voice) => voice.voice_id === remembered.sadhguru && onEngine(voice, engine)) ?? null;
var sadhguruVoiceFor = (voices, wish) => {
  const { language, engine, used = [] } = wish;
  const kept = sadhguruVoiceKept(voices, wish);
  if (kept) return kept;
  return voices.map((voice, order) => ({ voice, order })).filter(({ voice }) => onEngine(voice, engine) && isSadhguruVoice(voice)).map((v) => ({ ...v, fit: hisLanguageFit(v.voice, language) })).map((v) => ({ ...v, rank: v.fit < 2 ? used.length : usedRank(used, v.voice), make: hisMake(v.voice, v.fit) })).sort((a, b) => a.rank - b.rank || b.fit - a.fit || b.make - a.make || a.order - b.order)[0]?.voice ?? null;
};
var sadhguruVoiceInstead = (now, voices, wish) => {
  const better2 = sadhguruVoiceFor(voices, wish);
  if (!better2 || better2.voice_id === now.voice_id) return null;
  if (sadhguruVoiceKept(voices, wish)) return better2;
  return madeForOtherLanguage(now, wish.language) && !madeForOtherLanguage(better2, wish.language) ? better2 : null;
};
var autoCastPlan = (speakers, voices, wish) => {
  const { language, engine, used = [], remembered = {}, onlyKept = false } = wish;
  const plan = { voices: {}, sadhguru: [], missing: [], waiting: [] };
  const byId = new Map(voices.map((v) => [v.voice_id, v]));
  const hisKept = sadhguruVoiceKept(voices, wish);
  const sadhguruVoice = sadhguruVoiceFor(voices, wish);
  const isHis = (voice) => Boolean(voice && (isSadhguruVoice(voice) || voice.voice_id === hisKept?.voice_id));
  const voiceNow = (s) => s.voiceId ? byId.get(s.voiceId) : void 0;
  const him = speakers.filter((s) => speakerIsSadhguru(s.name, s.heard) || s.byHand && isHis(voiceNow(s)));
  const likelyHim = (s) => {
    const kind = s.heard?.kind === "child" || s.heard?.kind === "crowd" ? s.heard.kind : s.gender ?? s.heard?.kind ?? null;
    if (s.picked || him.some((other) => other !== s) || kind && kind !== "man") return false;
    if (isHis(voiceNow(s)) && s.heard?.byPitch && kind === "man") return true;
    if (s.usual && (onlyKept ? isHis(voiceNow(s)) || Boolean(hisKept) : isHis(voiceNow(s)) && (!kind || (s.heard?.sadhguru ?? 0) >= SADHGURU_MAYBE))) return true;
    return kind === "man" && Boolean(hisKept) && (s.heard?.sadhguru ?? 0) >= SADHGURU_LIKELY;
  };
  const taken = new Set(speakers.filter((s) => s.voiceId && (s.byHand || s.picked && !speakerIsSadhguru(s.name, s.heard))).map((s) => s.voiceId));
  if (hisKept) taken.add(hisKept.voice_id);
  const indianDub = Boolean(INDIAN_LANGUAGE_CODES[language]);
  const pick = (kind, gender) => {
    const pool = voices.map((voice, order) => ({ voice, order })).filter(({ voice }) => onEngine(voice, engine) && !taken.has(voice.voice_id) && !isSadhguruVoice(voice) && voiceKind(voice) === kind);
    const ranked = pool.map((v) => {
      const sex = kind === "child" && gender && voiceGender(v.voice) === gender ? 1 : 0;
      const rank = kind === "child" && gender && !sex ? used.length : usedRank(used, v.voice);
      const indian = indianDub && isIndianVoice(v.voice) ? 1 : 0;
      const plain = kind === "child" || !PLAYFUL.test(v.voice.name || "") ? 1 : 0;
      return { ...v, sex, rank, plain, indian, lasts: isLastingVoice(v.voice.voice_id) ? 1 : 0, fit: languageScore(v.voice, language) };
    }).sort((a, b) => b.lasts - a.lasts || a.rank - b.rank || b.plain - a.plain || (kind === "child" ? b.indian - a.indian : 0) || b.fit - a.fit || b.indian - a.indian || b.sex - a.sex || a.order - b.order);
    return ranked[0]?.voice ?? null;
  };
  for (const s of speakers) {
    if (s.byHand) continue;
    const now = voiceNow(s);
    if (speakerIsSadhguru(s.name, s.heard) || likelyHim(s)) {
      plan.sadhguru.push(s.name);
      if (onlyKept) {
        if (hisKept) {
          if (now !== hisKept) plan.voices[s.name] = hisKept.voice_id;
        } else if (!now || !isHis(now) || madeForOtherLanguage(now, language)) plan.missing.push({ name: s.name, kind: "sadhguru" });
      } else if (now && isHis(now)) {
        const instead = sadhguruVoiceInstead(now, voices, wish);
        if (instead) plan.voices[s.name] = instead.voice_id;
      } else if (sadhguruVoice) plan.voices[s.name] = sadhguruVoice.voice_id;
      else plan.missing.push({ name: s.name, kind: "sadhguru" });
      continue;
    }
    if (s.picked) continue;
    const kept = byId.get(remembered[s.name.trim().toLowerCase()] ?? "");
    if (kept && onEngine(kept, engine)) {
      taken.add(kept.voice_id);
      if (s.voiceId !== kept.voice_id) plan.voices[s.name] = kept.voice_id;
      continue;
    }
    const heardKind = s.heard?.kind ?? null;
    const kind = heardKind === "child" || heardKind === "crowd" ? heardKind : s.gender ?? heardKind;
    if (onlyKept) {
      if (!now || kind && (isHis(now) || voiceKind(now) !== kind)) plan.waiting.push(s.name);
      continue;
    }
    if (!kind) continue;
    const gender = s.gender ?? s.heard?.voice ?? null;
    if (now && !isSadhguruVoice(now) && voiceKind(now) === kind && !taken.has(now.voice_id)) {
      taken.add(now.voice_id);
      continue;
    }
    const voice = pick(kind, gender);
    if (!voice) {
      plan.missing.push({ name: s.name, kind });
      continue;
    }
    taken.add(voice.voice_id);
    plan.voices[s.name] = voice.voice_id;
  }
  return plan;
};
export {
  appendToBank,
  autoCastPlan,
  autoDirect,
  dubCredits,
  dubMinutes,
  firstWordAt,
  genderOfPitch,
  hasEdits,
  isSadhguruVoice,
  measureEdits,
  middlePitch,
  notSameRead,
  planRetakes,
  readNeighbours,
  renderPayload,
  sadhguruVoiceInstead,
  speakerClipRanges,
  speakerIsSadhguru,
  takeFit,
  takeSamples,
  takesOf,
  usualLimit
};
