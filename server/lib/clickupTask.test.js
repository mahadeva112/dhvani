import test from 'node:test';
import assert from 'node:assert/strict';
import { readTask, taskLanguage, englishTitle, logLine, withLogLine, fieldText } from './clickupTask.js';

// Shaped like the team's Monthly Calendar tasks (Hindi list).
const youtubeTask = {
  id: '14zqtjnv0q3',
  name: 'Take This Simple Step for a Great 2026 | Sadhguru',
  url: 'https://app.clickup.com/t/14zqtjnv0q3',
  status: { status: 'translation done', color: '#87909e' },
  due_date: '1798516800000',
  list: { id: '901615899832' },
  custom_fields: [
    { id: 'vt', name: 'Video type', type: 'drop_down', value: { id: 'x', name: 'LAU', orderindex: 0 } },
    { id: 'sl', name: 'Script link (ILP)', type: 'url', value: 'https://drive.google.com/drive/folders/1ruajYlgmTwJgzhrkROGv-FcQPXE1XapL' },
    { id: 'tr', name: 'Translator (Hindi)', type: 'drop_down', value: { id: 'y', name: 'AI', orderindex: 0 } },
    {
      id: 'ti',
      name: 'Video title (Hindi)',
      type: 'text',
      value: 'Take This Simple Step for a Great 2026 | Sadhguru\n━━━━━━━━━━━━\nHindi:\n1. 2026 ko apna sabse best saal kaise banayein?\n2. Second',
    },
    { id: 'de', name: 'Video title (Description)', type: 'text', value: 'long description' },
    { id: 'th', name: 'Thumnail Text (Hindi)', type: 'text', value: '2026 आपका होगा!' },
    { id: 'lg', name: 'Logs (Hindi)', type: 'text', value: '[12 Dec 12:25] ✅ Metadata done' },
    { id: 'en', name: 'Eng Link', type: 'url', value: 'https://www.youtube.com/watch?v=i2l3-kOpU18' },
  ],
};

test('a YouTube task reads into link, language, script folder and a #1 archive', () => {
  const t = readTask(youtubeTask);
  assert.equal(t.kind, 'LAU');
  assert.equal(t.language, 'Hindi');
  assert.deepEqual(t.video, { id: 'i2l3-kOpU18', platform: 'YT', channel: 'SGYT' });
  assert.equal(t.scriptLink, 'https://drive.google.com/drive/folders/1ruajYlgmTwJgzhrkROGv-FcQPXE1XapL');
  assert.equal(t.localTitle, '2026 ko apna sabse best saal kaise banayein?');
  assert.equal(t.thumbnailText, '2026 आपका होगा!');
  assert.equal(t.logsFieldId, 'lg');
  assert.equal(t.status, 'translation done');
  assert.equal(t.archive.category, 'dubbed_yt');
  assert.deepEqual(t.archive.fields, { channel: 'SGYT', lang: 'hin', video_id: 'i2l3-kOpU18', title: 'Take This Simple Step for a Great 2026' });
  assert.match(t.due, /^2026-12-2\d$/);
});

test('a reel with an Instagram link reads into a #6 Instagram archive', () => {
  const t = readTask({
    id: '14zqtjnxt5e',
    name: "An Astronaut's Experience Meets Yogic Wisdom | Sunita Williams & Sadhguru",
    status: 'to do',
    custom_fields: [
      { id: 'vt', name: 'Video type', type: 'drop_down', value: 1, type_config: { options: [{ id: 'a', name: 'LAU', orderindex: 0 }, { id: 'b', name: 'Reel', orderindex: 1 }] } },
      { id: 'en', name: 'Eng Link', type: 'url', value: 'https://www.instagram.com/p/Dfrr2c5T2qQ/' },
      { id: 'lg', name: 'Logs (Hindi)', type: 'text' },
    ],
  });
  assert.equal(t.kind, 'Reel');
  assert.equal(t.status, 'to do');
  assert.equal(t.archive.category, 'instagram');
  assert.equal(t.archive.fields.channel, 'SGIG');
  assert.equal(t.archive.fields.video_id, 'Dfrr2c5T2qQ');
  assert.equal(t.logs, '');
  assert.equal(t.scriptLink, '');
});

test('titles lose the pasted YouTube tails; language comes from field names', () => {
  assert.equal(englishTitle('Why Breakup or Divorce Hurts | Sadhguru - YouTube'), 'Why Breakup or Divorce Hurts');
  assert.equal(englishTitle('People need entertainment. –Sg'), 'People need entertainment.');
  assert.equal(englishTitle("An Astronaut's Experience Meets Yogic Wisdom | Sunita Williams & Sadhguru"), "An Astronaut's Experience Meets Yogic Wisdom");
  assert.equal(taskLanguage({ custom_fields: [{ name: 'Script link (ILP)' }, { name: 'Logs (Tamil)' }] }), 'Tamil');
  assert.equal(taskLanguage({ custom_fields: [{ name: 'Eng Link' }] }), '');
  assert.equal(taskLanguage({ custom_fields: [{ name: 'Logs (Oriya)' }] }), 'Odia');
  assert.equal(taskLanguage({ custom_fields: [{ name: 'Logs (ODIA)' }] }), 'Odia');
  assert.equal(taskLanguage({ custom_fields: [{ name: 'Logs (Bangla)' }] }), 'Bengali');
  assert.equal(fieldText(undefined), '');
});

test('log lines go on top in the team style', () => {
  const line = logLine('🎙 Dub done', new Date(2026, 11, 13, 16, 5));
  assert.equal(line, '[13 Dec 16:05] 🎙 Dub done');
  assert.equal(withLogLine('[12 Dec 12:25] ✅ Metadata done', line), '[13 Dec 16:05] 🎙 Dub done\n[12 Dec 12:25] ✅ Metadata done');
  assert.equal(withLogLine('', line), line);
});

test('empty fields of other languages do not decide the language or where logs go', () => {
  const t = readTask({
    id: '14zqtjnv0qn',
    name: 'A Tip To Improve Sleep',
    status: 'proofing done',
    custom_fields: [
      { id: 'mt', name: 'Translator (Marathi)', type: 'drop_down' },
      { id: 'ml', name: 'Logs (Marathi)', type: 'text' },
      { id: 'mti', name: 'Video title (Marathi)', type: 'text' },
      { id: 'vt', name: 'Video type', type: 'drop_down', value: { name: 'Reel' } },
      { id: 'ht', name: 'Translator (Hindi)', type: 'drop_down', value: { name: 'AI' } },
      { id: 'hti', name: 'Video title (Hindi)', type: 'text', value: 'A Tip To Improve Sleep\n━━━━━━\nHindi:\n1. रात भर जागते रहते हो?' },
      { id: 'hl', name: 'Logs (Hindi)', type: 'text', value: '[7 Dec 12:55] ✅ Metadata done' },
      { id: 'en', name: 'Eng Link', type: 'url', value: 'https://www.instagram.com/reels/DS95fWUkwqj/' },
    ],
  });
  assert.equal(t.language, 'Hindi');
  assert.equal(t.archive.fields.lang, 'hin');
  assert.equal(t.logsFieldId, 'hl');
  assert.equal(t.localTitle, 'रात भर जागते रहते हो?');
  assert.equal(t.archive.category, 'instagram');
  assert.equal(t.video.id, 'DS95fWUkwqj');
});
