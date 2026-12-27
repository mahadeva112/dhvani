/**
 * Single entry point for every backend call.
 *
 * The browser never talks to ElevenLabs or Gemini directly any more — API keys
 * live only in the backend, saved from the settings screen or seeded from its
 * environment. A key typed into a per-job field is forwarded as an explicit
 * per-request override header and is never required for the app to work.
 */

export const API_BASE = '/api';

/** Placeholder shown in the UI when the backend holds the key. */
export const SERVER_MANAGED_KEY = '__server_managed_key__';

export const isServerManagedKey = (key?: string | null): boolean =>
  !key || key === SERVER_MANAGED_KEY;

export class DhvaniApiError extends Error {
  code: string;
  status: number;
  provider: string | null;
  retryable: boolean;
  details: unknown;

  constructor(
    message: string,
    options: { code?: string; status?: number; provider?: string | null; retryable?: boolean; details?: unknown } = {}
  ) {
    super(message);
    this.name = 'DhvaniApiError';
    this.code = options.code || 'unknown_error';
    this.status = options.status ?? 0;
    this.provider = options.provider ?? null;
    this.retryable = Boolean(options.retryable);
    this.details = options.details ?? null;
  }
}

/** Builds the optional per-request key override headers. */
/** Which project the work is about, for the memory (services/memory.ts): sent with every request. */
let memoryHeader = '';
export const setMemoryHeader = (value: string) => {
  memoryHeader = value;
};

const keyHeaders = (keys?: { elevenLabsKey?: string; geminiKey?: string }): Record<string, string> => {
  const headers: Record<string, string> = {};
  if (keys?.elevenLabsKey && !isServerManagedKey(keys.elevenLabsKey)) {
    headers['x-elevenlabs-key'] = keys.elevenLabsKey.trim();
  }
  if (keys?.geminiKey && !isServerManagedKey(keys.geminiKey)) {
    headers['x-gemini-key'] = keys.geminiKey.trim();
  }
  if (memoryHeader) headers['x-dhvani-memory'] = memoryHeader;
  return headers;
};

const toApiError = async (response: Response): Promise<DhvaniApiError> => {
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    // Non-JSON error body (proxy timeout, crash page) — fall through.
  }

  const error = payload?.error;
  if (error?.message) {
    return new DhvaniApiError(error.message, {
      code: error.code,
      status: response.status,
      provider: error.provider,
      retryable: error.retryable,
      details: error.details,
    });
  }

  if (response.status === 502 || response.status === 504) {
    return new DhvaniApiError(
      'The local Dhvani backend is not responding. Make sure it is running (npm run dev) and try again.',
      { code: 'backend_unreachable', status: response.status }
    );
  }

  return new DhvaniApiError(`Request failed with status ${response.status}.`, {
    code: 'http_error',
    status: response.status,
  });
};

/** How long a request waits for the backend to come back: the watchdog restarts a stopped one in seconds. */
const BACKEND_RETURN_MS = 90_000;
const BACKEND_PROBE_MS = 1_500;
/** Restarts one request is sent again through before it gives up. */
const MAX_RESENDS = 2;

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });

/**
 * Waits for the backend after a request to it failed. True once a backend
 * that started after `sentAt` answers: the request died with the old one and
 * can be sent again. False when the backend that answers was up all along
 * (the failure was something else) or none answers in time.
 */
const backendRestartedSince = async (sentAt: number, signal?: AbortSignal): Promise<boolean> => {
  const deadline = Date.now() + BACKEND_RETURN_MS;
  let wentDown = false;
  while (!signal?.aborted && Date.now() < deadline) {
    try {
      const response = await fetch(`${API_BASE}/health`, { signal });
      if (response.ok) {
        const startedAt = Number((await response.json())?.startedAt) || 0;
        // An older backend doesn't say when it started: having seen it gone has to do.
        return startedAt ? startedAt >= sentAt : wentDown;
      }
    } catch {
      // Nothing answers yet.
    }
    wentDown = true;
    await sleep(BACKEND_PROBE_MS, signal);
  }
  return false;
};

