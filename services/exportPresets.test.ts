import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILT_IN_PRESETS, DEFAULT_SETTINGS, cleanSettings, codecExt, describeSettings, sameSettings } from './exportPresets.ts';

test('settings read back are made whole and sane', () => {
  assert.deepEqual(cleanSettings(null), DEFAULT_SETTINGS);
  const odd = cleanSettings({ codec: 'gif' as never, fps: 26, bitrateMbps: 9000, audioKbps: 1, sampleRate: 22050, height: 5, quality: 'ultra' as never, burn: false });
  assert.deepEqual(odd, { ...DEFAULT_SETTINGS, burn: false });
  // ProRes has no bitrate of its own.
  assert.equal(cleanSettings({ codec: 'prores', bitrateMbps: 50 }).bitrateMbps, null);
  assert.equal(cleanSettings({ fps: 29.97 }).fps, 29.97);
});

test('presets are whole, named once, and say what they make', () => {
  const ids = new Set(BUILT_IN_PRESETS.map((p) => p.id));
  assert.equal(ids.size, BUILT_IN_PRESETS.length);
  for (const p of BUILT_IN_PRESETS) assert.ok(sameSettings(p.settings, cleanSettings(p.settings)), p.id);
  assert.equal(codecExt('prores'), 'mov');
  assert.equal(codecExt('vp9'), 'webm');
  assert.equal(describeSettings(BUILT_IN_PRESETS.find((p) => p.id === 'whatsapp')!.settings), 'H.264 · 720p · 30 fps · 2 Mbps · AAC 128k 48 kHz · captions');
  assert.equal(sameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, fps: 25 }), false);
});
