import { GoogleGenAI } from '@google/genai';
import { config, resolveKey } from '../../env.js';
import { ApiError, missingKey } from '../../errors.js';
import { logger } from '../../logger.js';

export const PROVIDER_LABEL = 'Gemini';

export const hasGeminiKey = () => Boolean(config.gemini.apiKey);

/**
 * Builds a client for the Gemini API.
 *
 * This talks to the public `generativelanguage` endpoint directly — there is no
 * AI Studio project, workspace or platform binding involved. A base URL set in
 * the settings screen points the same API shape at a proxy or regional host
 * instead; `overrideBaseUrl` is for checking a candidate one before it is saved.
 */
export const geminiClient = (overrideKey, overrideBaseUrl) => {
  const apiKey = resolveKey(config.gemini.apiKey, overrideKey);
  if (!apiKey) throw missingKey('gemini');

  const baseUrl = String(overrideBaseUrl ?? config.gemini.baseUrl ?? '').trim().replace(/\/+$/, '');
  return new GoogleGenAI({ apiKey, ...(baseUrl ? { httpOptions: { baseUrl } } : {}) });
};

/**
 * A pasted Vertex AI credential: a whole service-account JSON (an "account")
 * or else a Vertex API key. Throws a plain sentence when the JSON is not one.
 */
export const parseVertexCredential = (raw) => {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (!text.startsWith('{')) return { kind: 'key', apiKey: text };
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError('The Vertex credential looks like JSON but is not complete. Paste the whole service-account file.', { status: 400, code: 'bad_setting', provider: 'vertex' });
  }
  if (!json?.client_email || !json?.private_key) {
    throw new ApiError('This JSON is not a service-account key: it has no client_email or private_key.', { status: 400, code: 'bad_setting', provider: 'vertex' });
  }
  return { kind: 'account', credentials: { client_email: json.client_email, private_key: json.private_key }, project: String(json.project_id || '') };
};

/**
 * A client for Gemini on Vertex AI. A key talks to Vertex's global endpoint
 * (no project needed); a service account signs in and uses its project in
 * `location`. Overrides are for checking what is typed before it is saved.
 */
export const vertexClient = ({ credential, project, location } = {}) => {
  const parsed = parseVertexCredential(credential ?? config.vertex.credential);
  if (!parsed) throw missingKey('vertex');
  if (parsed.kind === 'key') return new GoogleGenAI({ vertexai: true, apiKey: parsed.apiKey });
  const proj = String(project ?? config.vertex.project ?? '').trim() || parsed.project;
  if (!proj) throw new ApiError('Vertex AI needs a project: set one in API settings.', { status: 400, code: 'bad_setting', provider: 'vertex' });
  return new GoogleGenAI({
    vertexai: true,
    project: proj,
    location: String(location ?? config.vertex.location ?? '').trim() || 'global',
    googleAuthOptions: { credentials: parsed.credentials, scopes: ['https://www.googleapis.com/auth/cloud-platform'] },
  });
};

/** A model name as Vertex takes it: a gateway's "vertex_ai/" or a "models/" in front is dropped. */
const vertexModel = (model) => String(model || '').replace(/^(vertex_ai|google|models)\//, '');

/**
 * Gemini models that think in levels (Gemini 3 and later) take `thinkingLevel`;
 * an earlier one rejects it, so it is only sent to these.
 */
export const thinksInLevels = (model) => {
  const major = /gemini-(\d+)/i.exec(String(model || ''));
  return Boolean(major) && Number(major[1]) >= 3;
};

/** Models that refused a thinking level, so later calls leave it out. */
const refusesThinking = new Set();

const RETRYABLE = /(429|RESOURCE_EXHAUSTED|500|503|INTERNAL|UNAVAILABLE|deadline|ETIMEDOUT|fetch failed)/i;
const FATAL_KEY = /(401|403|PERMISSION_DENIED|API key not valid|API_KEY_INVALID)/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Pulls the human-readable sentence out of a Gemini error.
 *
 * The SDK stringifies the whole error envelope, which is several hundred
 * characters of nested JSON — useless in a dialog box.
 */
const readableGeminiError = (message) => {
  const raw = String(message || '').trim();

  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      const detail = parsed?.error?.message || parsed?.message;
      if (detail) return String(detail);
    } catch {
      // Not parseable — fall through to the trimmed raw text.
    }
  }

  return raw.length > 240 ? `${raw.slice(0, 240)}...` : raw;
};

