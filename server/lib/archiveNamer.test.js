import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArchive, cleanTitle, extractVideoId, languageCode, languageName, slugify, SpecError, tryBuildArchive, validateName } from './archiveNamer.js';

/* The golden examples are ILP Archive Namer's own (tests/test_golden.py), so both apps name alike. */

const folder = (category, fields) => buildArchive(category, fields).folder;

test('slugs match the Namer', () => {
  const cases = [
    ['A Lesson From Guru Nanak', 'A-Lesson-From-Guru-Nanak'],
    ['How to Overcome Fear', 'How-To-Overcome-Fear'],
    ['Take Charge of Your Life with Shambhavi Mahamudra Kriya', 'Take-Charge-Of-Your-Life-With-Shambhavi-Mahamudra-Kriya'],
    ['Grace, Love & Devotion (100%)', 'Grace-Love-Devotion-100'],
    ["Isn't It Time?", 'Isnt-It-Time'],
    ['WHY DO WE FEAR? | Sadhguru', 'Why-Do-We-Fear'],
    ['Yoga in the USA', 'Yoga-In-The-USA'],
    ['¿Qué es la Gracia?', 'Que-Es-La-Gracia'],
    ['Realized Beings Ep-04 The Rascal Saint', 'Realized-Beings-Ep-04-The-Rascal-Saint'],
  ];
  for (const [src, want] of cases) assert.equal(slugify(cleanTitle(src)), want, src);
});

test('every category builds the spec example', () => {
  assert.equal(
    folder('dubbed_yt', { channel: 'SGYT', lang: 'hin', video_id: 'xVbcVQApKig', title: 'A Lesson From Guru Nanak', date: '2021-07-09' }),
    'SGYThin_xVbcVQApKig_A-Lesson-From-Guru-Nanak_09-Jul-2021'
  );
  assert.equal(
    folder('other_channel_yt', { channel: 'IEC', lang: 'hin', video_id: 'xVbcVQApKig', title: 'Take Charge of Your Life with Shambhavi Mahamudra Kriya', date: '2019-04-07' }),
    'IECYThin_xVbcVQApKig_Take-Charge-Of-Your-Life-With-Shambhavi-Mahamudra-Kriya_07-Apr-2019'
  );
  assert.equal(
    folder('unlisted_yt', { channel: 'SGL', lang: 'hin', video_made_date: '2021-03-12', title: 'A Lesson From Guru Nanak', date: '2021-07-09' }),
    'SGLYThin_12-Mar-2021_A-Lesson-From-Guru-Nanak_09-Jul-2021'
  );
  assert.equal(folder('department', { department: 'IPC', title: 'How To Meditate', lang: 'tel', date: '2022-10-03' }), 'IPC_How-To-Meditate_Tel_03-Oct-2022');
  assert.equal(
    folder('sg_exclusive', { lang: 'hin', exclusive_code: '40', series: 'Realized Beings', episode: '4', title: 'The Rascal Saint' }),
    'SGEXhin0040_Realized-Beings-Ep-04-The-Rascal-Saint'
  );
  assert.equal(
    folder('instagram', { channel: 'SGIG', lang: 'hin', video_id: 'CgTjVwqFBTQ', title: 'Keep This In Mind For Your Next Meal', date: '2019-04-07' }),
    'SGIGhin_CgTjVwqFBTQ_Keep-This-In-Mind-For-Your-Next-Meal_07-Apr-2019'
  );
  assert.equal(folder('satsang', { satsang_kind: 'video', month: '2022-06', title: 'What Is Grace', lang: 'tel' }), 'Satsang-Jun-2022-Video_What-Is-Grace_Tel');
  assert.equal(
    folder('satsang', { satsang_kind: 'audio_gm', month: '2022-06', gm_strand: 'Chitshakti', title: 'Meditation Peace', lang: 'tel' }),
    'Satsang-Jun-2022-Audio_GM_Chitshakti_Meditation-Peace_Tel'
  );
  assert.equal(folder('dept_backup', { department: 'ILP', month: '2021-09' }), 'Department-Backup-ILP-Sep-2021');
});