/** The engine's report on the drive the app keeps its data on (GET /api/health → disk). */
export interface DiskSpace {
  freeBytes: number;
  totalBytes: number;
  drive: string;
  low: boolean;
}

const GB = 1024 ** 3;

/** "This computer's drive (C:) is almost full …", for a request that failed because big audio could not be saved. */
export const diskFullError = (disk: DiskSpace): DhvaniApiError =>
  new DhvaniApiError(
    `This computer's drive${disk.drive && disk.drive !== '/' ? ` (${disk.drive})` : ''} is almost full ` +
      `(${(disk.freeBytes / GB).toFixed(1)} GB free), so Dhvani could not save the audio.`,
    { code: 'disk_full', details: disk }
  );

/**
 * The drive's free space when it is almost full, else null. A big WAV the
 * page downloads fails at once with "Failed to fetch" when Chromium cannot
 * write it to disk, while the engine is fine; this tells the two apart.
 */
export const lowDiskSpace = async (signal?: AbortSignal): Promise<DiskSpace | null> => {
  try {
    const response = await fetch(`${API_BASE}/health`, { signal });
    if (!response.ok) return null;
    const disk = (await response.json())?.disk as DiskSpace | null | undefined;
    return disk && disk.low && Number.isFinite(disk.freeBytes) ? disk : null;
  } catch {
    return null;
  }
};

/**
 * Writes one line into backend.log (and so into a problem report): a request
 * the page sent that failed leaves no trace there otherwise. Never throws.
 */
