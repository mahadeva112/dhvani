import test from 'node:test';
import assert from 'node:assert/strict';
import { EARLIER_PRESET, NAMED_PRESETS_KEY, settled, startsOnAuto } from './syncStart.ts';
import { forNewProject, heldByHand, isOwnCustom, keepsMeasured, withMeasured } from './syncAutoFit.ts';
import { syncJoinPreset } from './syncPresets.ts';
import type { SyncOptions } from './syncService';

const options = (over: Partial<SyncOptions> = {}): SyncOptions => ({
  voicing: 'continuous', precision: 'phrase', preset: 'natural', screen: 'any', join: syncJoinPreset('natural'), suggest: false, suggestLonger: false, matchLoudness: false, ...over,
});
const byHand = () => options({ preset: 'custom', lengthAuto: false, join: { ...syncJoinPreset('short'), sourceCutMaxInsert: 1 } });
const store = (start: Record<string, string> = {}) => {
  const kept = new Map(Object.entries(start));
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
};
const read = (saved: unknown) => saved as SyncOptions;

test('a new project starts on Auto, and keeps how the user works but not what was made for another video', () => {
  const next = forNewProject({ ...byHand(), speakerRules: { A: { precision: 'loose' } }, autoFix: false });
  assert.equal(heldByHand(next), false);
  assert.equal(next.preset, 'natural');
  assert.equal(next.voicing, 'continuous');
  assert.equal(next.autoFix, false);
  assert.equal(next.speakerRules, undefined);
  // What may cost credits is the user's choice, and does not turn Auto off.
  const credits = forNewProject(options({ join: { ...syncJoinPreset('natural'), bestTakes: 'ask' } }));
  assert.equal(credits.join.bestTakes, 'ask');
  assert.equal(heldByHand(credits), false);
});

test('settings Best sync measured are not the user\'s own Custom, and stand for the same takes only', () => {
  const measured = withMeasured(options(), { ...syncJoinPreset('natural'), sourceCutMaxInsert: 1 });
  assert.equal(isOwnCustom(measured), false);
  assert.equal(keepsMeasured(measured, true), true);
  assert.equal(keepsMeasured(measured, false), false);
});

test('once: a project not dubbed that copied another one\'s settings goes to Auto; dubbed and its own ones stay', () => {
  const projects = [
    { id: 'dubbed', syncOptions: byHand(), syncBank: {} },
    { id: 'copied', syncOptions: byHand() },
    { id: 'own', syncOptions: { ...byHand(), join: { ...syncJoinPreset('long'), minGap: 0.3 } } },
    { id: 'auto', syncOptions: options() },
    { id: 'none' },
  ];
  const kept = store();
  const changed = startsOnAuto(projects, byHand(), read, kept);
  assert.deepEqual(changed.map((c) => c.id), ['copied']);
  assert.equal(heldByHand(changed[0].syncOptions), false);
  assert.equal(JSON.parse(kept.getItem(NAMED_PRESETS_KEY)!)[0].name, EARLIER_PRESET);
  settled(kept);
  assert.deepEqual(startsOnAuto(projects, byHand(), read, kept), []);
});

test('presets that can\'t be read are never written over, and nothing changes then', () => {
  const broken = store({ [NAMED_PRESETS_KEY]: '{oops' });
  assert.deepEqual(startsOnAuto([{ id: 'a', syncOptions: byHand() }, { id: 'b', syncOptions: byHand() }], byHand(), read, broken), []);
  assert.equal(broken.getItem(NAMED_PRESETS_KEY), '{oops');
});
