import test from 'node:test';
import assert from 'node:assert/strict';
import type { SyncPreviewUnit } from '../../services/syncService';
import { lineFitOf } from './lineFit.ts';

const unit = (over: Partial<SyncPreviewUnit>): SyncPreviewUnit =>
  ({ text: 'A line.', status: 'fits', estimate: 3, slot: 3, spoken: 3, overflow: 0, underflow: 0, ...over }) as SyncPreviewUnit;

test('a line that fits, or has no words, has no colour', () => {
  assert.equal(lineFitOf(unit({})), null);
  assert.equal(lineFitOf(unit({ text: '  ', status: 'short', underflow: 3 })), null);
});

test('too long, just fits and ends early each have their own tone, and say by how much', () => {
  assert.deepEqual(lineFitOf(unit({ status: 'long', overflow: 0.84 })), { tone: 'long', words: 'Too long by 0.8 s' });
  assert.deepEqual(lineFitOf(unit({ status: 'short', underflow: 1.2 })), { tone: 'short', words: 'Ends 1.2 s early' });
  assert.equal(lineFitOf(unit({ status: 'tight' }))?.tone, 'tight');
});

test('a trimmed line is judged against its trim, not its slot', () => {
  assert.equal(lineFitOf(unit({ status: 'long', overflow: 2, estimate: 3, wantSeconds: 3 })), null);
  assert.equal(lineFitOf(unit({ estimate: 5, wantSeconds: 3 }))?.tone, 'long');
  assert.equal(lineFitOf(unit({ estimate: 2, wantSeconds: 4 }))?.tone, 'short');
});
