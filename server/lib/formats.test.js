import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cardPath, keepCard, openFormats, readFormats, readSaid, sayPrompt, sayRequest, writeFormats } from './formats.js';

const at = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-formats-')), 'formats.json');
const one = (id, name = id) => ({ id, name, from: 'said', source: '', at: 1, parts: { music: { gainDb: -20 } }, rules: '' });

test('nothing is kept until a file is named', () => {
  openFormats(null);
  assert.deepEqual(readFormats(), { rev: 0, formats: [] });
});

test('formats are kept and read again, and a change made on an old copy is refused', () => {
  const file = at();
  openFormats(file);
  assert.equal(writeFormats({ formats: [one('a', 'নদী')] }, 0).rev, 1);
  assert.equal(readFormats().formats[0].name, 'নদী');
  assert.equal(writeFormats({ formats: [] }, 0), null);
  assert.equal(readFormats().formats.length, 1);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['formats.json']);
  openFormats(null);
});

test('a broken file is put aside, never written over', () => {
  const file = at();
  fs.writeFileSync(file, '{ half');
  openFormats(file);
  assert.deepEqual(readFormats().formats, []);
  assert.ok(fs.readdirSync(path.dirname(file)).some((n) => n.includes('.broken-')));
  openFormats(null);
});

test('a format with no name, no parts or twice the same id is left out', () => {
  openFormats(null);
  const kept = writeFormats({ formats: [one('a'), one('a', 'again'), { id: 'b' }, { ...one('c'), name: ' ' }] }, 0);
  assert.deepEqual(kept.formats.map((f) => f.name), ['a']);
});

test('what is said goes to the model with the looks it may pick and the format being changed', () => {
  assert.equal(sayRequest({ say: '  ' }), null);
  const asked = sayRequest({ say: 'ক্যাপশন হলুদ', looks: [{ id: 'warm', label: 'Warm' }], now: { musicDb: -20 }, names: ['Reel'] });
  const prompt = sayPrompt(asked);
  assert.match(prompt, /ক্যাপশন হলুদ/);
  assert.match(prompt, /"warm" \(Warm\)/);
  assert.match(prompt, /CHANGING this format[\s\S]*-20/);
  assert.doesNotMatch(sayPrompt(sayRequest({ say: 'x' })), /CHANGING/);
});

test('an answer of the wrong shape gives nothing to save', () => {
  assert.deepEqual(readSaid(null), { name: '', spec: {}, rules: '', uses: '', ask: '' });
  assert.deepEqual(readSaid({ name: 'Reel', spec: [1], rules: ['a', 2, 'b'], ask: 5 }), { name: 'Reel', spec: {}, rules: 'a\nb', uses: '', ask: '' });
});

test('which videos a format is for is asked of the model, read, and kept with it', () => {
  assert.match(sayPrompt(sayRequest({ say: 'x' })), /"uses": which videos the format is for/);
  assert.equal(readSaid({ uses: ' প্রশ্নোত্তরের রিল ' }).uses, 'প্রশ্নোত্তরের রিল');
  const file = at();
  openFormats(file);
  writeFormats({ formats: [{ ...one('a'), uses: 'সৎসঙ্গের রিল' }, one('old')] }, 0);
  openFormats(file);
  assert.deepEqual(readFormats().formats.map((f) => f.uses), ['সৎসঙ্গের রিল', '']);
  openFormats(null);
});

test('an end card’s file is kept once, only its own kinds, and goes with the last format that has it', () => {
  const file = at();
  openFormats(file);
  const id = keepCard('End.MP4', Buffer.from('film'));
  assert.match(id, /^[0-9a-f]{40}\.mp4$/);
  assert.equal(keepCard('other.mp4', Buffer.from('film')), id);
  assert.equal(keepCard('run.exe', Buffer.from('x')), null);
  assert.equal(keepCard('a.png', Buffer.alloc(0)), null);
  assert.equal(cardPath('../formats.json'), null);
  const card = (name) => ({ ...one(name), parts: { card: { file: id } } });
  writeFormats({ formats: [card('a'), card('b')] }, 0);
  writeFormats({ formats: [card('b')] }, 1);
  assert.equal(fs.readFileSync(cardPath(id), 'utf8'), 'film');
  writeFormats({ formats: [] }, 2);
  assert.equal(cardPath(id), null);
  openFormats(null);
  assert.equal(keepCard('End.mp4', Buffer.from('film')), null);
});
