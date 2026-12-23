import { test } from 'node:test';
import assert from 'node:assert/strict';
import { badLinkMessage, mediaLinkUrl, mediaTypeOf, parseMediaLink, safeFileName } from './mediaLink.js';
import fs from 'node:fs';
import path from 'node:path';
import { downloadedFile, downloadState, dropDownload, nameInHeader, pickSound, readFolderPage, readLink, readProgressLine, resumeDownload, startDownload, youtubeChoices, youtubeError } from './linkImport.js';
import { assetFor, checksumIn } from './ytDlp.js';

test('YouTube links in every shape people copy', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
    'https://youtube.com/watch?feature=share&v=aqz-KE-bpKQ&t=42s',
    'https://youtu.be/aqz-KE-bpKQ?si=abc',
    'https://m.youtube.com/shorts/aqz-KE-bpKQ',
    'https://www.youtube.com/live/aqz-KE-bpKQ',
    '  youtu.be/aqz-KE-bpKQ ',
  ])
    assert.deepEqual(parseMediaLink(url), { kind: 'youtube', id: 'aqz-KE-bpKQ', key: '' }, url);
});

test('Drive files and folders, with the resource key older links carry', () => {
  const id = '0ByeS4oOUV-49Zzh4R1J6R09zazQ';
  for (const url of [`https://drive.google.com/file/d/${id}/view?usp=sharing`, `https://drive.google.com/open?id=${id}`, `https://drive.google.com/uc?export=download&id=${id}`, `https://drive.google.com/file/u/1/d/${id}/edit`])
    assert.equal(parseMediaLink(url)?.kind, 'drive', url);
  const keyed = parseMediaLink(`https://drive.google.com/file/d/${id}/view?usp=drive_link&resourcekey=0-abC_1`);
  assert.equal(keyed.key, '0-abC_1');
  assert.match(mediaLinkUrl(keyed), /resourcekey=0-abC_1$/);
  assert.deepEqual(parseMediaLink(`https://drive.google.com/drive/u/0/folders/${id}?usp=sharing`), { kind: 'folder', id, key: '' });
});

test('anything else is refused, saying what to paste', () => {
  for (const url of ['', 'hello', 'https://example.com/talk', 'https://vimeo.com/1', 'https://www.youtube.com/@channel', 'https://docs.google.com/document/d/0ByeS4oOUV-49Zzh4R1J6R09zazQ/edit'])
    assert.equal(parseMediaLink(url), null, url);
  assert.match(badLinkMessage('https://docs.google.com/document/d/x'), /Google document/);
  assert.match(badLinkMessage('https://www.youtube.com/playlist?list=PL1'), /one video/);
  assert.match(badLinkMessage('hello'), /not a YouTube or Google Drive link/);
});

test('file names are safe on Windows and keep their script and type', () => {
  assert.equal(safeFileName('Who am I? | Sadhguru: part 1/2', 'mp4'), 'Who am I Sadhguru part 1 2.mp4');
  assert.equal(safeFileName('আমি কে?.mov'), 'আমি কে.mov');
  assert.equal(safeFileName('...', 'mp4'), 'Video.mp4');
  assert.equal(safeFileName('Talk v1.5', 'mp4'), 'Talk v1.5.mp4');
  assert.equal(mediaTypeOf('a.MOV'), 'video/quicktime');
  assert.equal(mediaTypeOf('a.pdf'), '');
});

