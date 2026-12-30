import test from 'node:test';
import assert from 'node:assert/strict';
import { nextVersion } from './release.mjs';

test('releases go up one at a time, and after 99 comes a new version', () => {
  assert.equal(nextVersion('1.7.0'), '1.7.1');
  assert.equal(nextVersion('1.7.98'), '1.7.99');
  assert.equal(nextVersion('1.7.99'), '1.8.0');
  assert.equal(nextVersion('1.9.99'), '2.0.0');
  assert.equal(nextVersion('1.6.105'), '1.7.0', 'one that went past 99 goes on to the next version');
  assert.throws(() => nextVersion('1.7'));
});
