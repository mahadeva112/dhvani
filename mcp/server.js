#!/usr/bin/env node
/*
 * DHVANI MCP server.
 *
 * Gives Claude the DHVANI backend's own operations as tools: check the setup,
 * list voices, transcribe, translate an SRT, speak a line, time a dub's
 * subtitles and read the backend log. Every tool calls the backend that is
 * already running (the desktop app, or `npm run server`), so no key is ever
 * read or held here — the backend uses the keys it already has.
 *
 * Projects live in the window's IndexedDB, which no outside process can open,
 * so the dhvani_app_* tools ask the open window to do the work (via the
 * backend's /agent/app routes) and the change happens there, undoable.
 *
 * Talks MCP over stdio, so nothing may be written to stdout except protocol
 * messages; diagnostics go to stderr.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_DIR = path.resolve(here, '..');

/*
 * Where the backend listens. The desktop app runs it on 8788 (offset from the
 * dev default so both can run), `npm run server` on 8787. DHVANI_URL pins one.
 */
const CANDIDATE_URLS = process.env.DHVANI_URL
  ? [process.env.DHVANI_URL.replace(/\/+$/, '')]
  : ['http://127.0.0.1:8788', 'http://127.0.0.1:8787'];

let baseUrl = null;
let foundAt = 0;

/*
 * Looked up afresh unless the last lookup was moments ago, so a desktop app
 * opened after a dev server takes over at once instead of being passed over
 * for as long as this server runs. The short memory only spares the parallel
 * calls of one tool from probing each in turn.
 */
const REMEMBER_MS = 5000;

/** Finds a backend that answers as DHVANI, the desktop app first. */
const findBackend = async () => {
  if (baseUrl && Date.now() - foundAt < REMEMBER_MS) return baseUrl;
  baseUrl = null;
  for (const url of CANDIDATE_URLS) {
    try {
      const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(2000) });
      const body = res.ok ? await res.json() : null;
      if (body?.service === 'dhvani-backend') {
        baseUrl = url;
        foundAt = Date.now();
        return url;
      }
    } catch {
      // Not listening there; try the next one.
    }
  }
  throw new Error(
    `No DHVANI backend answered at ${CANDIDATE_URLS.join(' or ')}. Open the DHVANI app (or run ` +
      '`npm run server`) and try again, or set DHVANI_URL to where it listens.'
  );
};

/** Reads the backend's own error message, which is written for a person to read. */
const errorFrom = async (res) => {
  const text = await res.text();
  try {
    const body = JSON.parse(text);
    return body?.error?.message || body?.message || text;
  } catch {
    return text || `${res.status} ${res.statusText}`;
  }
};

/** Calls the backend. `parse` picks how the body is read: json, buffer or ndjson (last event). */
const api = async (route, { method = 'GET', json, form, parse = 'json' } = {}) => {
  const url = await findBackend();
  let res;
  try {
    res = await fetch(`${url}/api${route}`, {
      method,
      headers: json ? { 'Content-Type': 'application/json' } : undefined,
      body: json ? JSON.stringify(json) : form,
    });
  } catch (err) {
    baseUrl = null;
    throw new Error(`The DHVANI backend at ${url} stopped answering: ${err.message}`);
  }
  if (!res.ok) throw new Error(await errorFrom(res));

  if (parse === 'buffer') {
    return { buffer: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || '' };
  }
  if (parse === 'ndjson') {
    // Streaming routes report failure inside the stream, as the last line.
    const lines = (await res.text()).split('\n').filter(Boolean).map((line) => JSON.parse(line));
    const last = lines.at(-1);
    if (!last) throw new Error('The backend closed the stream without a result.');
    if (last.type === 'error') throw new Error(last.message || 'The backend reported an error.');
    return last;
  }
  return res.json();
};

/** A local file as a multipart part, streamed from disk so a long recording is not read into memory. */
const filePart = async (filePath) => {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) throw new Error(`No file at ${resolved}.`);
  return { blob: await fs.openAsBlob(resolved), name: path.basename(resolved) };
};

/** Picks where an output goes: the path asked for, or beside the input. Never replaces a file unless told to. */
const outputPath = (requested, besideInput, suffix, overwrite) => {
  const target = path.resolve(
    requested || path.join(path.dirname(besideInput), `${path.parse(besideInput).name}${suffix}`)
  );
  if (fs.existsSync(target) && !overwrite) {
    throw new Error(`${target} already exists. Pass overwrite: true to replace it, or choose another outputPath.`);
  }
  return target;
};

