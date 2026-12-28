import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deleteMotion, openMotions, readMotions, writeMotion } from './myMotions.js';

const at = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dhvani-motions-')), 'my-motions');
const one = (id, name = id) => ({ id, name, comp: { w: 1920, h: 1080, layers: [{ id: 'a', type: 'text' }] } });

test('nothing is kept until a folder is named', () => {
  openMotions(null);
  assert.equal(writeMotion(one('a')).one.name, 'a');
  assert.deepEqual(readMotions(), []);
  assert.equal(deleteMotion('a'), false);
});

test('motions are kept a file each, changed in their place and taken away', () => {
  const folder = at();
  openMotions(folder);
  writeMotion(one('a', 'নামের পাত'));
  writeMotion(one('b'));
  assert.deepEqual(readMotions().map((m) => m.name).sort(), ['b', 'নামের পাত']);
  writeMotion({ ...one('a', 'Name plate'), about: 'For guests' });
  assert.deepEqual(readMotions().filter((m) => m.id === 'a').map((m) => [m.name, m.about]), [['Name plate', 'For guests']]);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['a.json', 'b.json']);
  assert.equal(deleteMotion('a'), true);
  assert.equal(deleteMotion('a'), false);
  assert.deepEqual(readMotions().map((m) => m.id), ['b']);
  openMotions(null);
});

test('a broken file is passed over and left, and an id is never a path', () => {
  const folder = at();
  openMotions(folder);
  writeMotion(one('good'));
  fs.writeFileSync(path.join(folder, 'half.json'), '{ half');
  assert.deepEqual(readMotions().map((m) => m.id), ['good']);
  assert.ok(fs.existsSync(path.join(folder, 'half.json')));
  assert.match(writeMotion(one('../out')).wrong, /not an animation/);
  assert.equal(deleteMotion('../good'), false);
  assert.match(writeMotion({ id: 'x', name: 'no layers', comp: {} }).wrong, /needs a name and layers/);
  openMotions(null);
});
