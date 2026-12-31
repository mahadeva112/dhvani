import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanSmartBins, FIELDS, inSmartBin, newRule, ruleHolds, sayRules, type Rule } from './smartBins.ts';
import type { MediaItem } from './videoEdit.ts';

const NOW = Date.UTC(2026, 11, 30);
const file = (name: string, days = 1) => new File(['x'], name, { lastModified: NOW - days * 86_400_000 });
const item = (name: string, more: Partial<MediaItem> = {}, days?: number): MediaItem => ({ id: name, file: file(name, days), kind: 'video', duration: 30, width: 1920, height: 1080, ...more });
const rule = (field: Rule['field'], op: string, value = ''): Rule => ({ field, op, value });
const holds = (r: Rule, i: MediaItem, used = false) => ruleHolds(r, i, used, NOW);

test('each rule reads what it says', () => {
  const talk = item('Talk day 1.MOV', { keywords: 'satsang, stage', bin: 'Day 1' }, 3);
  const reel = item('river.mp4', { width: 2160, height: 3840, duration: 8 }, 40);
  const song = item('song.wav', { kind: 'audio', width: undefined, height: undefined, duration: 200 });
  assert.deepEqual([holds(rule('kind', 'is', 'video'), talk), holds(rule('kind', 'isNot', 'video'), song)], [true, true]);
  assert.deepEqual([holds(rule('name', 'has', 'DAY'), talk), holds(rule('name', 'hasNot', 'day'), reel), holds(rule('name', 'starts', 'riv'), reel), holds(rule('name', 'starts', 'day'), talk)], [true, true, true, false]);
  assert.deepEqual([holds(rule('keywords', 'has', 'stage'), talk), holds(rule('bin', 'is', 'day 1'), talk), holds(rule('bin', 'isNot', 'day 1'), reel)], [true, true, true]);
  assert.deepEqual([holds(rule('used', 'yes'), talk, true), holds(rule('used', 'no'), talk, true)], [true, false]);
  assert.deepEqual([holds(rule('length', 'less', '10'), reel), holds(rule('length', 'more', '60'), song), holds(rule('length', 'less', '60'), item('a.png', { kind: 'image', duration: 5 }))], [true, true, false]);
  // Upright 4K is 4K; a sound has no picture to measure.
  assert.deepEqual([holds(rule('height', 'least', '2160'), reel), holds(rule('height', 'least', '2160'), talk), holds(rule('height', 'less', '720'), song)], [true, false, false]);
  assert.deepEqual([holds(rule('shape', 'is', 'tall'), reel), holds(rule('shape', 'is', 'wide'), talk), holds(rule('shape', 'isNot', 'wide'), song)], [true, true, false]);
  assert.deepEqual([holds(rule('type', 'is', '.mov'), talk), holds(rule('type', 'isNot', 'mov'), reel)], [true, true]);
  assert.deepEqual([holds(rule('age', 'less', '7'), talk), holds(rule('age', 'more', '7'), reel)], [true, true]);
});

test('all of the rules, or any; one still to be filled in counts for nothing', () => {
  const reel = item('river.mp4', { width: 1080, height: 1920 });
  const rules = [rule('shape', 'is', 'tall'), rule('name', 'has', 'talk')];
  assert.equal(inSmartBin({ match: 'all', rules }, reel, false, NOW), false);
  assert.equal(inSmartBin({ match: 'any', rules }, reel, false, NOW), true);
  assert.equal(inSmartBin({ match: 'all', rules: [rules[0], rule('name', 'has', ' ')] }, reel, false, NOW), true);
  assert.equal(inSmartBin({ match: 'all', rules: [rule('name', 'has')] }, reel, false, NOW), false);
  assert.equal(inSmartBin({ match: 'all', rules: [rule('length', 'more', '')] }, reel, false, NOW), false);
});

test('the rules in words, and saved bins made safe', () => {
  assert.equal(sayRules({ match: 'all', rules: [rule('kind', 'is', 'video'), rule('height', 'least', '2160'), rule('used', 'no')] }), 'Video, 4K and up, not used yet');
  assert.equal(sayRules({ match: 'any', rules: [rule('length', 'more', '60'), rule('type', 'is', 'mov')] }), 'Length over 60 s or MOV');
  for (const f of FIELDS) assert.ok(f.ops.some(([o]) => o === newRule(f.field).op));
  const [ok, ...rest] = cleanSmartBins([
    { id: 'a', name: ' Reels ', match: 'some', rules: [rule('shape', 'is', 'tall'), rule('shape', 'is', 'round'), { field: 'mood', op: 'is', value: 'x' }] },
    { id: 'b', name: 'Empty', match: 'all', rules: [] },
    null,
  ]);
  assert.deepEqual([ok, rest], [{ id: 'a', name: 'Reels', match: 'all', rules: [rule('shape', 'is', 'tall')] }, []]);
});
