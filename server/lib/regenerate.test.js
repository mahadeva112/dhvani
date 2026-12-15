import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRegenShots, regenReadPrompt, regenShots } from './regenerate.js';

test('Regenerate: the reading prompt names the language, the shots and the user\'s wish', () => {
  const prompt = regenReadPrompt({ count: 3, language: 'Hindi', aspect: '9:16', note: 'Indian dress' });
  assert.match(prompt, /3 shot\(s\)/);
  assert.match(prompt, /speak Hindi/);
  assert.match(prompt, /9:16/);
  assert.match(prompt, /Indian dress/);
  assert.match(prompt, /"subtitle" for burned-in subtitles/);
});

test('Regenerate: shots and their words come back safe, one entry per shot', () => {
  assert.deepEqual(regenShots([{ start: 0, end: 2 }, { start: 3, end: 2 }, { start: 'x' }]), [{ start: 0, end: 2 }]);
  const read = readRegenShots(
    {
      shots: [
        {
          description: 'Temple on a hill',
          motion: 'push in',
          texts: [
            { text: 'WHY\\nRAMAYANA', translation: 'रामायण क्यों', box: [100, 50, 200, 450], color: '#FFFFFF', background: 'nope' },
            { kind: 'subtitle', text: 'Why does it matter?', translation: 'यह क्यों मायने रखता है?', box: [850, 200, 920, 800] },
            { kind: 'odd', text: 'SALE', box: [10, 10, 60, 200] },
            { text: 'bad box', box: [1, 2, 3] },
            { text: '', box: [0, 0, 100, 100] },
          ],
        },
      ],
    },
    2
  );
  assert.equal(read.length, 2);
  assert.equal(read[0].description, 'Temple on a hill');
  assert.equal(read[0].texts.length, 3);
  assert.equal(read[0].texts[0].kind, 'text');
  assert.equal(read[0].texts[1].kind, 'subtitle');
  assert.equal(read[0].texts[2].kind, 'text');
  assert.equal(read[0].texts[0].text, 'WHY\nRAMAYANA');
  assert.equal(read[0].texts[0].color, '#ffffff');
  assert.equal(read[0].texts[0].background, '#000000');
  assert.deepEqual(read[0].texts[0].box, { x: 0.05, y: 0.1, w: 0.4, h: 0.1 });
  assert.deepEqual(read[1], { description: '', motion: '', texts: [] });
});
