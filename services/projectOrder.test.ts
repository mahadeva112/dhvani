import test from 'node:test';
import assert from 'node:assert/strict';
import type { BatchJob } from '../types';
import { projectsByDate } from './projectOrder.ts';

const job = (id: string, createdAt?: number, updatedAt?: number) => ({ id, createdAt, updatedAt }) as unknown as BatchJob;
const ids = (jobs: BatchJob[]) => jobs.map((j) => j.id).join(' ');

const jobs = [job('made-last', 300), job('undated'), job('worked-last', 100, 900), job('middle', 200, 250)];

test('the project worked on last comes first, by the date its row shows', () => {
  assert.equal(ids(projectsByDate(jobs)), 'worked-last made-last middle undated');
});

test('oldest first is the same list the other way round, and the given list stays as it was', () => {
  assert.equal(ids(projectsByDate(jobs, 'oldest')), 'undated middle made-last worked-last');
  assert.equal(ids(jobs), 'made-last undated worked-last middle');
});
