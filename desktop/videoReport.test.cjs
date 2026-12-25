const test = require('node:test');
const assert = require('node:assert/strict');
const { describeDecoders, describeGraphicsCards, videoNotes } = require('./videoReport.cjs');

test('decoders say where each codec is decoded, 4K only when it differs', () => {
  assert.equal(
    describeDecoders([['H.264', 'graphics card', 'graphics card'], ['HEVC', 'no', 'no'], ['AV1', 'processor', 'no']]),
    'H.264 graphics card; HEVC cannot play; AV1 processor (4K cannot play)'
  );
  assert.equal(describeDecoders(null), '');
});

test('graphics cards come with their drivers, without the basic one of Windows', () => {
  const info = { gpuDevice: [{ active: true, deviceString: 'Intel UHD 630', driverVersion: '31.0' }, { deviceString: 'Microsoft Basic Render Driver' }, { vendorId: 1, deviceId: 2 }] };
  assert.equal(describeGraphicsCards(info), 'Intel UHD 630, driver 31.0 (in use); vendor 1, device 2');
  assert.equal(describeGraphicsCards(undefined), '');
});

test('only the notes about video are picked out of the log, without colours', () => {
  const log = "\u001b[36m[06:00:00.000] INFO \u001b[0m GET /api/settings/video\n\u001b[33m[06:00:01.000] WARN \u001b[0m App: Video: the project's video: error 4\r\n[06:00:02.000] WARN  App: The computer is online again.";
  assert.deepEqual(videoNotes(log), ["[06:00:01.000] WARN  App: Video: the project's video: error 4"]);
});