const video = (format_id, height, more = {}) => ({ format_id, ext: 'mp4', height, width: Math.round((height * 16) / 9), vcodec: 'avc1.64', acodec: 'none', protocol: 'https', filesize: height * 1000, fps: 30, ...more });
const sound = (format_id, more = {}) => ({ format_id, ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', protocol: 'https', filesize: 500, abr: 128, audio_channels: 2, language_preference: -1, ...more });

test('the original sound is taken, not an auto-dub, a DRC copy or a surround one', () => {
  const picked = pickSound([
    sound('140-0', { language: 'hi' }),
    sound('140-1', { language: 'en', language_preference: 10 }),
    sound('140-drc', { language: 'en', language_preference: 10 }),
    sound('258', { language: 'en', language_preference: 10, audio_channels: 6, abr: 388 }),
  ]);
  assert.equal(picked.format_id, '140-1');
});

test('sizes: 4K, 1080p, 720p and the sound; H.264 where there is one', () => {
  const choices = youtubeChoices([video('401', 2160, { vcodec: 'av01' }), video('400', 1440, { vcodec: 'av01' }), video('303', 1080, { ext: 'webm', vcodec: 'vp9' }), video('299', 1080), video('312', 1080, { protocol: 'm3u8_native' }), video('136', 720), video('135', 480), sound('140')]);
  assert.deepEqual(choices.map((c) => [c.label, c.format]), [['4K', '401+140'], ['1080p', '299+140'], ['720p', '136+140'], ['Sound only', '140']]);
  assert.equal(choices[1].bytes, 1080 * 1000 + 500);
});

test('an upright short is named by its short side, and a small video offers what it has', () => {
  assert.equal(youtubeChoices([video('299', 1920, { width: 1080 }), sound('140')])[0].label, '1080p');
  assert.deepEqual(youtubeChoices([video('18', 240, { width: 320, acodec: 'mp4a' })]).map((c) => [c.label, c.format]), [['360p', '18']]);
  assert.deepEqual(youtubeChoices([]), []);
});

test('YouTube’s refusals in plain words', () => {
  assert.equal(youtubeError('ERROR: [youtube] abc: Private video. Sign in if you have been granted access').code, 'private');
  assert.equal(youtubeError("ERROR: [youtube] abc: Sign in to confirm you’re not a bot").code, 'busy');
  assert.equal(youtubeError('ERROR: [youtube] abc: Video unavailable').code, 'gone');
  assert.equal(youtubeError("ERROR: unable to download video data: <urlopen error [Errno 11001] getaddrinfo failed>").code, 'network');
  assert.equal(youtubeError('ERROR: [youtube] abc: nsig extraction failed').code, 'unknown');
});

test('progress lines', () => {
  assert.deepEqual(readProgressLine('DHV|299|1024|4096'), { part: '299', bytes: 1024, total: 4096 });
  assert.deepEqual(readProgressLine('DHV|299|1024|NA'), { part: '299', bytes: 1024, total: 0 });
  assert.equal(readProgressLine('[download] Destination: x'), null);
});

test('Drive’s file names, Bangla ones too', () => {
  assert.equal(nameInHeader('attachment; filename="Big Buck Bunny.mp4"'), 'Big Buck Bunny.mp4');
  assert.equal(nameInHeader("attachment; filename=\"x.mov\"; filename*=UTF-8''%E0%A6%86%E0%A6%AE%E0%A6%BF.mov"), 'আমি.mov');
  assert.equal(nameInHeader(`attachment; filename="${Buffer.from('আমি.mov').toString('latin1')}"`), 'আমি.mov');
});

test('a shared folder: its folders first, then audio and video; the rest is only counted', () => {
  const entry = (id, name, type, folder) =>
    `<div class="flip-entry" id="entry-${id}"><a href="https://drive.google.com/${folder ? `drive/folders/${id}` : `file/d/${id}/view?usp=drive_web`}"><img src="https://x/type/${type}"/><div class="flip-entry-title">${name}</div></a></div>`;
  const page = `<title>Talks &amp; Q</title>${entry('AAAAAAAAAAAA', 'Part 10.mp4', 'video/mp4')}${entry('BBBBBBBBBBBB', 'Part 2.mp4', 'video/mp4')}${entry('CCCCCCCCCCCC', 'Notes.pdf', 'application/pdf')}${entry('DDDDDDDDDDDD', 'Older', 'x', true)}`;
  const read = readFolderPage(page);
  assert.equal(read.title, 'Talks & Q');
  assert.deepEqual(read.files.map((f) => f.name), ['Older', 'Part 2.mp4', 'Part 10.mp4']);
  assert.equal(read.others, 1);
  assert.equal(parseMediaLink(read.files[0].link).kind, 'folder');
});

test('a download takes only formats, never options for yt-dlp', async () => {
  for (const format of ['', '--exec', '-o x', '140 --exec calc', 'best[height<9]'])
    await assert.rejects(startDownload({ url: 'https://youtu.be/aqz-KE-bpKQ', format }), /quality/);
  await assert.rejects(startDownload({ url: 'https://example.com/a.mp4' }), /not a YouTube/);
});

test('yt-dlp’s release file and checksum for each system', () => {
  assert.equal(assetFor('win32', 'x64'), 'yt-dlp.exe');
  assert.equal(assetFor('darwin', 'arm64'), 'yt-dlp_macos');
  assert.equal(assetFor('linux', 'x64'), 'yt-dlp_linux');
  const sum = 'a'.repeat(64);
  assert.equal(checksumIn(`${'b'.repeat(64)}  yt-dlp\n${sum}  yt-dlp.exe\n`, 'yt-dlp.exe'), sum);
  assert.equal(checksumIn('', 'yt-dlp.exe'), null);
});

/** Drive as it answers, with `script` deciding what each request gets: 'cut' (half of the rest, then an error), 'refuse', or the rest. */
const fakeDrive = (t, bytes, script) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, { headers } = {}) => {
    if (!String(url).includes('usercontent')) return new Response('', { status: 404 });
    const from = Number(/bytes=(\d+)-/.exec(headers?.Range)[1]);
    asked.push(from);
    const what = script.shift();
    if (what === 'refuse') return new Response('<html>Sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    if (what === 'quota') return new Response('<title>Google Drive - Quota exceeded</title>', { status: 200, headers: { 'content-type': 'text/html' } });
    const rest = bytes.subarray(from);
    // One piece when asked for it, and the cut only when the next is: no clock, so a busy computer changes nothing.
    let sent = false;
    const body = new ReadableStream(
      {
        pull(c) {
          if (!sent) {
            sent = true;
            c.enqueue(new Uint8Array(what === 'cut' ? rest.subarray(0, rest.length / 2) : rest));
          } else if (what === 'cut') c.error(new TypeError('terminated'));
          else c.close();
        },
      },
      { highWaterMark: 0 }
    );
    return new Response(body, { status: 206, headers: { 'content-type': 'video/mp4', 'content-disposition': 'attachment; filename="Talk.mp4"', 'content-range': `bytes ${from}-${bytes.length - 1}/${bytes.length}` } });
  });
  return asked;
};
const DRIVE = 'https://drive.google.com/file/d/0ByeS4oOUV-49Zzh4R1J6R09zazQ/view';
const until = async (id, state) => {
  for (let i = 0; i < 400 && downloadState(id).state !== state; i++) await new Promise((r) => setTimeout(r, 20));
  return downloadState(id);
};

