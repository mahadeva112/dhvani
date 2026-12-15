import test from 'node:test';
import assert from 'node:assert/strict';
import { scriptPieces, taggedScript, taggedScriptText } from './taggedScript.ts';
import type { LinePaceInfo } from './linePace.ts';
import type { AudioSegment } from '../types';

const cue = (id: number, start: number, end: number, text: string, extra: Partial<AudioSegment> = {}) =>
  ({ id, startTime: start, endTime: end, duration: end - start, textTarget: text, ...extra }) as AudioSegment;

const script = [
  cue(1, 0, 2, 'मैं ही क्यों? मुझे ये कैसे मिला?'),
  cue(2, 2.5, 5, 'सच कहूँ तो ये बहुत पहले हो जाना चाहिए था।'),
  cue(3, 5, 5.5, ''),
  cue(4, 7.6, 11, 'इस सारे एक्शन में, राम के गुणों को मत भूलिए।'),
];

const heard: Record<number, string> = {
  1: '[questioning, calm] मैं ही क्यों? ... [sentence-build pause] मुझे ये कैसे मिला?',
};
const old: Record<number, string> = { 4: '[explaining, calm] इस सारे एक्शन में, राम के गुणों को मत भूलिए।' };

test('each line as the voice reads it; empty lines left out; old tags marked', () => {
  const lines = taggedScript(script, {
    deliveryOf: (s) => heard[Number(s.id)] ?? null,
    oldDeliveryOf: (s) => old[Number(s.id)] ?? null,
  });
  assert.deepEqual(
    lines.map((l) => [l.index, l.tags, l.old]),
    [
      [0, 2, false],
      [1, 0, false],
      [3, 1, true],
    ]
  );
  assert.equal(taggedScriptText(lines).split('\n')[1], 'सच कहूँ तो ये बहुत पहले हो जाना चाहिए था।');
});

test('with pace on, the pace joins the opening tag and the pause goes last, as Dub & sync does', () => {
  const info = (pace: LinePaceInfo['pace'], pause: number) => ({ pace, pause }) as LinePaceInfo;
  const pace = new Map([
    ['1', info('slow', 0.6)],
    ['2', info('natural', 0)],
  ]);
  const lines = taggedScript(script.slice(0, 2), { deliveryOf: (s) => heard[Number(s.id)] ?? null, pace });
  assert.equal(lines[0].text, '[slow, questioning, calm] मैं ही क्यों? ... [sentence-build pause] मुझे ये कैसे मिला? [pause 0.6s]');
  assert.equal(lines[1].text, 'सच कहूँ तो ये बहुत पहले हो जाना चाहिए था।');
});

test('pieces: words, delivery tags, pause tags and dots apart', () => {
  assert.deepEqual(
    scriptPieces('[calm] एक ... [sentence-build pause] दो [pause 0.4s]').map((p) => `${p.kind}:${p.text.trim()}`),
    ['tag:calm', 'words:एक', 'dots:...', 'words:', 'pause:sentence-build pause', 'words:दो', 'pause:pause 0.4s']
  );
});
