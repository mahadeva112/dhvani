import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkState, startQuality, takeLink, type LinkChoice } from './linkImport.ts';

const choice = (id: string): LinkChoice => ({ id, label: id, format: id, bytes: 1, ext: 'mp4' });

test('a video starts at the size picked last, else 1080p or the next one down', () => {
  const all = ['2160', '1080', '720', 'sound'].map(choice);
  assert.equal(startQuality(all, null), '1080');
  assert.equal(startQuality(all, '2160'), '2160');
  assert.equal(startQuality(all, 'sound'), 'sound');
  assert.equal(startQuality(['720', 'sound'].map(choice), '2160'), '720');
  assert.equal(startQuality(['2160', 'sound'].map(choice), null), '2160');
  assert.equal(startQuality([choice('original')], '1080'), 'original');
});

test('a link that is not one is said, and nothing is asked for', () => {
  assert.equal(takeLink('hello'), false);
  assert.match(linkState().error ?? '', /not a YouTube or Google Drive link/);
  assert.equal(linkState().item, null);
});
