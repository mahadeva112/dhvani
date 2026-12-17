import test from 'node:test';
import assert from 'node:assert/strict';
import { readTask, taskLanguage, englishTitle, logLine, withLogLine, fieldText, fieldValue, readComment, readTimeEntry } from './clickupTask.js';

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

test('the expert view gets every field, its language and whether it can be edited', () => {
  const t = readTask({ ...youtubeTask, time_spent: 3600000, team_id: '9016', assignees: [{ username: 'Priya Rao', initials: 'PR', color: '#a5adf5' }] });
  const title = t.fields.find((f) => f.name === 'Video title (Hindi)');
  assert.equal(title.language, 'Hindi');
  assert.equal(title.editable, true);
  const type = t.fields.find((f) => f.name === 'Video type');
  assert.equal(type.text, 'LAU');
  assert.equal(type.editable, true);
  assert.equal(t.fields.find((f) => f.name === 'Video title (Description)').language, '');
  assert.equal(t.timeSpent, 3600000);
  assert.equal(t.teamId, '9016');
  assert.deepEqual(t.assignees, [{ name: 'Priya Rao', initials: 'PR', color: '#a5adf5' }]);
});

test('Oriya and Bangla field names read under the app\'s own language names', () => {
  const t = readTask({ ...youtubeTask, custom_fields: [{ id: 'o', name: 'Logs (Oriya)', type: 'text', value: 'x' }, { id: 'b', name: 'Video title (Bangla)', type: 'text', value: '' }] });
  assert.equal(t.fields[0].language, 'Odia');
  assert.equal(t.fields[1].language, 'Bengali');
});

test('a new field value takes the shape its kind needs', () => {
  assert.equal(fieldValue({ name: 'Title', type: 'text' }, 'नया'), 'नया');
  assert.equal(fieldValue({ name: 'Views', type: 'number' }, '12'), 12);
  assert.equal(fieldValue({ name: 'Views', type: 'number' }, ''), null);
  assert.throws(() => fieldValue({ name: 'Views', type: 'number' }, 'many'), /takes a number/);
  const drop = { name: 'Video type', type: 'drop_down', type_config: { options: [{ id: 'a1', name: 'LAU' }, { id: 'b2', name: 'Reel' }] } };
  assert.equal(fieldValue(drop, 'Reel'), 'b2');
  assert.equal(fieldValue(drop, 'a1'), 'a1');
  assert.throws(() => fieldValue(drop, 'Short'), /not one of/);
  assert.throws(() => fieldValue({ name: 'Due', type: 'date' }, '1'), /cannot be changed/);
  assert.throws(() => fieldValue(undefined, 'x'), /no such field/);
});

test('comments and time entries read into plain shapes', () => {
  const c = readComment({ id: 7, comment_text: ' Script final hai ', user: { username: 'Ravi K', color: '#6ee7b7' }, date: '1797400000000' });
  assert.deepEqual(c, { id: '7', text: 'Script final hai', user: 'Ravi K', initials: 'RA', color: '#6ee7b7', at: 1797400000000 });
  const run = readTimeEntry({ id: 'e1', start: '1797400000000', duration: '-1797400000000', task: { id: 'abc' }, user: { username: 'me' } });
  assert.equal(run.running, true);
  assert.equal(run.duration, 0);
  assert.equal(run.taskId, 'abc');
  assert.equal(readTimeEntry({ id: 'e2', start: 1, duration: '1500000' }).duration, 1500000);
});