export const logToBackend = (message: string): void => {
  try {
    void fetch(`${API_BASE}/client-log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.slice(0, 500) }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Nothing to log to.
  }
};

// The computer losing its network (Wi-Fi, VPN) can cut a long request to the engine too.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('offline', () => logToBackend('The computer went offline.'));
  window.addEventListener('online', () => logToBackend('The computer is online again.'));
}

/**
 * Runs a request, and when the backend stops halfway (a crash, or the
 * watchdog ending a hung one) waits for it to come back and sends the request
 * again, so a dub or a sync carries on instead of failing.
 */
const withNetworkGuard = async <T>(
  action: () => Promise<T>,
  {
    signal,
    retry = true,
    label = 'A request',
    download = false,
  }: {
    signal?: AbortSignal;
    retry?: boolean;
    label?: string;
    /**
     * The answer is audio the page keeps as a Blob. Only such a request is
     * reported as a full drive: JSON requests keep backend_unreachable, which
     * Sync and translation recovery wait on.
     */
    download?: boolean;
  } = {}
): Promise<T> => {
  for (let resends = 0; ; resends += 1) {
    const sentAt = Date.now();
    let failure: DhvaniApiError;
    let cause = 'network error';
    try {
      return await action();
    } catch (err: any) {
      if (err instanceof DhvaniApiError && err.code !== 'backend_unreachable') throw err;
      cause = err?.message || cause;
      failure =
        err instanceof DhvaniApiError
          ? err
          : new DhvaniApiError(
              `Could not reach the local Dhvani backend: ${err?.message || 'network error'}. ` +
                'Check that the server is running on the configured port.',
              { code: 'backend_unreachable' }
            );
    }
    if (!retry || signal?.aborted || resends >= MAX_RESENDS) throw failure;
    const seconds = Math.round((Date.now() - sentAt) / 1000);
    if (!(await backendRestartedSince(sentAt, signal)) || signal?.aborted) {
      if (signal?.aborted) throw failure;
      const disk = download ? await lowDiskSpace(signal) : null;
      logToBackend(
        `${label} lost its connection after ${seconds} s (${cause}) while the engine was still running` +
          (disk ? `; the drive ${disk.drive} is almost full (${(disk.freeBytes / GB).toFixed(1)} GB free).` : '.')
      );
      throw disk ? diskFullError(disk) : failure;
    }
    logToBackend(`${label} lost its connection after ${seconds} s (${cause}); the engine had restarted, so it was sent again.`);
    console.info('The Dhvani backend restarted; sending the request again.');
  }
};

export interface RequestOptions {
  keys?: { elevenLabsKey?: string; geminiKey?: string };
  signal?: AbortSignal;
  /** Send the request again after a backend restart (default). Off for polls that are sent again anyway. */
  retry?: boolean;
}

/** JSON request returning parsed JSON. */
export const apiJson = async <T = any>(
  path: string,
  { method = 'POST', body, keys, signal, retry }: RequestOptions & { method?: string; body?: unknown } = {}
): Promise<T> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...keyHeaders(keys),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal,
    });

    if (!response.ok) throw await toApiError(response);
    return response.json() as Promise<T>;
  }, { signal, retry, label: `${method} ${API_BASE}${path}` });

/** GET helper. */
export const apiGet = <T = any>(path: string, options: RequestOptions = {}): Promise<T> =>
  apiJson<T>(path, { ...options, method: 'GET' });

/** Multipart POST returning parsed JSON. */
export const apiUpload = async <T = any>(
  path: string,
  formData: FormData,
  { keys, signal, retry }: RequestOptions = {}
): Promise<T> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: keyHeaders(keys),
      body: formData,
      signal,
    });

    if (!response.ok) throw await toApiError(response);
    return response.json() as Promise<T>;
  }, { signal, retry, label: `POST ${API_BASE}${path}` });

/** POST returning binary data as a Blob. */
export const apiBlob = async (
  path: string,
  body: unknown,
  { keys, signal, retry, onHeaders }: RequestOptions & { onHeaders?: (headers: Headers) => void } = {}
): Promise<Blob> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...keyHeaders(keys) },
      body: JSON.stringify(body),
      signal,
    });

    if (!response.ok) throw await toApiError(response);
    onHeaders?.(response.headers);
    return response.blob();
  }, { signal, retry, download: true, label: `POST ${API_BASE}${path}` });

export const apiAudio = apiBlob;

/** POST of a file returning binary audio as a Blob. */
export const apiPostBlobAudio = async (path: string, blob: Blob, { keys, signal, retry }: RequestOptions = {}): Promise<Blob> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'application/octet-stream', ...keyHeaders(keys) },
      body: blob,
      signal,
    });

    if (!response.ok) throw await toApiError(response);
    return response.blob();
  }, { signal, retry, download: true, label: `POST ${API_BASE}${path}` });

/** GET returning binary data as a Blob. */
export const apiGetBlob = async (path: string, { keys, signal, retry }: RequestOptions = {}): Promise<Blob> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, { headers: keyHeaders(keys), signal });

    if (!response.ok) throw await toApiError(response);
    return response.blob();
  }, { signal, retry, download: true, label: `GET ${API_BASE}${path}` });

export const apiGetAudio = apiGetBlob;

/**
 * PUT of one file as the raw body, returning parsed JSON, with `onProgress`
 * hearing the bytes sent as they go (fetch cannot tell an upload's progress,
 * so this one is an XMLHttpRequest). For a big video going to the server.
 */
export const apiPutBlobWithProgress = async <T = any>(
  path: string,
  blob: Blob,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (sent: number, total: number) => void } = {}
): Promise<T> =>
  withNetworkGuard(
    () =>
      new Promise<T>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', `${API_BASE}${path}`);
        xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
        xhr.upload.onprogress = (event) => onProgress?.(event.loaded, event.lengthComputable ? event.total : blob.size);
        xhr.onload = () => {
          const response = new Response(xhr.responseText, { status: xhr.status, headers: { 'Content-Type': 'application/json' } });
          if (xhr.status >= 200 && xhr.status < 300) response.json().then(resolve, reject);
          else toApiError(response).then(reject, reject);
        };
        // Like fetch: a network failure is a TypeError, an abort an AbortError, so the guard treats them the same.
        xhr.onerror = () => reject(new TypeError('Failed to fetch'));
        xhr.onabort = () => reject(new DOMException('The upload was stopped.', 'AbortError'));
        if (signal?.aborted) return xhr.abort();
        signal?.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.send(blob);
      }),
    { signal, label: `PUT ${API_BASE}${path}` }
  );

/** GET whose reply is a stream of JSON lines, each handed to `onLine` as it comes. Resolves when the reply ends. */
export const apiGetLines = async (path: string, onLine: (line: any) => void, { signal }: { signal?: AbortSignal } = {}): Promise<void> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, { signal });
    if (!response.ok) throw await toApiError(response);
    if (!response.body) throw new DhvaniApiError('The reply had no body.', { code: 'no_body' });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += value;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) onLine(JSON.parse(line));
    }
    if (pending.trim()) onLine(JSON.parse(pending));
  }, { signal, retry: false, label: `GET ${API_BASE}${path}` });

/**
 * PUT of one file as the raw body, for a reply that is a stream of JSON
 * lines: each line is handed to `onLine` as it comes. Resolves once the
 * reply ends. No retry: the work it starts is not repeated by itself.
 */
export const apiPutBlobLines = async (
  path: string,
  blob: Blob,
  onLine: (line: any) => void,
  { signal }: { signal?: AbortSignal } = {}
): Promise<void> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      body: blob,
      signal,
    });
    if (!response.ok) throw await toApiError(response);
    if (!response.body) throw new DhvaniApiError('The reply had no body.', { code: 'no_body' });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += value;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) onLine(JSON.parse(line));
    }
    if (pending.trim()) onLine(JSON.parse(pending));
  }, { signal, retry: false, label: `PUT ${API_BASE}${path}` });

/** PUT of one file as the raw body, returning parsed JSON. */
export const apiPutBlob = async <T = any>(path: string, blob: Blob, { keys, signal, retry }: RequestOptions = {}): Promise<T> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': blob.type || 'application/octet-stream', ...keyHeaders(keys) },
      body: blob,
      signal,
    });

    if (!response.ok) throw await toApiError(response);
    return response.json() as Promise<T>;
  }, { signal, retry, label: `PUT ${API_BASE}${path}` });

/** Multipart POST returning binary audio as a Blob. */
export const apiAudioUpload = async (
  path: string,
  formData: FormData,
  { keys, signal, retry, onHeaders }: RequestOptions & { onHeaders?: (headers: Headers) => void } = {}
): Promise<Blob> =>
  withNetworkGuard(async () => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: keyHeaders(keys),
      body: formData,
      signal,
    });

    if (!response.ok) throw await toApiError(response);
    onHeaders?.(response.headers);
    return response.blob();
  }, { signal, retry, label: `POST ${API_BASE}${path}` });

export interface StreamEvent {
  type: 'progress' | 'result' | 'error';
  [key: string]: any;
}

/**
 * Consumes a newline-delimited JSON stream, invoking `onEvent` per line and
 * resolving with the terminal `result` event.
 *
 * Streaming is what lets a ten-minute transcription report real progress rather
 * than sitting on an indeterminate spinner. A dropped stream is not sent again
 * here: only the caller knows whether the work can pick up where it stopped.
 */
export const apiStream = async <T = any>(
  path: string,
  body: FormData | Record<string, unknown>,
  {
    keys,
    signal,
    onEvent,
  }: RequestOptions & { onEvent?: (event: StreamEvent) => void } = {}
): Promise<T> =>
  withNetworkGuard(async () => {
    const isForm = body instanceof FormData;
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...keyHeaders(keys) },
      body: isForm ? body : JSON.stringify(body),
      signal,
    });

    if (!response.ok) throw await toApiError(response);
    if (!response.body) {
      throw new DhvaniApiError('The backend returned an empty response stream.', {
        code: 'empty_stream',
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    let buffer = '';
    let result: T | null = null;
    let streamError: DhvaniApiError | null = null;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;

      let event: StreamEvent;
      try {
        event = JSON.parse(trimmed);
      } catch {
        return; // Ignore a partial or malformed line rather than failing the run.
      }

      if (event.type === 'result') {
        result = event as unknown as T;
      } else if (event.type === 'error') {
        streamError = new DhvaniApiError(event.message || 'The pipeline failed.', {
          code: event.code,
          provider: event.provider,
          retryable: event.retryable,
          details: event.details,
        });
      } else {
        onEvent?.(event);
      }
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(handleLine);
    }

    handleLine(buffer);

    if (streamError) throw streamError;
    if (!result) {
      throw new DhvaniApiError('The pipeline ended without returning a result.', {
        code: 'incomplete_stream',
      });
    }

    return result;
  }, { signal, retry: false });

export type KeyOrigin = 'env' | 'saved' | 'none';

export interface BackendHealth {
  ok: boolean;
  version: string;
  elevenLabsConfigured: boolean;
  geminiConfigured: boolean;
  /** Absent on an older backend. */
  cartesiaConfigured?: boolean;
  keySource: KeyOrigins;
  translation: TranslationSetup;
  ffmpegAvailable: boolean;
  maxUploadMb: number;
  sttModel: string;
  translationModels: string[];
  languages: { name: string; iso: string }[];
}

export interface KeyOrigins {
  elevenLabs: KeyOrigin;
  gemini: KeyOrigin;
  gateway: KeyOrigin;
  /** Absent on an older backend. */
  cartesia?: KeyOrigin;
  /** The optional Cartesia admin key, used only to read credits used. */
  cartesiaAdmin?: KeyOrigin;
  /** A Vertex AI key or service account. Absent on an older backend. */
  vertex?: KeyOrigin;
}

/** Where translation runs, and through which models. */
export interface TranslationSetup {
  mode: 'gateway' | 'google' | 'vertex' | 'none';
  gatewayUrl: string | null;
  gatewayProtocol: 'openai' | 'gemini';
  /** True when a bearer token is stored; a local gateway may legitimately have none. */
  gatewayHasKey: boolean;
  models: string[];
}

/** Where a setting's live value came from. */
export type SettingOrigin = 'saved' | 'env' | 'default';

/** The endpoints and model names in force, and where each one came from. */
export interface ServerSettings {
  values: {
    elevenLabsBaseUrl: string;
    elevenLabsSttModel: string;
    elevenLabsTtsModel: string;
    /** 'flac' (default), 'wav' or 'mp3': how a video's sound is sent to be transcribed. */
    elevenLabsUploadFormat?: string;
    geminiBaseUrl: string;
    geminiTranslationModels: string[];
    geminiTtsModel: string;
    cartesiaBaseUrl?: string;
    cartesiaApiVersion?: string;
    cartesiaTtsModel?: string;
    /** 'low', 'medium', 'high' or 'model'. */
    translationEffort?: string;
    /** Batches a translation sends at once, as a string. */
    translationParallel?: string;
    vertexProject?: string;
    vertexLocation?: string;
    vertexModels?: string[];
  };
  origins: Record<keyof ServerSettings['values'], SettingOrigin>;
}

export interface BackendSettings {
  keys: KeyOrigins;
  /** False when running behind a proxy or with key setup disabled. */
  canSaveKeys: boolean;
  configFile: string | null;
  version: string;
  translation: TranslationSetup;
  /** Absent on an older backend, so callers must tolerate undefined. */
  server?: ServerSettings;
}

export interface SaveKeysResult {
  keys: KeyOrigins;
  validation: {
    elevenLabs: { valid: boolean; tier?: string; charactersRemaining?: number | null; error?: string } | null;
    gemini: { valid: boolean; model?: string; error?: string } | null;
    gateway: { valid: boolean; model?: string; latencyMs?: number; error?: string } | null;
    cartesia?: { valid: boolean; voiceCount?: number | null; error?: string } | null;
    cartesiaAdmin?: { valid: boolean; error?: string } | null;
    vertex?: { valid: boolean; model?: string; error?: string } | null;
  };
  saved: boolean;
  translation: TranslationSetup;
  server?: ServerSettings;
}

export interface GatewayTestResult {
  valid: boolean;
  /** The base URL that actually worked — may differ from what was typed. */
  url?: string;
  protocol?: string;
  model?: string;
  latencyMs?: number;
  error?: string;
  note?: string;
  requiresKey?: boolean;
  availableModels: string[];
  /** The gateway accepted the key, but its own upstream key was refused. */
  upstreamKeyInvalid?: boolean;
  /** Who refused it, such as "Google". */
  upstreamProvider?: string;
  /** What the gateway said, for the technical details. */
  upstreamDetail?: string;
}

export interface DetectionRequest {
  mode?: 'gateway' | 'google' | 'vertex';
  vertex?: { credential?: string; project?: string; location?: string; model?: string };
  elevenLabsApiKey?: string;
  elevenLabsBaseUrl?: string;
  geminiApiKey?: string;
  geminiBaseUrl?: string;
  geminiModel?: string;
  gateway?: { url?: string; apiKey?: string; protocol?: string; model?: string };
  cartesiaApiKey?: string;
  cartesiaBaseUrl?: string;
}

/**
 * Checks every credential at once, reporting each in one vocabulary.
 *
 * Values passed here are checked without being saved, so the panel can report
 * on what is currently being typed rather than only on what is stored.
 */
export const detectCredentials = <T = any>(
  body: DetectionRequest = {},
  signal?: AbortSignal
): Promise<T> => apiJson<T>('/settings/detect', { body, signal });

/**
 * Probes a candidate gateway without saving it.
 *
 * Resolves the base URL (with or without `/v1`), lists the models it exposes,
 * and sends one tiny completion to confirm the chosen model answers.
 */
export const testGatewayConnection = (
  gateway: { url: string; apiKey?: string; protocol?: string; model?: string },
  signal?: AbortSignal
): Promise<GatewayTestResult> =>
  apiJson<GatewayTestResult>('/settings/gateway/test', { body: gateway, signal });

/** Reads where the backend's keys come from and whether the UI may change them. */
export const getBackendSettings = async (): Promise<BackendSettings | null> => {
  try {
    return await apiGet<BackendSettings>('/settings');
  } catch {
    return null;
  }
};

/**
 * Validates and saves API keys to the machine's config file.
 *
 * The backend only accepts this from loopback, so keys can never be set
 * remotely. Keys that fail validation are reported but not saved.
 */
export interface SaveKeysPayload {
  elevenLabsApiKey?: string;
  elevenLabsBaseUrl?: string;
  elevenLabsSttModel?: string;
  elevenLabsTtsModel?: string;
  elevenLabsUploadFormat?: string;
  geminiApiKey?: string;
  geminiBaseUrl?: string;
  geminiTranslationModels?: string;
  geminiTtsModel?: string;
  llmGatewayUrl?: string;
  llmGatewayKey?: string;
  llmGatewayProtocol?: string;
  llmGatewayModels?: string;
  cartesiaApiKey?: string;
  /** Optional; Cartesia shares usage only with an admin key. */
  cartesiaAdminKey?: string;
  cartesiaBaseUrl?: string;
  cartesiaApiVersion?: string;
  cartesiaTtsModel?: string;
  translationEffort?: string;
  translationParallel?: string;
  /** A Vertex AI key, or a whole service-account JSON. */
  vertexCredential?: string;
  vertexProject?: string;
  vertexLocation?: string;
  vertexModels?: string;
  /** 'vertex' hands all text work to Vertex AI; '' gives it back. */
  textEngine?: string;
}

export const saveBackendKeys = (keys: SaveKeysPayload): Promise<SaveKeysResult> =>
  apiJson<SaveKeysResult>('/settings/keys', { body: keys });

/**
 * Probes the backend. Returns null when it cannot be reached, so the UI can
 * render a clear "backend offline" state instead of throwing at startup.
 */
export const getBackendHealth = async (): Promise<BackendHealth | null> => {
  try {
    const response = await fetch(`${API_BASE}/health`);
    if (!response.ok) return null;
    return (await response.json()) as BackendHealth;
  } catch {
    return null;
  }
};
