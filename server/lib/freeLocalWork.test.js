import test from 'node:test';
import assert from 'node:assert/strict';
import { freeLocalWork } from './freeLocalWork.js';

const id = '3f0c6f0e-6a53-4a86-9a0e-0d0f7a4a7b11';

test('an MP4 being made is never stopped by the limit: its pictures and its frames with masks and effects go free', () => {
  for (const req of [
    { method: 'PUT', path: `/video-export/${id}/files/c_00012.png` },
    { method: 'GET', path: `/video-export/${id}/effects/c0` },
    { method: 'PUT', path: `/video-export/${id}/effects/m3` },
    { method: 'GET', path: `/sync/audio/${id}` },
    { method: 'GET', path: '/health' },
  ]) assert.equal(freeLocalWork(req), true, `${req.method} ${req.path}`);
});

test('what may reach a provider counts', () => {
  for (const req of [
    { method: 'POST', path: '/elevenlabs/tts' },
    { method: 'POST', path: '/translation' },
    { method: 'PUT', path: `/video-export/${id}/render` },
    { method: 'POST', path: `/sync/audio/${id}` },
  ]) assert.equal(freeLocalWork(req), false, `${req.method} ${req.path}`);
});
