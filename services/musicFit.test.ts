import test from 'node:test';
import assert from 'node:assert/strict';
import { findBeats } from './musicBeats.ts';
import { fitMusic, fittedParts } from './musicFit.ts';

const SR = 22050;
const BEAT = 0.5;
const BAR = 4 * BEAT;
/** A song of bars: a chord and drums, one letter a bar; `a` and `b` are two parts of four chords each, `i` a quiet start, `e` the end. */
const song = (form: string) => {
  const n = Math.round(form.length * BAR * SR);
  const x = new Float32Array(n);
  let seed = 3;
  const noise = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31 - 1);
  const chords: Record<string, number[][]> = {
    a: [[220, 277, 330], [175, 220, 262], [131, 165, 196], [196, 247, 294]],
    b: [[147, 175, 220], [233, 294, 349], [175, 220, 262], [131, 165, 196]],
  };
  [...form].forEach((part, bar) => {
    const chord = (chords[part] ?? chords.a)[bar % 4];
    const loud = part === 'i' ? 0.3 : 1;
    const t0 = Math.round(bar * BAR * SR);
    for (let i = 0; i < BAR * SR; i++) for (const hz of chord) x[t0 + i] += 0.06 * loud * Math.exp((-i / SR) * 0.6) * Math.sin((2 * Math.PI * hz * i) / SR);
    if (part === 'i') return;
    for (let q = 0; q < 4; q++) {
      const at = t0 + Math.round(q * BEAT * SR);
      for (let i = 0; i < 0.2 * SR && at + i < n; i++) {
        const t = i / SR;
        x[at + i] += q % 2 ? 0.2 * Math.exp(-t * 30) * noise() : 0.6 * Math.exp(-t * 20) * Math.sin(2 * Math.PI * 60 * t);
      }
    }
  });
  return x;
};
const FORM = 'aaaabbbbaaaabbbbaaaabbbbaaaa';
const SONG = song(FORM);
const WHOLE = { from: 0, to: SONG.length / SR };
const barAt = (t: number) => t / BAR;
const beats = findBeats([SONG], SR);

test('shorter: the song keeps its start and its end, and joins on the same place of the bar', async () => {
  const fit = (await fitMusic([SONG], SR, WHOLE, 32.5, await beats))!;
  assert.ok(fit.seconds <= 32.5 + 0.26 && fit.seconds > 32.5 - BAR * 1.3, `${fit.seconds} s`);
  assert.equal(fit.pieces[0].from, 0);
  assert.equal(fit.pieces[fit.pieces.length - 1].to, WHOLE.to);
  for (let n = 1; n < fit.pieces.length; n++) {
    const out = fit.pieces[n - 1].to - fit.pieces[n].cross / 2;
    const into = fit.pieces[n].from + fit.pieces[n].cross / 2;
    const off = barAt(out) - barAt(into);
    assert.ok(Math.abs(off - Math.round(off)) < 0.03, `${barAt(out)} into ${barAt(into)}`);
  }
  assert.ok(fit.alike > 0.7, `alike ${fit.alike}`);
  assert.equal(fit.loose, false);
});

test('longer: parts of it play again', async () => {
  const fit = (await fitMusic([SONG], SR, WHOLE, 100, await beats))!;
  assert.ok(fit.seconds <= 100.3 && fit.seconds > 96, `${fit.seconds} s`);
  assert.ok(fit.pieces.length >= 2);
  assert.equal(fit.pieces[fit.pieces.length - 1].to, WHOLE.to);
});

test('another take joins elsewhere', async () => {
  const [a, b] = [await fitMusic([SONG], SR, WHOLE, 40, await beats, 0), await fitMusic([SONG], SR, WHOLE, 40, await beats, 1)];
  assert.notEqual(Math.round(a!.pieces[0].to), Math.round(b!.pieces[0].to));
});

test('what cannot be done is not: as long already, or hardly any music', async () => {
  assert.equal(await fitMusic([SONG], SR, WHOLE, WHOLE.to, await beats), null);
  assert.equal(await fitMusic([SONG], SR, WHOLE, 2.5, await beats), null);
});

test('a drone without a beat gets long soft joins', async () => {
  const drone = Float32Array.from({ length: 60 * SR }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 110 * i) / SR) * (0.8 + 0.2 * Math.sin(i / SR / 3)));
  const fit = (await fitMusic([drone], SR, { from: 0, to: 60 }, 30, null))!;
  assert.equal(fit.loose, true);
  assert.ok(Math.abs(fit.seconds - 30) < 1.1, `${fit.seconds}`);
  assert.ok(fit.pieces[1].cross > 0.5);
});

test('the clip\'s parts lie one after another, a crossfade over each join', async () => {
  const fit = (await fitMusic([SONG], SR, WHOLE, 40, await beats))!;
  let n = 0;
  const part = { id: 'p', start: 5, from: 0, to: 30, rate: 1, gainDb: -6, fadeIn: 0.4, fadeOut: 1, muted: false };
  const parts = fittedParts(part, part, fit, () => `n${++n}`);
  assert.equal(parts[0].id, 'p');
  assert.equal(parts[0].fadeIn, 0.4);
  assert.equal(parts[parts.length - 1].fadeOut, 1);
  for (let k = 1; k < parts.length; k++) {
    const end = parts[k - 1].start + parts[k - 1].to - parts[k - 1].from;
    assert.ok(Math.abs(end - parts[k].start - fit.pieces[k].cross) < 1e-5);
    assert.ok(Math.abs(parts[k].fadeIn - parts[k - 1].fadeOut) < 1e-9);
    assert.equal(parts[k].gainDb, -6);
  }
  const last = parts[parts.length - 1];
  assert.ok(Math.abs(last.start + last.to - last.from - 5 - fit.seconds) < 1e-5);
});