test('the files inside, and a clean name carries no issues', () => {
  const res = buildArchive('dubbed_yt', { channel: 'SGYT', lang: 'hin', video_id: 'xVbcVQApKig', title: 'How To Overcome Fear', date: '2021-07-09' }, { voices: 2 });
  const names = res.files.map((f) => f.name);
  for (const want of ['Voice1_How-To-Overcome-Fear_hin.wav', 'Voice2_How-To-Overcome-Fear_hin.wav', 'Script_How-To-Overcome-Fear_hin.docx', 'Subtitles_How-To-Overcome-Fear_hin.srt', 'Output_How-To-Overcome-Fear_hin.mp4']) {
    assert.ok(names.includes(want), want);
  }
  assert.equal(res.files.find((f) => f.role === 'output').mandatory, true);
  assert.equal(res.nas.path, 'ILP NAS Drive/video-edit-tr-pub');
  assert.deepEqual(res.issues, []);
  assert.equal(res.ok, true);
  assert.equal(res.segments.map((s) => s.text).join(''), res.folder);
  assert.ok(res.segments.every((s) => s.flag === null));
});

test('validation catches what the spec forbids', () => {
  const levels = (name, cat, opaque) => new Set(validateName(name, cat, opaque).map((i) => i.level));
  assert.ok(levels('SGYThin_abc_My Video_09-Jul-2021').has('error'));
  assert.ok(levels('SGYThin_abc_My,Video_09-Jul-2021').has('error'));
  assert.ok(levels('SGYThin_abc_Title_').has('error'));
  assert.ok(levels('SGYThin_abc_My-video-Here_09-Jul-2021').has('warning'));
  assert.equal(levels('SGYThin_xVbcVQApKig_A-Lesson_09-Jul-2021', 'dubbed_yt', ['xVbcVQApKig']).size, 0);
  assert.equal(levels('Output_A-Lesson_hin').size, 0);
  assert.ok(levels('IG_Output_Some-Title_hin', 'instagram').has('error'));
});

test('wrong fields are refused, odd casing is mended', () => {
  assert.throws(() => buildArchive('dubbed_yt', { channel: 'SGYT', lang: 'hi', video_id: 'abc', title: 'X Y', date: '2021-07-09' }), SpecError);
  assert.throws(() => buildArchive('dubbed_yt', { channel: 'SGYT', lang: 'hin', video_id: 'abc', title: 'X Y', date: '2021-02-30' }), SpecError);
  assert.throws(() => buildArchive('dubbed_yt', { channel: 'SGYT', lang: 'hin', video_id: 'abc', title: '   ', date: '2021-07-09' }), SpecError);
  assert.equal(folder('dubbed_yt', { channel: 'sgyt', lang: 'HIN', video_id: 'abc', title: 'X Y', date: '2021-07-09' }), 'SGYThin_abc_X-Y_09-Jul-2021');
  assert.match(tryBuildArchive('dubbed_yt', { channel: 'SGYT', lang: 'hin' }).error, /Video ID/);
});

test('links and languages', () => {
  assert.deepEqual(extractVideoId('https://www.youtube.com/watch?v=xVbcVQApKig&t=4'), { id: 'xVbcVQApKig', platform: 'YT', channel: 'SGYT' });
  assert.equal(extractVideoId('https://youtu.be/xVbcVQApKig').id, 'xVbcVQApKig');
  assert.equal(extractVideoId('https://www.instagram.com/reel/CgTjVwqFBTQ/').platform, 'IG');
  assert.deepEqual(extractVideoId('https://www.instagram.com/sadhgurutamil/reel/DUYENjnEgIm/'), { id: 'DUYENjnEgIm', platform: 'IG', channel: 'SGIG' });
  for (const [name, code] of [['Hindi', 'hin'], ['Bengali', 'ben'], ['Odia', 'ori'], ['Punjabi', 'pan'], ['Telugu', 'tel'], ['Nepali', 'nep'], ['Assamese', 'asm']]) {
    assert.equal(languageCode(name), code, name);
    assert.ok(languageName(code), code);
  }
});
