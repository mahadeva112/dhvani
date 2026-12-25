import { ApiError, badRequest } from '../errors.js';
import { requestWithRetry } from '../lib/http.js';
import { isLocalGateway } from './llmGateway/url.js';

const provider = 'Media gateway';

export const mediaGatewayUrl = (value) => {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw badRequest('Enter the media gateway API address, including http:// or https:// and its API path.');
  }
  if (url.protocol === 'http:' && !isLocalGateway(url.href)) {
    throw badRequest('Use an HTTPS address for a remote media gateway.');
  }
  return url.href.replace(/\/+$/, '');
};

export const videoGatewayUrl = (value) => {
  const url = new URL(mediaGatewayUrl(value));
  url.pathname = url.pathname.replace(/\/videos$/i, '');
  return url.href.replace(/\/+$/, '');
};

const invalidReply = (message) => new ApiError(message, { status: 502, code: 'media_gateway_response', provider });
const redactKey = (message, key) => key ? message.replaceAll(key, '[redacted]') : message;

const ask = async (gateway, endpoint, init = {}, timeoutMs = 30_000, signal) => {
  const headers = new Headers(init.headers);
  if (gateway.apiKey) {
    if (!/^[\x21-\x7e]+$/.test(gateway.apiKey)) throw badRequest('Enter a valid bearer token for the media gateway.');
    headers.set('Authorization', `Bearer ${gateway.apiKey}`);
  }
  try {
    return await requestWithRetry(`${gateway.url}${endpoint}`, { redirect: 'error', ...init, headers }, {
      provider,
      retries: 0,
      timeoutMs,
      signal,
    });
  } catch (error) {
    if (!(error instanceof ApiError) || !gateway.apiKey) throw error;
    throw new ApiError(redactKey(error.message, gateway.apiKey), {
      status: error.status, code: error.code, provider, retryable: error.retryable, upstreamStatus: error.upstreamStatus,
    });
  }
};

const readJson = (response) => response.json().catch(() => {
  throw invalidReply('The media gateway returned an invalid JSON response. Check its API address and endpoint support.');
});

export const checkMediaGatewayModels = async (gateway) => {
  const started = performance.now();
  const result = await readJson(await ask(gateway, '/models', {}, 15_000));
  if (!Array.isArray(result?.data)) throw invalidReply('The gateway did not return a model list.');
  const models = [...new Set(result.data.map((model) => model?.id).filter((id) => typeof id === 'string' && id))];
  return { models, modelsFound: models.length, latencyMs: Math.round(performance.now() - started) };
};

const jsonPost = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const imageMime = (bytes) => {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
};

/** The picture in an images reply: its bytes, or fetched from the address it gives. */
const readImage = async (gateway, result, signal) => {
  const image = result?.data?.[0];
  if (typeof image?.b64_json === 'string') {
    const bytes = Buffer.from(image.b64_json, 'base64');
    const type = imageMime(bytes);
    if (type) return { bytes, type };
  }
  if (typeof image?.url === 'string' && URL.canParse(image.url)) {
    const url = new URL(image.url);
    // The gateway supplies the asset URL. Fetch it without the API key, even on the same host.
    const localAsset = url.protocol === 'http:' && url.origin === new URL(gateway.url).origin;
    if ((url.protocol === 'https:' || localAsset) && !url.username && !url.password) {
      const response = await requestWithRetry(url, { redirect: 'error' }, { provider, retries: 0, timeoutMs: 30_000, signal });
      const bytes = Buffer.from(await response.arrayBuffer());
      const type = imageMime(bytes);
      if (type) return { bytes, type };
    }
  }
  throw invalidReply('The media gateway did not return a PNG, JPEG, or WebP image.');
};

export const generateGatewayImage = async (gateway, model, prompt, signal) =>
  readImage(gateway, await readJson(await ask(gateway, '/images/generations', jsonPost({ model, prompt, n: 1 }), 300_000, signal)), signal);

/**
 * Pictures given to the model with what to change: the first is the one
 * changed, any others are to go by. OpenAI's way of asking (/images/edits),
 * which LiteLLM also has for Gemini's picture models. Each is sent as
 * `image`, as LiteLLM reads several.
 */
export const editGatewayImage = async (gateway, model, prompt, pictures, signal) => {
  const body = new FormData();
  body.set('model', model);
  body.set('prompt', prompt);
  body.set('n', '1');
  pictures.forEach(({ bytes, type }, n) => body.append('image', new Blob([bytes], { type }), `picture-${n + 1}.${type.split('/')[1]}`));
  let response;
  try {
    response = await ask(gateway, '/images/edits', { method: 'POST', body }, 300_000, signal);
  } catch (error) {
    // The gateway, or this model on it, has no way to change a picture: said plainly, not as a broken address.
    if (error instanceof ApiError && [404, 405, 501].includes(error.upstreamStatus ?? error.status)) {
      throw new ApiError(`This gateway cannot change pictures with ${model}. Pick another picture model under the chat box. ${error.message}`, { status: 400, code: 'image_edit_unsupported', provider, upstreamStatus: error.upstreamStatus });
    }
    throw error;
  }
  return readImage(gateway, await readJson(response), signal);
};

const parseVideo = (result, apiKey) => {
  const { id, status, progress } = result || {};
  if (!['queued', 'in_progress', 'completed', 'failed'].includes(status)) {
    throw invalidReply('The media gateway returned an unknown video job status.');
  }
  return {
    id,
    status,
    progress: Number.isFinite(progress) ? Math.max(0, Math.min(100, progress)) : null,
    ...(status === 'failed' && { error: typeof result.error?.message === 'string' ? redactKey(result.error.message, apiKey).slice(0, 500) : 'Video generation failed.' }),
  };
};

export const createGatewayVideo = async (gateway, model, prompt, reference) => {
  let init = jsonPost({ model, prompt });
  if (reference) {
    const body = new FormData();
    body.set('model', model);
    body.set('prompt', prompt);
    body.set('input_reference', new Blob([reference.bytes], { type: reference.type }), `reference.${reference.type.split('/')[1]}`);
    init = { method: 'POST', body };
  }
  const result = parseVideo(await readJson(await ask(gateway, '/videos', init, 90_000)), gateway.apiKey);
  if (typeof result.id !== 'string' || !result.id.trim() || result.id.length > 2048 || ['.', '..'].includes(result.id)) {
    throw invalidReply('The media gateway did not return a valid video job ID.');
  }
  return { ...result, id: encodeURIComponent(result.id) };
};

export const getGatewayVideo = async (gateway, id) => parseVideo(await readJson(await ask(gateway, `/videos/${id}`)), gateway.apiKey);

export const downloadGatewayVideo = async (gateway, id) => {
  const response = await ask(gateway, `/videos/${id}/content`, { redirect: 'follow' }, 90_000);
  const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.body || !['video/mp4', 'video/webm', 'application/octet-stream'].includes(type)) {
    await response.body?.cancel();
    throw invalidReply('The media gateway did not return an MP4 or WebM video.');
  }
  return { body: response.body, type: type === 'application/octet-stream' ? 'video/mp4' : type };
};