const AUDIO_EXTENSIONS = { 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/ogg': '.ogg', 'audio/flac': '.flac' };

const text = (value) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

/** Every handler reports a failure as a tool error the model can read, rather than crashing the server. */
const tool = (handler) => async (args) => {
  try {
    return await handler(args);
  } catch (err) {
    return { isError: true, content: [{ type: 'text', text: err?.message || String(err) }] };
  }
};

/* ---------------------------------------------------------------- tools -- */

const INSTRUCTIONS = [
  'DHVANI dubs video and audio into Indian and other languages, using the DHVANI app open on this computer and the keys saved in it.',
  'To dub a whole file, follow these steps in order:',
  '1. dhvani_dub_plan with the absolute file path and the dub language. It transcribes the file and finds the speakers. Call it again with the planId until state is "ready".',
  "2. Show the user the plan: length, speakers (with how long each speaks and a sample line), the estimated ElevenLabs credits against what is left, and the time it will take.",
  '3. Ask the user which voice each speaker should have (dhvani_voices lists them). Never guess a speaker\'s gender or pick voices yourself.',
  '4. Only after the user agrees, dhvani_dub_start with the planId and a voice for every speaker. It returns a jobId at once.',
  '5. dhvani_dub_status with the jobId every 20-60 seconds until state is done, failed or cancelled. dhvani_dub_cancel stops it.',
  '6. dhvani_dub_result gives the files: the dub audio, its subtitles (.srt), the video with the dub (.mp4) and the project (.dhvani). The dub also opens in the DHVANI app as a project, for review and fixes.',
  'The dub uses the app\'s default settings and never changes the translated words during sync. Files go in a new DHVANI folder beside the source; nothing is ever replaced.',
  'To work inside the open DHVANI app instead (no files to upload by hand): dhvani_app_projects lists its projects, dhvani_app_import opens a file as a new project, dhvani_app_transcribe transcribes it, dhvani_app_read_lines reads a project\'s lines and dhvani_app_edit_lines changes them. Every change shows in the app at once and the user can undo it there. The app must be open.',
  'The whole job in the app: dhvani_app_import (separate stems: dialogue, blank video, music) → dhvani_app_transcribe → dhvani_app_paste_script (a proofread script) → dhvani_app_mark_pauses → dhvani_app_set_voices (the user picks) → dhvani_app_dub_sync (credits: ask first) → dhvani_app_retake_lines for lines whose words changed → dhvani_app_add_music → dhvani_app_caption_style / dhvani_app_add_text → dhvani_app_export_video and dhvani_app_export_project. Long steps return at once: follow dhvani_app_project_status.',
].join('\n');

const server = new McpServer({ name: 'dhvani', version: '0.2.0' }, { instructions: INSTRUCTIONS });

/** The AI app calling, by the name its MCP client gives, for DHVANI's header chip. */
const clientLabel = () => {
  const raw = server.server.getClientVersion?.()?.name || '';
  const known = [
    [/claude/i, 'Claude'],
    [/antigravity|gemini/i, 'Antigravity'],
    [/codex|openai|chatgpt/i, 'Codex'],
    [/cursor/i, 'Cursor'],
  ].find(([re]) => re.test(raw));
  return known ? known[1] : raw.slice(0, 40) || 'AI app';
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** How long a plan call waits for the transcription before handing back a planId to ask again. */
const PLAN_WAIT_MS = 40_000;

const FREE = { readOnlyHint: true, openWorldHint: false };
// Calls a paid provider (ElevenLabs, Gemini or the gateway): each run spends credits.
const PAID = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

server.registerTool(
  'dhvani_status',
  {
    title: 'DHVANI status',
    description:
      'What the running DHVANI backend can do: its version, which keys are set (booleans only), ' +
      'the transcription and translation providers, whether ffmpeg is present, the upload limit and the ' +
      'language names the other tools accept. Free; call it first.',
    annotations: FREE,
  },
  tool(async () => {
    const health = await api('/health');
    return text({ backend: baseUrl, ...health });
  })
);

server.registerTool(
  'dhvani_settings',
  {
    title: 'DHVANI settings',
    description:
      'Where each key comes from (env, saved or none — never the key itself), where translation runs, ' +
      'and the endpoints and model names the backend is configured with. Free.',
    annotations: FREE,
  },
  tool(async () => text(await api('/settings')))
);

server.registerTool(
  'dhvani_credits',
  {
    title: 'Provider credits',
    description:
      'What each paid service has left: the ElevenLabs plan and characters used, the LLM gateway, and ' +
      "Cartesia's spend this month. A service that cannot say answers \"not shared\" instead of failing.",
    annotations: { ...FREE, openWorldHint: true },
  },
  tool(async () => {
    const settle = (promise) => promise.catch((err) => ({ error: err.message }));
    const [elevenLabs, gateway, cartesia] = await Promise.all([
      settle(api('/elevenlabs/user')),
      settle(api('/usage/gateway')),
      settle(api('/usage/cartesia')),
    ]);
    return text({ elevenLabs, gateway, cartesia });
  })
);

/*
 * The voice list: an account can have thousands of voices and ElevenLabs takes
 * close to a minute to list them, longer than an AI app waits for one tool
 * call. So it is read once in the background when this server starts, kept for
 * a while, and each call returns a short list matched to its search.
 */
const VOICES_TTL_MS = 15 * 60 * 1000;
const VOICES_WAIT_MS = 45_000;
const voiceLists = new Map();
const loadVoices = (provider) => {
  const kept = voiceLists.get(provider);
  if (kept && (kept.pending || Date.now() - kept.at < VOICES_TTL_MS)) return kept.promise;
  const entry = { at: Date.now(), pending: true, promise: null };
  entry.promise = api(provider === 'cartesia' ? '/cartesia/voices' : '/elevenlabs/voices')
    .then(({ voices = [] }) => {
      entry.pending = false;
      entry.at = Date.now();
      return voices.map((voice) => ({
        id: voice.voice_id || voice.id,
        name: String(voice.name || '').trim(),
        category: voice.category,
        language: voice.language || voice.labels?.language,
        labels: voice.labels,
      }));
    })
    .catch((err) => {
      voiceLists.delete(provider);
      throw err;
    });
  voiceLists.set(provider, entry);
  return entry.promise;
};

server.registerTool(
  'dhvani_voices',
  {
    title: 'List voices',
    description:
      'Voices the dub can use: ElevenLabs voices on the account (or Cartesia). Returns id, name and labels of up to `limit` voices ' +
      'whose name or labels contain `search` (e.g. "hindi", "female", a name). Pass an id to dhvani_speak or dhvani_dub_start. ' +
      'A large account takes up to a minute to list the first time; if it says so, call again.',
    inputSchema: {
      provider: z.enum(['elevenlabs', 'cartesia']).default('elevenlabs'),
      search: z.string().optional().describe('Only voices whose name or labels contain this text.'),
      limit: z.number().int().min(1).max(200).default(40),
    },
    annotations: { ...FREE, openWorldHint: true },
  },
  tool(async ({ provider, search, limit }) => {
    const list = await Promise.race([loadVoices(provider), sleep(VOICES_WAIT_MS).then(() => null)]);
    if (!list) return text({ loading: true, next: 'The voice list is still being read from the provider. Call dhvani_voices again in a moment.' });
    const words = (search || '').toLowerCase().split(/\s+/).filter(Boolean);
    const found = list.filter((voice) => {
      const hay = JSON.stringify(voice).toLowerCase();
      return words.every((word) => hay.includes(word));
    });
    return text({ total: list.length, matched: found.length, voices: found.slice(0, limit) });
  })
);

server.registerTool(
  'dhvani_transcribe',
  {
    title: 'Transcribe',
    description:
      'Transcribes a local audio or video file with word timestamps (ElevenLabs Scribe) and writes the ' +
      'original-language subtitles as an .srt beside it. Transcription only — it never translates. ' +
      'Spends ElevenLabs credits.',
    inputSchema: {
      filePath: z.string().describe('Absolute path of the audio or video file.'),
      sourceLanguage: z.string().optional().describe('Language name from dhvani_status; leave out to detect it.'),
      diarize: z.boolean().default(false).describe('Label who is speaking.'),
      tagAudioEvents: z.boolean().default(false).describe('Mark laughter, music and other sounds.'),
      outputPath: z.string().optional().describe('Where to write the .srt. Defaults to beside the file.'),
      overwrite: z.boolean().default(false),
    },
    annotations: PAID,
  },
  tool(async ({ filePath, sourceLanguage, diarize, tagAudioEvents, outputPath: requested, overwrite }) => {
    const target = outputPath(requested, filePath, '.srt', overwrite);
    const { blob, name } = await filePart(filePath);
    const form = new FormData();
    form.append('file', blob, name);
    form.append('sourceLanguage', sourceLanguage || '');
    form.append('diarize', String(diarize));
    form.append('tagAudioEvents', String(tagAudioEvents));

    const result = await api('/transcription', { method: 'POST', form });
    fs.writeFileSync(target, result.srt, 'utf8');
    return text({
      srtPath: target,
      detectedLanguage: result.detectedLanguage,
      languageProbability: result.languageProbability,
      durationSeconds: result.duration,
      cueCount: result.cues?.length ?? 0,
      transcript: result.transcript,
    });
  })
);

server.registerTool(
  'dhvani_translate_srt',
  {
    title: 'Translate subtitles',
    description:
      'Translates an .srt file into another language with the same translation the app uses. Only the text ' +
      'changes: every timestamp is kept exactly. Writes the result beside the input. Spends Gemini or gateway credits.',
    inputSchema: {
      srtPath: z.string().describe('Absolute path of the .srt to translate.'),
      targetLanguage: z.string().describe('Language name from dhvani_status, e.g. "Hindi".'),
      sourceLanguage: z.string().optional(),
      customPrompt: z.string().optional().describe('Extra instructions for the translator (glossary, tone).'),
      outputPath: z.string().optional().describe('Defaults to <name>.<language>.srt beside the input.'),
      overwrite: z.boolean().default(false),
    },
    annotations: PAID,
  },
  tool(async ({ srtPath, targetLanguage, sourceLanguage, customPrompt, outputPath: requested, overwrite }) => {
    const resolved = path.resolve(srtPath);
    if (!fs.existsSync(resolved)) throw new Error(`No file at ${resolved}.`);
    const suffix = `.${targetLanguage.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.srt`;
    const target = outputPath(requested, resolved, suffix, overwrite);

    const result = await api('/translation/srt', {
      method: 'POST',
      json: { srt: fs.readFileSync(resolved, 'utf8'), targetLanguage, sourceLanguage: sourceLanguage || '', customPrompt: customPrompt || '' },
    });
    fs.writeFileSync(target, result.srt, 'utf8');
    return text({
      srtPath: target,
      cueCount: result.cueCount,
      translationModel: result.translationModel,
      untranslatedCueIds: result.untranslatedCueIds,
    });
  })
);

server.registerTool(
  'dhvani_speak',
  {
    title: 'Speak a line',
    description:
      "Speaks text in an ElevenLabs voice through the app's own dub path and saves the audio file. The audio is " +
      'returned exactly as the voice made it. Spends ElevenLabs credits.',
    inputSchema: {
      text: z.string().min(1).describe('What the voice says.'),
      voiceId: z.string().describe('A voice id from dhvani_voices.'),
      outputPath: z
        .string()
        .describe('Where to save the audio, e.g. D:\\\\out\\\\line-12. The extension is set to match the audio the voice returns.'),
      modelId: z.string().optional().describe('ElevenLabs model; defaults to the one the backend is set to.'),
      language: z.string().optional().describe('Language code of the text, e.g. "hi".'),
      seed: z.number().int().optional().describe('Same seed and text give a repeatable take.'),
      overwrite: z.boolean().default(false),
    },
    annotations: PAID,
  },
  tool(async ({ text: line, voiceId, outputPath: requested, modelId, language, seed, overwrite }) => {
    const target = path.resolve(requested);
    if (fs.existsSync(target) && !overwrite) {
      throw new Error(`${target} already exists. Pass overwrite: true to replace it.`);
    }
    const { buffer, contentType } = await api('/elevenlabs/tts', {
      method: 'POST',
      json: { text: line, voiceId, modelId, language, seed },
      parse: 'buffer',
    });
    // The backend decides the format (WAV for a dub), so the file is named for what it holds.
    const extension = AUDIO_EXTENSIONS[contentType.split(';')[0].trim()];
    const named = extension ? path.join(path.dirname(target), `${path.parse(target).name}${extension}`) : target;
    // The audio is already paid for, so a name that is taken gets a number rather than losing the take.
    let saved = named;
    for (let n = 2; fs.existsSync(saved) && !overwrite; n += 1) {
      const { dir, name, ext } = path.parse(named);
      saved = path.join(dir, `${name}-${n}${ext}`);
    }
    fs.mkdirSync(path.dirname(saved), { recursive: true });
    fs.writeFileSync(saved, buffer);
    return text({ audioPath: saved, contentType, bytes: buffer.length });
  })
);

server.registerTool(
  'dhvani_dub_subtitles',
  {
    title: 'Time dub subtitles',
    description:
      "Times subtitles to a finished dub: forced alignment places the script's own words in the dub audio, " +
      'then each line becomes a cue. Writes an .srt beside the audio. Spends ElevenLabs credits.',
    inputSchema: {
      audioPath: z.string().describe('Absolute path of the dub audio.'),
      lines: z.array(z.string().min(1)).min(1).describe('The lines the dub says, in order.'),
      outputPath: z.string().optional(),
      overwrite: z.boolean().default(false),
    },
    annotations: PAID,
  },
  tool(async ({ audioPath, lines, outputPath: requested, overwrite }) => {
    const target = outputPath(requested, audioPath, '.dub.srt', overwrite);
    const { blob, name } = await filePart(audioPath);
    const form = new FormData();
    form.append('file', blob, name);
    form.append('cues', JSON.stringify(lines.map((line, index) => ({ id: `line-${index + 1}`, text: line }))));

    // Each line comes back as its words with their times; a line spans its first word to its last.
    const { cues = [], onsetSync } = await api('/subtitles/dub-timing', { method: 'POST', form });
    const timed = cues.map((cue, index) => ({
      text: lines[index],
      startTime: cue.words?.[0]?.start ?? 0,
      endTime: cue.words?.at(-1)?.end ?? 0,
    }));
    fs.writeFileSync(target, toSrt(timed), 'utf8');
    return text({ srtPath: target, cueCount: timed.length, onsetSync });
  })
);

server.registerTool(
  'dhvani_dub_plan',
  {
    title: 'Plan a dub',
    description:
      'Step 1 of a whole dub. Transcribes a video or audio file with speakers and says what dubbing it would take: ' +
      'length, speakers (seconds, lines, a sample line each), estimated ElevenLabs credits against what is left, minutes. ' +
      'Spends only the transcription. Returns state "transcribing" with a planId for a long file: call again with that planId ' +
      'until state is "ready". Show the plan to the user and ask for a voice per speaker before dhvani_dub_start.',
    inputSchema: {
      filePath: z.string().optional().describe('Absolute path of the video or audio to dub (first call).'),
      targetLanguage: z.string().optional().describe('Dub language, by name as dhvani_status lists it, e.g. Hindi (first call).'),
      sourceLanguage: z.string().optional().describe('Language spoken in the file; leave out to detect it.'),
      planId: z.string().optional().describe('From an earlier call, to see whether the plan is ready.'),
    },
    annotations: PAID,
  },
  tool(async ({ filePath, targetLanguage, sourceLanguage, planId }) => {
    let plan = planId
      ? await api(`/agent/plans/${encodeURIComponent(planId)}`)
      : await api('/agent/dub/plan', { method: 'POST', json: { filePath, targetLanguage, sourceLanguage: sourceLanguage || '' } });
    const until = Date.now() + PLAN_WAIT_MS;
    while (plan.state === 'transcribing' && Date.now() < until) {
      await sleep(2000);
      plan = await api(`/agent/plans/${encodeURIComponent(plan.planId)}`);
    }
    if (plan.state === 'failed') throw new Error(`The plan failed: ${plan.error}`);
    if (plan.state === 'transcribing') return text({ ...plan, next: 'Still transcribing. Call dhvani_dub_plan again with this planId.' });
    return text({ ...plan, next: 'Show this to the user and ask which voice each speaker should have, then call dhvani_dub_start.' });
  })
);

server.registerTool(
  'dhvani_dub_start',
  {
    title: 'Start the dub',
    description:
      'Step 2: starts the whole dub of a ready plan: Full translation, then Dub & sync with a voice for each speaker, then the files. ' +
      'Returns a jobId at once; follow it with dhvani_dub_status. Spends ElevenLabs credits (about the plan\'s estimate) and ' +
      'translation. Only after the user has seen the plan and picked every voice.',
    inputSchema: {
      planId: z.string(),
      voices: z.record(z.string(), z.string()).describe('A voice id for every speaker in the plan, by speaker name: {"Speaker 1": "<voice id>"}.'),
      modelId: z.string().optional().describe('ElevenLabs model; leave out for the app\'s.'),
      targetScript: z
        .string()
        .optional()
        .describe('A proofread script in the dub language to use instead of translating: placed on the lines word for word (Paste script), never reworded.'),
    },
    annotations: PAID,
  },
  tool(async ({ planId, voices, modelId, targetScript }) =>
    text(await api('/agent/dub/start', { method: 'POST', json: { planId, voices, modelId, targetScript, client: clientLabel() } }))
  )
);

server.registerTool(
  'dhvani_dub_status',
  {
    title: 'Dub progress',
    description: 'Where a dub is: state (running, done, failed, cancelled), percent, the step and a message. Without jobId, every dub this session of DHVANI knows. Free.',
    inputSchema: { jobId: z.string().optional() },
    annotations: FREE,
  },
  tool(async ({ jobId }) => text(await api(jobId ? `/agent/jobs/${encodeURIComponent(jobId)}` : '/agent/jobs')))
);

server.registerTool(
  'dhvani_dub_cancel',
  {
    title: 'Stop a dub',
    description: 'Stops a running dub. What was voiced so far is not kept as a dub. Free.',
    inputSchema: { jobId: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  tool(async ({ jobId }) => text(await api(`/agent/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST', json: {} })))
);

server.registerTool(
  'dhvani_dub_result',
  {
    title: 'Dub files',
    description:
      'The files of a finished dub: audio, subtitles (.srt), video with the dub (.mp4, for a video) and the project (.dhvani, ' +
      'written once the DHVANI app has opened the dub), plus how many lines are in sync. Free.',
    inputSchema: { jobId: z.string() },
    annotations: FREE,
  },
  tool(async ({ jobId }) => {
    const job = await api(`/agent/jobs/${encodeURIComponent(jobId)}`);
    if (job.state === 'running') return text({ state: 'running', percent: job.percent, message: job.message, next: 'Not finished; ask dhvani_dub_status later.' });
    if (job.state !== 'done') throw new Error(job.error || `The dub ${job.state}.`);
    return text({ outputFolder: job.outputFolder, files: job.files, summary: job.summary, openInDhvani: job.imported ? 'Opened in DHVANI as a project.' : 'Opens in DHVANI as a project when the app is open.' });
  })
);

/* ------------------------------------------------- inside the DHVANI app -- */
/*
 * These work on the projects in the open DHVANI window, through the backend
 * (server/lib/appBridge.js): the window does each one with its own code, so
 * every change shows on screen at once and is one undo step there.
 */

const inApp = (toolName, args = {}) =>
  api('/agent/app/call', { method: 'POST', json: { tool: toolName, args, client: clientLabel() } }).then((body) => body.result);

// Changes a project in the window; the user can undo each call there.
const IN_APP_CHANGE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

server.registerTool(
  'dhvani_app_projects',
  {
    title: 'Projects in DHVANI',
    description:
      'The projects in the open DHVANI app: id, name, file, which one is open, dub language, number of lines, speakers, ' +
      'whether it has a transcript or a dub, and whether it is transcribing. Free; call it first to work inside the app.',
    annotations: FREE,
  },
  tool(async () => text(await inApp('list_projects')))
);

server.registerTool(
  'dhvani_app_project_status',
  {
    title: 'One project in DHVANI',
    description: 'The same as dhvani_app_projects for one project (the open one when projectId is left out). Use it to follow a transcription. Free.',
    inputSchema: { projectId: z.string().optional() },
    annotations: FREE,
  },
  tool(async ({ projectId }) => text(await inApp('project_status', { projectId })))
);

server.registerTool(
  'dhvani_app_open_project',
  {
    title: 'Open a project in DHVANI',
    description: 'Opens a project on screen in the DHVANI app, as clicking it in Your projects does. Changes nothing in it. Free.',
    inputSchema: { projectId: z.string() },
    annotations: { ...IN_APP_CHANGE, idempotentHint: true },
  },
  tool(async ({ projectId }) => text(await inApp('open_project', { projectId })))
);

server.registerTool(
  'dhvani_app_read_lines',
  {
    title: 'Read a project\'s lines',
    description:
      'The lines of a project in DHVANI, numbered from 1 as the app numbers them: start and end (seconds), speaker, the original ' +
      'words and the dub words. At most 400 lines a call; use from/to for more. The open project when projectId is left out. Free.',
    inputSchema: {
      projectId: z.string().optional(),
      from: z.number().int().min(1).optional().describe('First line, 1-based.'),
      to: z.number().int().min(1).optional().describe('Last line, kept.'),
    },
    annotations: FREE,
  },
  tool(async ({ projectId, from, to }) => text(await inApp('read_lines', { projectId, from, to })))
);

server.registerTool(
  'dhvani_app_edit_lines',
  {
    title: 'Change lines in DHVANI',
    description:
      'Changes the dub words (and/or the speaker) of lines in a project open in DHVANI. The change shows in the app at once, ' +
      'marked AI, and is one undo step the user can take back. Times and the original words stay. A line the user is typing in is ' +
      'left alone and reported as skipped. The dub audio is not voiced again: tell the user a dubbed line needs a Retake or Dub & sync. ' +
      'Read the lines first and change only what the user asked for; never change meaning without being asked. Free.',
    inputSchema: {
      projectId: z.string().optional().describe('Leave out for the open project.'),
      edits: z
        .array(
          z.object({
            line: z.number().int().min(1).describe('Line number as dhvani_app_read_lines gives it.'),
            text: z.string().optional().describe('The new dub words for the line.'),
            speaker: z.string().optional().describe('A speaker name already in the project.'),
          })
        )
        .min(1)
        .max(500),
    },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ projectId, edits }) => text(await inApp('edit_lines', { projectId, edits })))
);

server.registerTool(
  'dhvani_app_import',
  {
    title: 'Open a file in DHVANI',
    description:
      'Opens a video or audio file on this computer as a new project in the DHVANI app, as dropping it on the app does, and shows it. ' +
      'No upload by hand. The file itself is never changed. Free; follow with dhvani_app_transcribe. ' +
      'Separate stems: the dialogue as filePath, the blank (no-sound) video as videoPath, the music/BGM as musicPath.',
    inputSchema: {
      filePath: z.string().describe('Absolute path of the video or audio to transcribe and dub (with separate stems: the dialogue track).'),
      videoPath: z.string().optional().describe('Separate stems: a picture-only video, shown and exported with the dub.'),
      musicPath: z.string().optional().describe('Separate stems: the music/BGM, laid under the dub with dhvani_app_add_music once it is dubbed.'),
      dubLanguage: z.string().optional().describe('The language to dub into, by name, e.g. Hindi; leave out for the app\'s.'),
    },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ filePath, videoPath, musicPath, dubLanguage }) => text(await inApp('import_media', { filePath, videoPath, musicPath, dubLanguage })))
);

server.registerTool(
  'dhvani_app_transcribe',
  {
    title: 'Transcribe a project in DHVANI',
    description:
      'Transcribes a project in the DHVANI app (with speakers), as Transcribe in Source & voice does. Only a project with no transcript ' +
      'yet; one that has one is left alone. Returns at once; follow it with dhvani_app_project_status until transcribing is false. ' +
      'Then show the user the speakers and let them pick the voices; never guess a speaker\'s gender. Spends ElevenLabs transcription.',
    inputSchema: { projectId: z.string().optional().describe('Leave out for the open project.') },
    annotations: PAID,
  },
  tool(async ({ projectId }) => text(await inApp('transcribe', { projectId })))
);

server.registerTool(
  'dhvani_app_set_voices',
  {
    title: 'Set voices in DHVANI',
    description:
      'Sets the voice of each speaker of a project in DHVANI (dhvani_voices lists voice ids). Only voices the user picked: ' +
      'never guess a speaker\'s gender or choose for them. Free.',
    inputSchema: {
      projectId: z.string().optional(),
      voices: z.record(z.string(), z.string()).describe('{"Speaker 1": "<voice id>"} by the speaker names the project has.'),
    },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ projectId, voices }) => text(await inApp('set_voices', { projectId, voices })))
);

server.registerTool(
  'dhvani_app_mark_pauses',
  {
    title: 'Mark pauses in DHVANI',
    description:
      'Puts pause marks (‖) in the dub lines where the speaker paused in the original, as Mark pauses in Review does, so Dub & sync ' +
      'cuts the dub there. The words stay. Spends a little of the translation model.',
    inputSchema: { projectId: z.string().optional() },
    annotations: PAID,
  },
  tool(async ({ projectId }) => text(await inApp('mark_pauses', { projectId })))
);

server.registerTool(
  'dhvani_app_paste_script',
  {
    title: 'Place a proofread script in DHVANI',
    description:
      'Places a proofread script in the dub language on the project\'s lines, as Paste script does: word for word, never reworded. ' +
      'Returns at once; follow dhvani_app_project_status until task.state is done, then check task.result.flaggedLines with the user. ' +
      'Replaces the dub words of the lines (one undo step). Spends the translation model.',
    inputSchema: { projectId: z.string().optional(), script: z.string().describe('The whole proofread script, line breaks kept.') },
    annotations: PAID,
  },
  tool(async ({ projectId, script }) => text(await inApp('paste_script', { projectId, script })))
);

server.registerTool(
  'dhvani_app_dub_sync',
  {
    title: 'Dub & sync in DHVANI',
    description:
      'Voices every line of a project with its voices and places each on the original, as Dub & sync in Review does, with the project\'s ' +
      'sync settings. Spends ElevenLabs credits (about the characters of the dub): tell the user first and go ahead only when they agree. ' +
      'Returns at once; follow dhvani_app_project_status every 20-60 s until dubbing is false. If the user has hand edits, DHVANI asks them in the app first.',
    inputSchema: { projectId: z.string().optional() },
    annotations: PAID,
  },
  tool(async ({ projectId }) => text(await inApp('dub_sync', { projectId })))
);

server.registerTool(
  'dhvani_app_retake_lines',
  {
    title: 'Retake lines in DHVANI',
    description:
      'Voices chosen lines of a dubbed project again and puts each new take in the dub, as Retake does. Use after dhvani_app_edit_lines ' +
      'changed the words of dubbed lines, or when the user asks. Spends ElevenLabs credits for those lines: ask first. Returns at once; ' +
      'follow dhvani_app_project_status until task.state is done.',
    inputSchema: {
      projectId: z.string().optional(),
      lines: z.array(z.number().int().min(1)).min(1).max(200).describe('Line numbers as dhvani_app_read_lines gives them.'),
      direction: z.enum(['same', 'faster', 'slower', 'calmer', 'energy']).optional().describe('How to read them; same by default.'),
    },
    annotations: PAID,
  },
  tool(async ({ projectId, lines, direction }) => text(await inApp('retake_lines', { projectId, lines, direction })))
);

server.registerTool(
  'dhvani_app_add_video',
  {
    title: 'Give a project its video',
    description:
      'Makes a video file the picture of a project (a blank, no-sound video with separate stems, or the video of an audio project): ' +
      'shown in Review and Video edit and used by dhvani_app_export_video. Its sound is not used. Free.',
    inputSchema: { projectId: z.string().optional(), filePath: z.string().describe('Absolute path of the video file.') },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ projectId, filePath }) => text(await inApp('add_video', { projectId, filePath })))
);

server.registerTool(
  'dhvani_app_add_music',
  {
    title: 'Add music under the dub',
    description:
      'Lays a music/BGM file under a dubbed project on its background track (Edit timing), from the start at 0 dB. Leave filePath out to use ' +
      'the music given to dhvani_app_import. Needs a dub first. Free.',
    inputSchema: { projectId: z.string().optional(), filePath: z.string().optional().describe('Absolute path of the music file.') },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ projectId, filePath }) => text(await inApp('add_music', { projectId, filePath })))
);

server.registerTool(
  'dhvani_app_caption_style',
  {
    title: 'Caption look in DHVANI',
    description:
      'Changes how the captions look in Video edit and the MP4: font (any installed font, e.g. Rasa; a missing one falls back), size ' +
      '(% of picture height), bold, color, outline, outlineColor, box, boxColor, boxOpacity, place (bottom/top), margin, highlight, ' +
      'highlightColor. Only the keys given change. Free.',
    inputSchema: {
      projectId: z.string().optional(),
      style: z.record(z.string(), z.any()).describe('e.g. {"font": "Rasa", "size": 6, "color": "#ffffff", "box": true}'),
    },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ projectId, style }) => text(await inApp('set_caption_style', { projectId, style })))
);

server.registerTool(
  'dhvani_app_add_text',
  {
    title: 'Add text on the video',
    description:
      'Adds a text on the picture (a super, title, lower third or a dubbing note) in Video edit and the MP4, from start to end seconds on ' +
      'the dub\'s clock. preset picks a ready look: bigTitle, chapter, lowerThird and others (an error lists them). x and y are 0-1 across ' +
      'and down. Free.',
    inputSchema: {
      projectId: z.string().optional(),
      text: z.string(),
      sub: z.string().optional().describe('A second line, for presets that have one (lower third: the role).'),
      start: z.number().min(0),
      end: z.number().optional(),
      preset: z.string().optional(),
      x: z.number().min(0).max(1).optional(),
      y: z.number().min(0).max(1).optional(),
      size: z.number().optional(),
      font: z.string().optional(),
      color: z.string().optional(),
      bold: z.boolean().optional(),
    },
    annotations: IN_APP_CHANGE,
  },
  tool(async (args) => text(await inApp('add_text', args)))
);

server.registerTool(
  'dhvani_app_remove_text',
  {
    title: 'Remove a text from the video',
    description: 'Removes one text from the picture by its id (dhvani_app_project_status lists texts). The user can undo it. Free.',
    inputSchema: { projectId: z.string().optional(), textId: z.string() },
    annotations: { ...IN_APP_CHANGE, destructiveHint: true },
  },
  tool(async ({ projectId, textId }) => text(await inApp('remove_text', { projectId, textId })))
);

server.registerTool(
  'dhvani_app_export_project',
  {
    title: 'Save the project file',
    description:
      'Saves the whole project (media, script, dub, takes, video) as a .dhvani file, into folder or Documents\\DHVANI\\Projects. ' +
      'Never writes over a file: a name in use gets a number. Returns the path. Free.',
    inputSchema: { projectId: z.string().optional(), folder: z.string().optional().describe('Absolute folder; leave out for the default.') },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ projectId, folder }) => text(await inApp('export_project', { projectId, folder })))
);

server.registerTool(
  'dhvani_app_export_video',
  {
    title: 'Export the MP4',
    description:
      'Makes the MP4 of a dubbed video project as Video edit\'s Export MP4 does: the video, the dub, music tracks, captions in their look ' +
      'and the texts. Into folder (or the last one used, else Documents\\DHVANI\\Videos); a name in use gets a number. Returns at once; ' +
      'follow dhvani_app_project_status until task.state is done; task.result.path is the file. Free (made on this computer).',
    inputSchema: {
      projectId: z.string().optional(),
      name: z.string().optional(),
      folder: z.string().optional(),
      quality: z.enum(['high', 'standard', 'small']).optional(),
    },
    annotations: IN_APP_CHANGE,
  },
  tool(async ({ projectId, name, folder, quality }) => text(await inApp('export_video', { projectId, name, folder, quality })))
);

server.registerTool(
  'dhvani_backend_log',
  {
    title: 'Backend log',
    description:
      "The end of the DHVANI backend log, for finding why something failed or froze. 'errors' keeps only " +
      "warnings and errors; 'hangs' keeps the [hang] stacks the app records when its window freezes.",
    inputSchema: {
      lines: z.number().int().min(1).max(2000).default(200),
      filter: z.enum(['all', 'errors', 'hangs']).default('all'),
      contains: z.string().optional().describe('Only lines containing this text.'),
    },
    annotations: FREE,
  },
  tool(async ({ lines, filter, contains }) => {
    const logPath = findLog();
    if (!logPath) {
      throw new Error('No backend.log was found. Set DHVANI_LOG to its path (a portable build keeps it in dhvani-data).');
    }
    const keep = {
      all: () => true,
      errors: (line) => /\b(warn|error|fail|exception)/i.test(line),
      hangs: (line) => line.includes('[hang]'),
    }[filter];
    const matched = readTail(logPath, 8 * 1024 * 1024)
      // The logger colours its levels for a terminal; the codes are noise here.
      .replace(/\x1b\[[0-9;]*m/g, '')
      .split(/\r?\n/)
      .filter((line) => line && keep(line) && (!contains || line.includes(contains)));
    return text(`${logPath} — last ${Math.min(lines, matched.length)} matching lines\n\n${matched.slice(-lines).join('\n')}`);
  })
);

/* -------------------------------------------------------------- helpers -- */

/** Where the backend log is: DHVANI_LOG, the installed app's AppData, then a dev run's logs folder. */
const findLog = () =>
  [
    process.env.DHVANI_LOG,
    process.env.APPDATA && path.join(process.env.APPDATA, 'DHVANI', 'backend.log'),
    path.join(os.homedir(), 'Library', 'Application Support', 'DHVANI', 'backend.log'),
    path.join(os.homedir(), '.config', 'DHVANI', 'backend.log'),
    path.join(REPO_DIR, 'logs', 'backend.log'),
  ].find((candidate) => candidate && fs.existsSync(candidate));

/** The last `maxBytes` of a file, so a log that has grown for months is not read whole. */
const readTail = (filePath, maxBytes) => {
  const { size } = fs.statSync(filePath);
  const length = Math.min(size, maxBytes);
  const buffer = Buffer.alloc(length);
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.readSync(fd, buffer, 0, length, size - length);
  } finally {
    fs.closeSync(fd);
  }
  return buffer.toString('utf8');
};

const srtTime = (seconds) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (value, width = 2) => String(value).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

const toSrt = (cues) =>
  cues
    .map((cue, index) => `${index + 1}\n${srtTime(cue.startTime)} --> ${srtTime(cue.endTime)}\n${cue.text}\n`)
    .join('\n');

/* ---------------------------------------------------------------- start -- */

await server.connect(new StdioServerTransport());
// Read the voice list now, while the AI app is still planning.
void loadVoices('elevenlabs').catch(() => {});
console.error(`DHVANI MCP server ready; looking for the backend at ${CANDIDATE_URLS.join(' or ')}.`);
