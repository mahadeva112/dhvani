/*
 * Dub many for AI apps (Claude, Codex, Antigravity, Cursor): several files
 * into several languages with one call. The work is an order in the backend's
 * queue (server/lib/batchDub.js), the same one the app's Dub many window
 * shows, so it goes on when the chat is closed, and several AI apps can each
 * have their own at the same time.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * What a folder is searched for, as server/lib/media.js has it (a test holds
 * them together): not imported, since that file logs to stdout, which here
 * belongs to the protocol.
 */
export const MEDIA = /\.(mp3|wav|flac|m4a|aac|ogg|oga|opus|wma|aiff|aif|amr|mp4|mov|mkv|webm|avi|wmv|flv|m4v|mpeg|mpg|3gp|ts|mxf|mts|m2ts)$/i;

const ENDED = new Set(['done', 'fail', 'skip']);
const WAIT_STEP_MS = 3000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The media files given, a folder standing for those right inside it (never the dubs made there). */
export const mediaFiles = (given) => {
  const out = [];
  for (const item of given) {
    const at = path.resolve(item);
    if (!path.isAbsolute(item)) throw new Error(`Give the full path of each file, not "${item}".`);
    if (!fs.existsSync(at)) throw new Error(`There is no file or folder at ${at}.`);
    if (!fs.statSync(at).isDirectory()) {
      out.push(at);
      continue;
    }
    const inside = fs.readdirSync(at, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.') && MEDIA.test(e.name));
    if (!inside.length) throw new Error(`There is no video or audio file in ${at}.`);
    out.push(...inside.map((e) => path.join(at, e.name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })));
  }
  return [...new Set(out)];
};

const SAYS = {
  wait: 'waiting',
  translating: 'being translated',
  ask: 'translated: waits for the user to say the words are right',
  queued: 'waits for the voice',
  voicing: 'being voiced',
  fitting: 'being fitted',
  checking: 'being checked',
  writing: 'writing its files',
  done: 'ready',
  fail: 'stopped',
  skip: 'left out',
};

/** One order of the queue in the words an AI app passes on: null when it is not there. */
export const orderReport = (batch, id, { lines = false } = {}) => {
  const order = batch?.orders.find((o) => o.id === id);
  if (!order) return null;
  const files = new Map(batch.files.filter((f) => f.order === id).map((f) => [f.id, f]));
  const dubs = batch.dubs.filter((d) => files.has(d.fileId));
  const count = (...states) => dubs.filter((d) => states.includes(d.state)).length;
  const unheard = (d) => (d.flags || []).filter((f) => !f.ok);
  const over = dubs.every((d) => ENDED.has(d.state));
  return {
    batchId: order.id,
    state: over ? 'finished' : batch.paused ? 'paused' : count('ask') && !dubs.some((d) => !ENDED.has(d.state) && d.state !== 'ask') ? 'waiting for the user' : 'working',
    ready: count('done'),
    of: dubs.length - count('skip'),
    stopped: count('fail'),
    linesToHear: dubs.reduce((sum, d) => sum + unheard(d).length, 0),
    creditsUsed: order.spent,
    creditLimit: order.options.limit,
    dubs: dubs.map((d) => {
      const file = files.get(d.fileId);
      return {
        dubId: d.id,
        file: file.name,
        language: d.language,
        state: d.state === 'wait' && file.state === 'now' ? 'being transcribed' : SAYS[d.state],
        ...(d.state === 'voicing' && d.count && { voiced: `${d.count[0]} of ${d.count[1]} lines` }),
        ...(d.state === 'done' && { inSync: d.fit === null ? null : `${d.fit}%`, folder: d.folder }),
        ...(d.state === 'done' && lines && { files: d.paths }),
        ...(d.error && { why: d.error, ...(d.errorCode && { code: d.errorCode }) }),
        ...(d.note && { note: d.note }),
        ...(unheard(d).length > 0 && {
          toHear: lines ? unheard(d).map((f) => ({ line: f.key, at: Math.round(f.at * 10) / 10, why: f.why, original: f.source, dub: f.dub, canReadAgain: Boolean(f.read) && !d.projectId })) : unheard(d).length,
        }),
      };
    }),
  };
};

const NEXT = {
  working: 'Still working in Dhvani, by itself. Call dhvani_batch_status again with waitSeconds, or tell the user they can close the chat and ask later.',
  paused: 'Paused. dhvani_batch_control resume goes on.',
  'waiting for the user': 'The translations wait. Show them with dhvani_batch_words, put in only the changes the user asks for, and dhvani_batch_control approve_words when the user says they are right.',
  finished: 'Finished. dhvani_batch_results gives the files and the lines to hear.',
};

