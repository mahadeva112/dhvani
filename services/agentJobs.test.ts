import test from 'node:test';
import assert from 'node:assert/strict';
import { agentProject, type AgentImportData } from './agentJobs.ts';

const data = (speakers: string[]): AgentImportData =>
  ({
    job: { jobId: 'j1', client: 'Codex' },
    plan: { name: 'talk', fileName: 'talk.mp4', isVideo: true, size: 10, duration: 12, sourceLanguage: '', detectedLanguage: 'English', targetLanguage: 'Hindi', originalSrt: 'O' },
    cues: speakers.map((speaker, n) => ({ id: String(n + 1), index: n + 1, startTime: n * 3, endTime: n * 3 + 2, speaker, text: `line ${n}`, translatedText: `पंक्ति ${n}`, words: [] })),
    translatedSrt: 'T',
    voices: Object.fromEntries([...new Set(speakers)].map((s, n) => [s, `voice-${n}`])),
    sync: {
      report: { units: [], summary: {}, mix: { peak: 'limit' } },
      bank: { lines: [], outputFormat: 'pcm_48000' },
      bankContentType: 'application/octet-stream',
      mix: { file: 'mix.wav', contentType: 'audio/wav' },
      stems: [],
      outputFormat: 'pcm_48000',
      modelId: 'eleven_v4',
      mainVoice: 'voice-0',
    },
  }) as unknown as AgentImportData;

const files = () => ({ source: new File(['x'], 'talk.mp4'), mix: new Blob(['m']), bank: new Blob(['b']), stems: [{ speaker: 'Speaker 1', blob: new Blob(['s']) }] });

test('a finished AI dub becomes a translated, synced project', () => {
  const job = agentProject(data(['Speaker 1', 'Speaker 2', 'Speaker 1']), files(), 'p1', 5);
  assert.equal(job.id, 'p1');
  assert.equal(job.language, 'Hindi');
  assert.equal(job.targetSource, 'translated');
  assert.equal(job.segments.length, 3);
  assert.equal(job.segments[1].textTarget, 'पंक्ति 1');
  assert.equal(job.segments[1].textSource, 'line 1');
  assert.deepEqual(job.cast, { 'Speaker 1': { voiceId: 'voice-0' }, 'Speaker 2': { voiceId: 'voice-1' } });
  assert.ok(job.syncedBlob);
  assert.ok(job.syncBankBlob);
  assert.equal(job.syncBank?.outputFormat, 'pcm_48000');
  assert.equal(job.syncedStems?.length, 1);
  assert.deepEqual(job.agent, { client: 'Codex', jobId: 'j1' });
  assert.equal(job.lastStep, 3);
});

test('what Auto-fix did in Dub many comes with the project', () => {
  const made = data(['Speaker 1']);
  const base = { units: [], summary: {} } as never;
  const edits = { '1': { parts: [], locked: false, auto: 'x' } } as never;
  const job = agentProject({ ...made, sync: { ...made.sync, baseReport: base, edits, takes: {} } }, files(), 'p3');
  assert.equal(job.syncBaseReport, base);
  assert.equal(job.syncReport, made.sync.report);
  assert.equal(job.syncEdits, edits);
  assert.deepEqual(job.syncTakes, {});
});

test('one speaker keeps no stems or mix', () => {
  const job = agentProject(data(['Speaker 1', 'Speaker 1']), files(), 'p2');
  assert.equal(job.syncedStems, null);
  assert.equal(job.syncMix, null);
});