/**
 * Runs generateContent against each candidate model until one succeeds.
 *
 * A model that is missing or gated for the key falls through to the next
 * candidate; an invalid key stops immediately rather than retrying four times.
 */
export const generateContent = async (
  { contents, generationConfig = {}, effort, models, apiKey, baseUrl, retriesPerModel = 1, vertex = false, vertexOverride } = {}
) => {
  const client = vertex ? vertexClient(vertexOverride) : geminiClient(apiKey, baseUrl);
  const label = vertex ? 'Vertex AI' : 'Gemini';
  // Models named for the gateway (not Gemini) are not Vertex's: then the saved Vertex ones.
  const asked = vertex ? (models || []).map(vertexModel).filter((m) => /gemini/i.test(m)) : [];
  const candidates = vertex ? (asked.length ? asked : config.vertex.models.map(vertexModel)) : models?.length ? models : config.gemini.translationModels;
  let lastError = null;

  for (const model of candidates) {
    for (let attempt = 0; attempt <= retriesPerModel; attempt += 1) {
      try {
        const thinking = effort && thinksInLevels(model) && !refusesThinking.has(model);
        const response = await client.models.generateContent({
          model,
          contents,
          config: thinking ? { ...generationConfig, thinkingConfig: { thinkingLevel: effort } } : generationConfig,
        });
        return { response, modelUsed: model };
      } catch (err) {
        const message = err?.message || String(err);
        lastError = err;

        if (FATAL_KEY.test(message)) {
          const said = readableGeminiError(message);
          const hint = vertex && /API keys are not supported/i.test(said) ? ' This is not a Vertex AI key. Paste a Vertex key (Vertex AI → API keys) or the whole service-account JSON.' : '';
          throw new ApiError(`${label} rejected this ${vertex ? 'credential' : 'API key'}: ${said}${hint}`, {
            status: 401,
            code: 'invalid_api_key',
            provider: vertex ? 'vertex' : 'gemini',
          });
        }

        // A model that does not take this thinking level is asked again without one.
        if (effort && thinksInLevels(model) && !refusesThinking.has(model) && /thinking/i.test(message)) {
          logger.warn(`Gemini model ${model} refused thinking level "${effort}"; asking without it from now on.`);
          refusesThinking.add(model);
          attempt -= 1;
          continue;
        }

        if (RETRYABLE.test(message) && attempt < retriesPerModel) {
          const delay = 1200 * 2 ** attempt;
          logger.warn(`Gemini model ${model} attempt ${attempt + 1} failed; retrying in ${delay}ms`);
          await sleep(delay);
          continue;
        }

        logger.warn(`Gemini model ${model} unavailable (${message.slice(0, 160)}); trying next candidate`);
        break;
      }
    }
  }

  const message = readableGeminiError(lastError?.message || 'unknown error');

  if (/429|RESOURCE_EXHAUSTED|quota/i.test(message)) {
    throw new ApiError(
      `Gemini quota exhausted: ${message} Wait for your quota to reset, or lower ` +
        'TRANSLATION_BATCH_SIZE to send fewer requests.',
      { status: 429, code: 'rate_limited', provider: 'gemini', retryable: true }
    );
  }

  throw new ApiError(
    `All ${label} models failed (${candidates.join(', ')}). Last error: ${message}`,
    { status: 502, code: 'provider_unavailable', provider: vertex ? 'vertex' : 'gemini', retryable: true }
  );
};

/**
 * The first complete JSON object or array in `text`, or null. A model now and
 * then sends the answer followed by something more: a second array (the key
 * terms on their own) or a stray "]}". Reading up to where the first value
 * closes keeps the answer instead of dropping the whole batch.
 */
export const firstJsonValue = (text) => {
  const start = text.search(/[[{]/);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
};

/** Parses a JSON response, tolerating markdown fences the model sometimes adds. */
export const parseJsonResponse = (text, context = 'Gemini') => {
  const raw = String(text || '').trim();
  if (!raw) throw new ApiError(`${context} returned an empty response.`, { status: 502, provider: 'gemini' });

  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        // fall through
      }
    }
    const first = firstJsonValue(cleaned);
    if (first !== null) return first;
    throw new ApiError(`${context} returned malformed JSON.`, {
      status: 502,
      code: 'bad_model_output',
      provider: 'gemini',
      retryable: true,
      details: cleaned.slice(0, 400),
    });
  }
};
