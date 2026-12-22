import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUND_EFFECTS, soundEffectSamples } from './soundEffects.ts';
import { layTake } from './voiceOver.ts';
import { volumeDbAt, volumeOnWords } from './volumeLine.ts';
import { renderPayload, type SyncBank, type SyncEdits } from './syncEditModel.ts';
import { liveClips } from './liveDubEngine.ts';
import { checkParts, lineArrays, renderEdits } from '../server/lib/syncEdit.js';
import { makeSoundEffect } from '../server/providers/elevenlabs/speech.js';

test('every ready sound is heard, at one level, and ends in silence', () => {
  for (const { id } of SOUND_EFFECTS) {
    const sides = soundEffectSamples(id);
    assert.equal(sides.length, 2);
    let top = 0;
    for (const side of sides) for (const v of side) {
      assert.ok(Number.isFinite(v), id);
      top = Math.max(top, Math.abs(v));
    }
    assert.ok(Math.abs(top - 0.5) < 1e-3, `${id} ${top}`);
    assert.ok(Math.abs(sides[0][sides[0].length - 1]) < 1e-3 && Math.abs(sides[0][0]) < 0.05, id);
  }
});

test('a recording lands where it was said: late frames, the count and the lateness taken out', () => {
  const rate = 1000;
  // The audio clock runs 7 s behind the timeline; the first block starts 1 s before Record's playhead at 10.
  const blocks = Array.from({ length: 5 }, (_, n) => ({ at: 2 + n, samples: Float32Array.from({ length: rate }, (_, i) => n * rate + i) }));
  const pairs = [{ audio: 3.1, timeline: 10.1 }, { audio: 3.2, timeline: 10.2 }, { audio: 3.5, timeline: 10.1 }];
  const take = layTake(blocks, rate, pairs, 0.05, 10)!;
  assert.ok(Math.abs(take.start - 10) < 1e-3);
  // Said at 10 on the timeline, 3 on the audio clock, in 50 ms later: sample 1050.
  assert.equal(take.samples[0], 1050);
  assert.equal(layTake([], rate, pairs, 0, 10), null);
  assert.equal(layTake(blocks, rate, pairs, 0, 60), null);
});

const bank = {
  sampleRate: 1000,
  speakerGains: {},
  lines: [
    { key: 'a', bankStart: 0, length: 500, gain: 1, speaker: 'A', placedStart: 0, syncedStart: 0, startSample: 0 },
    { key: 'b', bankStart: 500, length: 2000, gain: 1, speaker: 'A', placedStart: 1000, syncedStart: 1000, startSample: 1000 },
  ],
} as unknown as SyncBank;
const part = { id: 'b#0', start: 1, from: 0.5, to: 2, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false, vol: [{ t: 0.5, db: 0 }, { t: 1.5, db: -20 }] };
const edits = { b: { parts: [part], locked: false } } as unknown as SyncEdits;

test('a dub line’s volume line is the same in the file and while it plays', async () => {
  const payload = renderPayload(bank, edits);
  const samples = new Float32Array(2500).fill(0.5);
  const serverBank = { sampleRate: 1000, samples, lines: payload.lines, speakerGains: {} };
  const parts = checkParts(payload.parts.filter((p) => p.line === 1), serverBank);
  const { track } = await renderEdits({ bank: serverBank, arrays: lineArrays(serverBank), parts, sourceDuration: 4 });
  const live = liveClips(bank, edits, false).find((c) => c.id.startsWith('b#0'))!;
  for (const u of [0.1, 0.5, 0.9, 1.3]) {
    const want = 0.5 * 10 ** (volumeDbAt(part.vol, 0.5 + u) / 20);
    assert.ok(Math.abs(track[1000 + u * 1000] - want) < 2e-3, `file ${u}`);
    assert.ok(Math.abs(0.5 * 10 ** (volumeDbAt(live.vol, live.bankFrom + u) / 20) - want) < 1e-6, `live ${u}`);
  }
  assert.ok(!('vol' in renderPayload(bank, null).parts[0]));
});

test('points stay on their word when the line is read again', () => {
  const was = [{ start: 0, end: 1 }, { start: 2, end: 3 }];
  const now = [{ start: 0.5, end: 1 }, { start: 1.5, end: 3.5 }];
  assert.deepEqual(volumeOnWords([{ t: 0.5, db: -3 }, { t: 1.5, db: -6 }, { t: 2.5, db: 0 }], was, now), [{ t: 0.75, db: -3 }, { t: 1.25, db: -6 }, { t: 2.5, db: 0 }]);
  assert.equal(volumeOnWords([{ t: 0.5, db: -3 }], was, now.slice(1)), undefined);
});

test('a sound is asked for once, at the length given', async () => {
  const real = globalThis.fetch;
  const asked: { url: string; body: any }[] = [];
  globalThis.fetch = (async (url: string, init: any) => {
    asked.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response('server busy', { status: 503 });
  }) as typeof fetch;
  try {
    await assert.rejects(makeSoundEffect({ text: ' rain ', seconds: 3 }, { apiKey: 'test' } as any));
    await assert.rejects(makeSoundEffect({ text: '', seconds: 3 }, { apiKey: 'test' } as any), /Describe/);
    await assert.rejects(makeSoundEffect({ text: 'rain', seconds: 90 }, { apiKey: 'test' } as any), /30 seconds/);
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(asked.length, 1);
  assert.match(asked[0].url, /\/sound-generation\?output_format=wav_48000$/);
  assert.deepEqual(asked[0].body, { text: 'rain', duration_seconds: 3, model_id: 'eleven_text_to_sound_v3' });
});