test('a Drive download cut off goes on from there by itself, and the file is whole', async (t) => {
  const bytes = Buffer.from(Array.from({ length: 4000 }, (_, i) => i % 251));
  const asked = fakeDrive(t, bytes, ['cut', 'rest']);
  const id = await startDownload({ url: DRIVE, bytes: bytes.length, title: 'Talk.mp4' });
  assert.equal((await until(id, 'done')).state, 'done');
  assert.deepEqual(asked, [0, 2000]);
  const { file, type } = downloadedFile(id);
  assert.equal(type, 'video/mp4');
  assert.ok(fs.readFileSync(file).equals(bytes));
  await dropDownload(id);
  assert.equal(fs.existsSync(path.dirname(file)), false);
  assert.throws(() => downloadState(id), /gone/);
});

test('Drive saying no mid-way stops it, says why, and Continue goes on from what is there', async (t) => {
  const bytes = Buffer.alloc(4000, 7);
  const asked = fakeDrive(t, bytes, ['cut', 'quota', 'rest']);
  const id = await startDownload({ url: DRIVE, bytes: bytes.length, title: 'Talk.mp4' });
  const stopped = await until(id, 'stopped');
  assert.equal(stopped.code, 'quota');
  assert.equal(stopped.got, 2000);
  resumeDownload(id);
  assert.equal((await until(id, 'done')).got, 4000);
  assert.deepEqual(asked, [0, 2000, 2000]);
  await dropDownload(id);
});

test('a Drive file only some people can open is told apart from one that is gone', async (t) => {
  fakeDrive(t, Buffer.alloc(1), ['refuse']);
  await assert.rejects(readLink(DRIVE), (err) => err.code === 'no_access');
});
