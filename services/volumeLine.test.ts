import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanVolume, moveVolumePoint, volumeDbAt, volumeDbAtY, volumeFrom, volumeY, withVolumePoint, withoutVolumePoint } from './volumeLine.ts';

test('volume line: points in dB on the file clock, straight between, held outside', () => {
  const keys = cleanVolume([{ t: 4, db: -12 }, { t: 2, db: 0 }, { t: 2.001, db: 5 }, { t: 9, db: 99 }, { t: NaN, db: 0 }]);
  assert.deepEqual(keys, [{ t: 2, db: 0 }, { t: 4, db: -12 }, { t: 9, db: 12 }], 'sorted, one per time, held in range');
  assert.equal(volumeDbAt(keys, 0), 0, 'held before the first');
  assert.equal(volumeDbAt(keys, 3), -6, 'straight between');
  assert.equal(volumeDbAt(keys, 20), 12, 'held after the last');
  assert.equal(volumeDbAt(undefined, 3), 0, 'none: as it is');
  assert.equal(withVolumePoint(keys, 3, -3)?.length, 4);
  assert.equal(withoutVolumePoint([{ t: 1, db: 0 }], 1), undefined);
  const moved = moveVolumePoint(keys, 4, 50, -20);
  assert.ok((moved?.[1].t ?? 0) < 9, 'stays before its neighbour');
  assert.equal(moved?.[1].db, -20);
  assert.deepEqual(volumeFrom([{ t: 5, db: -6 }], 2), [{ t: 3, db: -6 }]);
  // The drawing scale goes both ways.
  for (const db of [12, 6, 0, -6, -24, -60]) assert.ok(Math.abs(volumeDbAtY(volumeY(db, 100), 100) - db) < 0.2, `${db} dB`);
  assert.equal(volumeY(0, 100), 20, '0 dB a fifth of the way down');
});
