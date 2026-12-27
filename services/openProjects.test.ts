import assert from 'node:assert/strict';
import test from 'node:test';
import type { BatchJob } from '../types';
import { forgetPlace, goingBackTo, keepView, noteAudioEdit, projectGroups, viewToRestore, wasInAudioEdit, withOpen } from './openProjects.ts';

const job = (id: string, updatedAt: number) => ({ id, updatedAt }) as BatchJob;
const jobs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, n) => job(id, n));
const ids = (list: BatchJob[]) => list.map((j) => j.id).join('');

test('one project open: one list, last worked on first, as before', () => {
  const { open, recent } = projectGroups(jobs, ['a']);
  assert.equal(ids(open), '');
  assert.equal(ids(recent), 'hgfedc');
});

test('two or more open stand apart, in the order they were opened, and are not among the recent ones', () => {
  const { open, recent } = projectGroups(jobs, ['h', 'a']);
  assert.equal(ids(open), 'ha');
  assert.equal(ids(recent), 'gfed');
  assert.equal(ids(projectGroups(jobs, ['a', 'b', 'c', 'd', 'e']).recent), 'hgf', 'never fewer than three');
});

test('a deleted project is not listed as open', () => {
  assert.equal(ids(projectGroups(jobs, ['zz', 'a']).open), '');
  assert.deepEqual(withOpen(['a', 'b'], 'a'), ['a', 'b']);
  assert.deepEqual(withOpen(['a'], 'b'), ['a', 'b']);
});

test('a timeline is given back only to a project gone back to', () => {
  keepView('a', 'video:main', { start: 4, seconds: 10, picks: ['x'] });
  assert.equal(viewToRestore('a', 'video:main'), undefined);
  goingBackTo('a');
  assert.deepEqual(viewToRestore('a', 'video:main'), { start: 4, seconds: 10, picks: ['x'] });
  assert.equal(viewToRestore('a', 'video:reel'), undefined);
  assert.equal(viewToRestore('b', 'video:main'), undefined);
  noteAudioEdit('a', true);
  assert.equal(wasInAudioEdit('a'), true);
  forgetPlace('a');
  goingBackTo('a');
  assert.equal(viewToRestore('a', 'video:main'), undefined);
  assert.equal(wasInAudioEdit('a'), false);
  goingBackTo(null);
});
