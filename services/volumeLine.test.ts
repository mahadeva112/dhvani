import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanVolume, lineWritten, moveVolumePoint, thinLine, underTrackLine, volumeDbAt, volumeDbAtY, volumeFrom, volumeY, withVolumePoint, withoutVolumePoint } from './volumeLine.ts';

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

test("a track's line lies over its parts at the timeline's seconds, with the part's own line", () => {
  const line = [{ t: 10, db: 0 }, { t: 14, db: -8 }];
  const part = { start: 8, from: 100, to: 108, rate: 2 };
  // Played 8 to 12 at double speed: the line's 10 s is 104 s of the file.
  const under = underTrackLine(part, line) as typeof part & { vol: { t: number; db: number }[] };
  assert.deepEqual(under.vol, [{ t: 100, db: 0 }, { t: 104, db: 0 }, { t: 108, db: -4 }]);
  assert.equal(underTrackLine(part, undefined), part);
  assert.equal('vol' in underTrackLine({ ...part, start: 2 }, line), false, 'where the line is at nought nothing changes');
  const both = underTrackLine({ ...part, vol: [{ t: 102, db: -3 }] }, line);
  assert.deepEqual(both.vol, [{ t: 100, db: -3 }, { t: 102, db: -3 }, { t: 104, db: -3 }, { t: 108, db: -7 }]);
});

test('a line written by hand keeps only the points it needs, and what was drawn elsewhere', () => {
  const ride = Array.from({ length: 41 }, (_, n) => ({ t: 5 + n * 0.1, db: n < 20 ? 0 : -(n - 20) * 0.5 }));
  assert.deepEqual(thinLine(ride).map((k) => Math.round(k.t * 10) / 10), [5, 7, 9]);
  const made = lineWritten([{ t: 1, db: -2 }, { t: 6, db: -20 }, { t: 20, db: -4 }], ride)!;
  assert.equal(volumeDbAt(made, 1), -2);
  assert.equal(volumeDbAt(made, 6), 0, 'what was drawn there before is gone');
  assert.equal(volumeDbAt(made, 9), -10);
  assert.equal(volumeDbAt(made, 20), -4);
  assert.equal(lineWritten(undefined, []), undefined);
});
