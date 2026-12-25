import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1sAAAAASUVORK5CYII=', 'base64');
const video = Buffer.from('mock-video-content');

const listen = async (t, handler) => {
  const server = createServer(handler);
  // Windows can assign port 6000 or another Fetch-blocked port to listen(0).
  for (let attempt = 0; ; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(randomInt(20_000, 60_000), '127.0.0.1', () => {
          server.off('error', reject);
          resolve();
        });
      });
      break;
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || attempt === 4) throw error;
    }
  }
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}`;
};

const post = (url, body) => fetch(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

test('image, video and translation use separate gateway settings', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'dhvani-media-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  for (const name of ['MEDIA_GATEWAY_URL', 'MEDIA_GATEWAY_KEY', 'MEDIA_IMAGE_MODEL', 'MEDIA_VIDEO_MODEL', 'MEDIA_ANIMATION_MODEL', 'VIDEO_GATEWAY_URL', 'VIDEO_GATEWAY_KEY']) {
    process.env[name] = '';
  }
  process.env.DHVANI_CONFIG_DIR = directory;
  process.env.ALLOW_KEY_SETUP = 'yes';
  const { config, saveStoredKeys } = await import('../env.js');
  const { mediaGenerationRouter } = await import('./mediaGeneration.js');
  const { settingsRouter } = await import('./settings.js');
  const { editChatRouter } = await import('./editChat.js');

  const providerRequests = [];
  const gateway = await listen(t, async (req, res) => {
    const request = new Request('http://test.local' + req.url, {
      method: req.method, headers: req.headers, ...(req.method === 'POST' && { body: req, duplex: 'half' }),
    });
    const type = request.headers.get('content-type') || '';
    const body = type.startsWith('multipart/') ? await request.formData() : type === 'application/json' ? await request.json() : null;
    providerRequests.push({ path: req.url, auth: req.headers.authorization, body });
    const endpoint = req.url.replace(/^\/video-api/, '');
    if (endpoint === '/image-file') {
      res.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
    } else if (endpoint === '/v1/videos/provider-id/content') {
      res.writeHead(200, { 'Content-Type': 'video/mp4' }).end(video);
    } else {
      res.setHeader('Content-Type', 'application/json');
      if (endpoint === '/v1/images/edits' && body.get('model') === 'image-alias') {
        res.end(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }));
      } else if (endpoint === '/v1/images/generations') {
        const image = body.prompt === 'image URL' ? { url: `${gateway}/image-file` } : { b64_json: png.toString('base64') };
        res.end(JSON.stringify({ data: [image] }));
      } else if (endpoint === '/v1/models' || endpoint === '/other/v1/models') {
        if (req.headers.authorization === 'Bearer rejected-key') return res.writeHead(401).end('{}');
        const ids = req.url.startsWith('/video-api/') ? ['video-alias', 'animation-alias'] : ['image-alias', 'image-alias'];
        res.end(JSON.stringify({ data: ids.map((id) => ({ id })) }));
      } else if (endpoint === '/v1/videos') {
        res.end(JSON.stringify({ id: 'provider-id', status: 'queued' }));
      } else if (endpoint === '/v1/videos/provider-id') {
        res.end(JSON.stringify({ id: 'provider-id', status: 'completed', progress: 100 }));
      } else {
        res.writeHead(404).end('{}');
      }
    }
  });

  const app = express();
  app.use(express.json());
  app.use('/api', settingsRouter, mediaGenerationRouter, editChatRouter);
  app.use((error, _req, res, _next) => res.status(error.status || 500).json(error.toJSON?.() || { error: { message: error.message } }));
  const api = `${await listen(t, app)}/api`;
  const settingsUrl = `${api}/settings/media-generation`;
  const videoSettingsUrl = `${api}/settings/video-generation`;
  const mediaUrl = `${api}/media-generation`;
  const models = { imageModel: 'image-alias', videoModel: 'video-alias', animationModel: 'animation-alias' };

  const [saved] = await Promise.all([
    post(settingsUrl, { url: `${gateway}/v1/`, apiKey: 'media-only-key', ...models }),
    saveStoredKeys({ llmGatewayUrl: `${gateway}/v1`, llmGatewayKey: 'translation-only-key', llmGatewayModels: ['translator'] }),
  ]);
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { url: `${gateway}/v1`, hasKey: true, ...models });
  assert.deepEqual(await (await fetch(settingsUrl)).json(), { url: `${gateway}/v1`, hasKey: true, ...models });
  assert.equal(config.llmGateway.apiKey, 'translation-only-key');
  assert.equal(providerRequests.length, 0, 'saving settings does not submit a paid job');

  const imageCheck = await post(`${settingsUrl}/test`, { url: `${gateway}/v1/`, imageModel: 'image-alias' });
  assert.equal(imageCheck.status, 200);
  const { latencyMs: imageLatency, ...imageCatalog } = await imageCheck.json();
  assert.ok(Number.isFinite(imageLatency) && imageLatency >= 0);
  assert.deepEqual(imageCatalog, { models: ['image-alias'], modelsFound: 1, imageModelListed: true });
  assert.equal(providerRequests.at(-1).auth, 'Bearer media-only-key');
  const otherImageServer = await post(`${settingsUrl}/test`, { url: `${gateway}/other/v1` });
  assert.equal(otherImageServer.status, 200);
  assert.equal(providerRequests.at(-1).auth, undefined, 'checking another address does not send the saved image key');
  const rejectedImage = await post(`${settingsUrl}/test`, { url: `${gateway}/v1`, apiKey: 'rejected-key' });
  assert.equal(rejectedImage.status, 401);
  assert.equal(providerRequests.at(-1).auth, 'Bearer rejected-key');
  assert.equal(config.mediaGeneration.apiKey, 'media-only-key', 'checking an entered image key does not persist it');
  assert.ok(providerRequests.every(({ path }) => path.endsWith('/models')), 'checking settings only reads the model list');

  assert.equal(config.videoGeneration.apiKey, 'media-only-key', 'legacy video workloads keep the media key until a video gateway is saved');
  const videoDraft = { url: `${gateway}/video-api/v1/videos/`, videoModel: models.videoModel, animationModel: models.animationModel };
  const checked = await post(`${videoSettingsUrl}/test`, { ...videoDraft, apiKey: 'video-only-key' });
  const { latencyMs: videoLatency, ...videoCatalog } = await checked.json();
  assert.ok(Number.isFinite(videoLatency) && videoLatency >= 0);
  assert.deepEqual(videoCatalog, {
    models: ['video-alias', 'animation-alias'], modelsFound: 2, videoModelListed: true, animationModelListed: true,
  });
  assert.equal(providerRequests.at(-1).path, '/video-api/v1/models');
  assert.equal(providerRequests.at(-1).auth, 'Bearer video-only-key');
  assert.equal(config.videoGeneration.apiKey, 'media-only-key', 'testing does not persist credentials');

  const videoSaved = await post(videoSettingsUrl, { ...videoDraft, apiKey: 'video-only-key' });
  assert.deepEqual(await videoSaved.json(), { url: `${gateway}/video-api/v1`, hasKey: true, videoModel: models.videoModel, animationModel: models.animationModel });
  const checkWithSavedKey = await post(`${videoSettingsUrl}/test`, { ...videoDraft, animationModel: 'missing-model' });
  assert.equal(checkWithSavedKey.status, 200);
  assert.equal((await checkWithSavedKey.json()).animationModelListed, false);
  assert.equal(providerRequests.at(-1).auth, 'Bearer video-only-key');

  for (const prompt of ['image bytes', 'image URL']) {
    const image = await post(`${mediaUrl}/image`, { prompt });
    if (!image.ok) assert.fail(`Image request failed (${image.status}): ${await image.text()}`);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  }
  assert.equal(providerRequests.find((request) => request.path === '/image-file').auth, undefined);
  const imageRequest = providerRequests.find((item) => item.path === '/v1/images/generations');
  assert.equal(imageRequest.body.model, 'image-alias');
  assert.equal(imageRequest.auth, 'Bearer media-only-key');

  await t.test('an image can be generated directly as a silent timeline clip', async (t) => {
    const before = providerRequests.length;
    const invalid = await post(`${mediaUrl}/image`, { prompt: 'invalid duration', clipSeconds: 31 });
    assert.equal(invalid.status, 400);
    assert.equal(providerRequests.length, before);
    const { ffmpegBinary } = await import('../lib/media.js');
    const binary = await ffmpegBinary();
    if (!binary) return t.skip('ffmpeg is unavailable');

    const clip = await post(`${mediaUrl}/image`, { prompt: 'image bytes', clipSeconds: 2.5 });
    if (!clip.ok) assert.fail(`Timeline image failed (${clip.status}): ${await clip.text()}`);
    assert.equal(clip.headers.get('content-type'), 'video/mp4');
    const result = spawnSync(binary, ['-hide_banner', '-i', 'pipe:0', '-f', 'null', '-'], {
      input: Buffer.from(await clip.arrayBuffer()), encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /Duration: 00:00:02\.50/);
    assert.match(result.stderr, /Video: h264/);
    assert.doesNotMatch(result.stderr, /Audio:/);

    const reel = await post(`${mediaUrl}/image`, { prompt: 'image bytes', clipSeconds: 1, width: 360, height: 640 });
    if (!reel.ok) assert.fail(`Timeline image in a reel's shape failed (${reel.status}): ${await reel.text()}`);
    const probe = spawnSync(binary, ['-hide_banner', '-i', 'pipe:0', '-f', 'null', '-'], {
      input: Buffer.from(await reel.arrayBuffer()), encoding: 'utf8',
    });
    assert.match(probe.stderr, /360x640/, 'cropped to fill the timeline picture');
  });

  await t.test('Chat makes a picture, and changes one by sending it', async () => {
    const chat = `${api}/edit-chat/picture`;
    const made = await post(chat, { prompt: 'image bytes', aspect: 16 / 9 });
    assert.equal(made.status, 200);
    assert.deepEqual(Buffer.from(await made.arrayBuffer()), png);
    assert.equal(providerRequests.at(-1).path, '/v1/images/generations');
    assert.match(providerRequests.at(-1).body.prompt, /16:9/);

    const picture = png.toString('base64');
    const changed = await post(chat, { prompt: 'make it night', aspect: 1, picture, reference: picture, marked: '40% to 60% across' });
    assert.equal(changed.status, 200, await changed.clone().text());
    const sent = providerRequests.at(-1);
    assert.equal(sent.path, '/v1/images/edits');
    assert.equal(sent.auth, 'Bearer media-only-key');
    assert.equal(sent.body.getAll('image').length, 2);
    assert.deepEqual(Buffer.from(await sent.body.getAll('image')[0].arrayBuffer()), png);
    assert.match(sent.body.get('prompt'), /40% to 60% across[^]*make it night$/);

    const before = providerRequests.length;
    assert.equal((await post(chat, { prompt: 'x', aspect: 1, picture: Buffer.alloc(60).toString('base64') })).status, 400, 'not a picture');
    assert.equal(providerRequests.length, before);
    const cannot = await post(chat, { prompt: 'x', aspect: 1, picture, model: 'text-only' });
    assert.equal(cannot.status, 400);
    assert.match((await cannot.json()).error.message, /cannot change pictures with text-only/);
    assert.equal(providerRequests.length, before + 1, 'asked once, never paid for twice');
  });

  const videoResponse = await post(`${mediaUrl}/video`, { kind: 'video', prompt: 'move the camera' });
  assert.equal(videoResponse.status, 202);
  const videoJob = await videoResponse.json();
  assert.equal(videoJob.status, 'queued');
  assert.notEqual(videoJob.id, 'provider-id');
  assert.equal(providerRequests.at(-1).path, '/video-api/v1/videos');
  assert.equal(providerRequests.at(-1).auth, 'Bearer video-only-key');
  assert.equal(providerRequests.at(-1).body.model, 'video-alias');

  const animation = await post(`${mediaUrl}/video`, { kind: 'animation', prompt: 'animate', reference: png.toString('base64') });
  assert.equal(animation.status, 202);
  const form = providerRequests.at(-1).body;
  assert.equal(form.get('model'), 'animation-alias');
  assert.deepEqual(Buffer.from(await form.get('input_reference').arrayBuffer()), png);

  const updated = await post(settingsUrl, { url: `${gateway}/v1`, apiKey: 'new-media-key', imageModel: models.imageModel });
  assert.equal(updated.status, 200);
  assert.equal(config.videoGeneration.apiKey, 'video-only-key');
  assert.equal(config.videoGeneration.videoModel, models.videoModel);
  const videoUpdated = await post(videoSettingsUrl, { ...videoDraft, apiKey: 'new-video-key' });
  assert.equal(videoUpdated.status, 200);
  const status = await fetch(`${mediaUrl}/video/${videoJob.id}`);
  assert.deepEqual(await status.json(), { ...videoJob, status: 'completed', progress: 100 });
  const content = await fetch(`${mediaUrl}/video/${videoJob.id}/content`);
  assert.equal(content.headers.get('content-type'), 'video/mp4');
  assert.deepEqual(Buffer.from(await content.arrayBuffer()), video);
  for (const request of providerRequests.filter((item) => item.path.startsWith('/video-api/v1/videos'))) {
    assert.equal(request.auth, 'Bearer video-only-key', 'a queued job keeps its initial gateway credentials');
  }
  assert.equal(config.mediaGeneration.apiKey, 'new-media-key');
  assert.equal(config.videoGeneration.apiKey, 'new-video-key');
  assert.equal(config.llmGateway.apiKey, 'translation-only-key');
  assert.deepEqual(config.llmGateway.models, ['translator']);

  const changedServer = await post(videoSettingsUrl, { ...videoDraft, url: `${gateway}/other/v1` });
  assert.equal((await changedServer.json()).hasKey, false, 'changing the video API address does not carry over a saved key');
  assert.equal(config.mediaGeneration.apiKey, 'new-media-key');
  const changedImageServer = await post(settingsUrl, { url: `${gateway}/other/v1`, imageModel: models.imageModel });
  assert.equal((await changedImageServer.json()).hasKey, false, 'changing the image API address does not carry over a saved key');
  assert.equal(config.llmGateway.apiKey, 'translation-only-key');
});