export function registerBatchTools(server, { tool, text, api, charged, budgetState, progressFor, clientLabel, FREE, PAID }) {
  /** The queue as it is; said plainly when the running Dhvani is older than these tools. */
  const queue = async () => {
    try {
      return (await api('/batch')).batch;
    } catch (err) {
      if (/no route matches|not found|cannot get|404/i.test(err.message)) throw new Error('The Dhvani that is running has no Dub many yet. Ask the user to update Dhvani and restart it.');
      throw err;
    }
  };
  const reportOf = async (batchId, options) => {
    const batch = await queue();
    const mine = clientLabel();
    // Without an id: the last one this AI app asked for, or else the last there is.
    const id = batchId || (batch?.orders.filter((o) => o.client === mine).at(-1) ?? batch?.orders.at(-1))?.id;
    if (!id) throw new Error('Dhvani has nothing in Dub many now.');
    const report = orderReport(batch, id, options);
    if (!report) throw new Error('That batch is not here any more. Its dubs are still in their folders.');
    return report;
  };

  const FILES = z.array(z.string()).min(1).max(100).describe('Full paths of the videos or audio files; a folder means every media file right inside it.');
  const LANGUAGES = z.array(z.string()).min(1).max(12).describe('Dub languages, by name as dhvani_status lists them, e.g. ["Hindi", "Bengali", "Tamil"]. Every file is dubbed into each.');
  const LEAVE_OUT = z.array(z.object({ file: z.string().describe('File name or path.'), language: z.string() })).optional().describe('Pairs not to make.');
  const orderFiles = async ({ files, languages, leaveOut = [] }) => {
    const known = (await api('/health')).languages;
    const names = Array.isArray(known) ? known.map((l) => (typeof l === 'string' ? l : l?.name || l?.code)).filter((l) => l && l !== 'Auto Detect') : [];
    const picked = [...new Set(languages.map((l) => names.find((n) => n.toLowerCase() === l.trim().toLowerCase()) ?? l.trim()))];
    const wrong = names.length ? picked.filter((l) => !names.includes(l)) : [];
    if (wrong.length) throw new Error(`Dhvani does not know ${wrong.join(', ')}. Its languages: ${names.join(', ')}.`);
    const out = (file, language) =>
      leaveOut.some((o) => o.language.trim().toLowerCase() === language.toLowerCase() && [file, path.basename(file), path.parse(file).name].some((n) => n.toLowerCase() === o.file.trim().toLowerCase()));
    return mediaFiles(files).map((file) => ({ path: file, languages: picked.filter((l) => !out(file, l)) }));
  };

  server.registerTool(
    'dhvani_batch_plan',
    {
      title: 'Plan many dubs',
      description:
        'Dub many, step 1: what several files into several languages would take: each file\'s length, the number of dubs, the ' +
        'ElevenLabs credits against what is left, the time, and a suggested credit limit. Free: nothing is transcribed or voiced. ' +
        'Show it to the user and ask for one yes and a credit limit before dhvani_batch_start. Use it whenever more than one dub is wanted.',
      inputSchema: { files: FILES, languages: LANGUAGES, leaveOut: LEAVE_OUT, readAgain: z.boolean().default(true).describe('Lines that do not fit are read again in the same words (about 10% more credits).') },
      annotations: FREE,
    },
    tool(async ({ readAgain, ...asked }) => {
      await queue();
      const plan = await api('/batch/estimate', { method: 'POST', json: { files: await orderFiles(asked), options: { retake: readAgain } } });
      return text({
        ...plan,
        voices: 'Dhvani picks a voice by who speaks: Sadhguru always in the account\'s Sadhguru voice, others by man, woman, child or crowd. The user may choose the men\'s and women\'s voices instead.',
        next: plan.dubs ? 'Show the user the dubs, credits and time, and ask for a yes and a credit limit. Then call dhvani_batch_start once with all of them.' : 'None of these can be dubbed: tell the user why.',
      });
    })
  );

  server.registerTool(
    'dhvani_batch_start',
    {
      title: 'Start many dubs',
      description:
        'Dub many, step 2: dubs every file into every language, start to finish: transcription (once a file), voices by who speaks, ' +
        'translation, Dub & sync, fixes, a last check, files. Spends ElevenLabs credits up to creditLimit. Only after the user has seen ' +
        'dhvani_batch_plan and said yes. Returns a batchId at once and works on in Dhvani, also after the chat is closed. Call it once with ' +
        'everything, never one call a file. The dubs of several AI apps can run together. Files go in a DHVANI folder beside each source; nothing is replaced.',
      inputSchema: {
        files: FILES,
        languages: LANGUAGES,
        leaveOut: LEAVE_OUT,
        creditLimit: z.number().int().positive().describe('Most ElevenLabs credits this may take, as the user agreed.'),
        checkWords: z.boolean().default(false).describe('Stop after each translation until the user has read it.'),
        readAgain: z.boolean().default(true),
        make: z.array(z.enum(['mp4', 'wav', 'srt', 'project'])).min(1).default(['mp4', 'wav', 'srt', 'project']).describe('Kinds of file to make for each dub.'),
        menVoice: z.string().optional().describe('Voice id (dhvani_voices) for the man heard most; only when the user chose it.'),
        womenVoice: z.string().optional().describe('Voice id for the woman heard most; only when the user chose it.'),
        mainVoice: z.string().optional().describe('Voice id for a main speaker nobody could tell apart; only when the user chose it.'),
      },
      annotations: PAID,
    },
    tool(async ({ creditLimit, checkWords, readAgain, make, menVoice, womenVoice, mainVoice, ...asked }) => {
      await queue();
      const files = await orderFiles(asked);
      const options = { ask: checkWords, retake: readAgain, kinds: make, limit: Math.min(creditLimit, budgetState().remaining ?? Infinity) || creditLimit, men: menVoice, women: womenVoice, mainVoice };
      const plan = await api('/batch/estimate', { method: 'POST', json: { files, options } });
      const problems = plan.files.filter((f) => f.problem);
      if (problems.length) throw new Error(`Nothing was started. ${problems.map((f) => f.problem).join(' ')}`);
      if (plan.creditsLeft !== null && plan.credits > plan.creditsLeft) throw new Error(`Nothing was started: this needs about ${plan.credits} ElevenLabs credits and ${plan.creditsLeft} are left.`);
      if (plan.credits > creditLimit) throw new Error(`Nothing was started: this needs about ${plan.credits} credits, over the limit of ${creditLimit}. Ask the user for a higher limit or fewer dubs.`);
      return charged(plan.credits, `${plan.dubs} dubs`, async () => {
        const { batch } = await api('/batch/start', { method: 'POST', json: { files, options, client: clientLabel() } });
        const { order, already } = batch.started;
        return text({
          ...orderReport(batch, order),
          ...(already > 0 && { note: `${already} of them ${already === 1 ? 'is' : 'are'} being made already and not made twice.` }),
          creditBudget: budgetState(),
          next: 'Started. It works by itself in Dhvani, which must stay open; the chat may be closed. Follow it with dhvani_batch_status.',
        });
      });
    })
  );

  server.registerTool(
    'dhvani_batch_status',
    {
      title: 'How many dubs are ready',
      description:
        'Dub many: how far each dub of a batch is. Without batchId, the last batch this app started. With waitSeconds it waits, ' +
        'sending progress, until the batch is finished, needs the user, or the time is up. Free.',
      inputSchema: { batchId: z.string().optional(), waitSeconds: z.number().int().min(0).max(600).default(0).describe('About 50 suits most apps.') },
      annotations: FREE,
    },
    tool(async ({ batchId, waitSeconds }, extra) => {
      const progress = progressFor(extra);
      const until = Date.now() + waitSeconds * 1000;
      let report = await reportOf(batchId);
      while (report.state === 'working' && Date.now() < until && !extra?.signal?.aborted) {
        await progress(`${report.ready} of ${report.of} dubs ready`, (report.ready / Math.max(1, report.of)) * 100);
        await sleep(Math.min(WAIT_STEP_MS, Math.max(100, until - Date.now())));
        report = await reportOf(report.batchId);
      }
      return text({ ...report, next: NEXT[report.state] });
    })
  );

  server.registerTool(
    'dhvani_batch_results',
    {
      title: 'Files of many dubs',
      description:
        'Dub many: the files of every finished dub of a batch (MP4, WAV, SRT, project), why any stopped, and the lines Dhvani is not ' +
        'sure of, with the original and the dub, for the user to hear. The user can also hear them in Dhvani: Dub many → To hear. Free.',
      inputSchema: { batchId: z.string().optional() },
      annotations: FREE,
    },
    tool(async ({ batchId }) => {
      const report = await reportOf(batchId, { lines: true });
      return text({ ...report, next: report.linesToHear ? 'Give the user the folders and list the lines to hear. Never say a line is right yourself: only the user can, after hearing it.' : NEXT[report.state] });
    })
  );

  server.registerTool(
    'dhvani_batch_words',
    {
      title: 'Read or change a translation before it is voiced',
      description:
        'Dub many started with checkWords: the lines of one translated dub, original and translation. With `changes` it puts in new words ' +
        'for lines, only those the user asked for. Voicing starts with dhvani_batch_control approve_words. Free.',
      inputSchema: { dubId: z.string(), changes: z.array(z.object({ id: z.string(), words: z.string().min(1) })).optional().describe('Line id and its new words.') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    tool(async ({ dubId, changes }) => {
      const at = `/batch/dubs/${encodeURIComponent(dubId)}/words`;
      const words = changes?.length ? await api(at, { method: 'PUT', json: { words: Object.fromEntries(changes.map((c) => [c.id, c.words])) } }) : await api(at);
      return text(words);
    })
  );

  server.registerTool(
    'dhvani_batch_control',
    {
      title: 'Steer many dubs',
      description:
        'Dub many, when the user asks: "approve_words" (all waiting translations of the batch, or one dubId), "retry" a stopped dub (with a voice ' +
        'id when it had no voice), "leave_out" one dub, "raise_limit" to creditLimit, "pause" and "resume" (everything in Dub many), "stop" what is ' +
        'not made yet of this batch (finished dubs stay), "sounds_right" for a line the user has heard, "read_again" for a line (the same words; a few ' +
        'credits). Retry, raise_limit, approve_words and read_again go on spending credits within the limit.',
      inputSchema: {
        action: z.enum(['approve_words', 'retry', 'leave_out', 'raise_limit', 'pause', 'resume', 'stop', 'sounds_right', 'read_again']),
        batchId: z.string().optional(),
        dubId: z.string().optional(),
        line: z.string().optional().describe('The line from dhvani_batch_results, for sounds_right and read_again.'),
        creditLimit: z.number().int().positive().optional(),
        menVoice: z.string().optional(),
        womenVoice: z.string().optional(),
        mainVoice: z.string().optional(),
      },
      annotations: { ...PAID, destructiveHint: true },
    },
    tool(async ({ action, batchId, dubId, line, creditLimit, menVoice, womenVoice, mainVoice }) => {
      const report = await reportOf(batchId);
      if (dubId && !report.dubs.some((d) => d.dubId === dubId)) throw new Error(`There is no dub ${dubId} in this batch. dhvani_batch_status lists them.`);
      const needDub = () => {
        if (!dubId) throw new Error(`Say which dub (dubId) to ${action.replace('_', ' ')}.`);
        return `/batch/dubs/${encodeURIComponent(dubId)}`;
      };
      const needLine = () => {
        if (!line) throw new Error('Say which line, as dhvani_batch_results gives it.');
        return { key: line };
      };
      const post = (route, json = {}) => api(route, { method: 'POST', json });
      const work = {
        // Only this batch's: another app's translations wait for their own user.
        approve_words: () => post('/batch/allow', { ids: dubId ? [dubId] : report.dubs.map((d) => d.dubId) }),
        retry: () => post(`${needDub()}/retry`, { voices: { men: menVoice, women: womenVoice, mainVoice } }),
        leave_out: () => post(`${needDub()}/skip`),
        raise_limit: () => {
          if (!creditLimit) throw new Error('Give the new creditLimit the user agreed to.');
          // The ceiling of dhvani_credit_limit holds here too.
          const { remaining } = budgetState();
          if (remaining !== null && creditLimit - (report.creditLimit ?? 0) > remaining) throw new Error(`Over the credit limit the user set for this chat: ${remaining} credits are left of it. Ask the user, then dhvani_credit_limit.`);
          return post('/batch/limit', { order: report.batchId, limit: creditLimit });
        },
        pause: () => post('/batch/pause'),
        resume: () => post('/batch/resume'),
        stop: () => post(`/batch/orders/${encodeURIComponent(report.batchId)}/stop`),
        sounds_right: () => post(`${needDub()}/right`, needLine()),
        read_again: () => post(`${needDub()}/read`, needLine()),
      }[action];
      await work();
      const now = await reportOf(report.batchId);
      return text({ ...now, next: NEXT[now.state] });
    })
  );
}
