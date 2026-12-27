// First, so every outbound connection trusts the OS certificate store.
import { systemCertificateCount, proxyInUse } from './lib/network.js';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { config, ROOT_DIR, CONFIG_DIR, CONFIG_FILE, keySource, translationSetup } from './env.js';
import { logger } from './logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { settingsRouter } from './routes/settings.js';
import { pipelineRouter } from './routes/pipeline.js';
import { transcriptionRouter } from './routes/transcription.js';
import { translationRouter } from './routes/translation.js';
import { elevenLabsRouter } from './routes/elevenlabs.js';
import { geminiRouter } from './routes/gemini.js';
import { screenTextRouter } from './routes/screenText.js';
import { archiveRouter } from './routes/archive.js';
import { clickupRouter } from './routes/clickup.js';
import { linkImportRouter } from './routes/linkImport.js';
import { sweepDownloads } from './lib/linkImport.js';
import { agentRouter } from './routes/agent.js';
import { batchRouter, openBatch } from './routes/batch.js';
import { cartesiaRouter } from './routes/cartesia.js';
import { transliterateRouter } from './routes/transliterate.js';
import { syncRouter } from './routes/sync.js';
import { usageRouter } from './routes/usage.js';
import { deliveryRouter } from './routes/delivery.js';
import { subtitlesRouter } from './routes/subtitles.js';
import { originalsRouter } from './routes/originals.js';
import { smallerVideoRouter } from './routes/smallerVideo.js';
import { videoAnalyseRouter } from './routes/videoAnalyse.js';
import { threeStepRouter } from './routes/threeStep.js';
import { learnedRouter } from './routes/learned.js';
import { memoryContext, memoryRouter } from './routes/memory.js';
import { openMemory } from './lib/memory.js';
import { formatsRouter } from './routes/formats.js';
import { madeEffectsRouter } from './routes/madeEffects.js';
import { openFormats } from './lib/formats.js';
import { openEffects } from './lib/madeEffects.js';
import { openLearnedLines } from './lib/learnedLines.js';
import { sweepSmaller } from './lib/smallerVideo.js';
import { davinciRouter } from './routes/davinci.js';
import { videoExportRouter } from './routes/videoExport.js';
import { videoToolsRouter } from './routes/videoTools.js';
import { mediaGenerationRouter } from './routes/mediaGeneration.js';
import { visualDirectorRouter } from './routes/visualDirector.js';
import { sayItRouter } from './routes/sayIt.js';
import { editChatRouter } from './routes/editChat.js';
import { storyRouter } from './routes/story.js';
import { regenerateRouter } from './routes/regenerate.js';
import { sweepOriginals } from './lib/originals.js';
import { ffmpegAvailable } from './lib/media.js';
import { openClipStore } from './lib/clipStore.js';

const app = express();

app.disable('x-powered-by');

// Trust only a loopback proxy, so `req.ip` cannot be spoofed by a client
// sending its own X-Forwarded-For header.
app.set('trust proxy', 'loopback');

/*
 * Security headers.
 *
 * The CSP is deliberately strict: the app has no third-party scripts and no
 * remote analytics. `connect-src 'self'` means that even if a dependency were
 * compromised, it could not exfiltrate a transcript to another host.
 * `mediaSrc` allows blob: for locally generated audio, and ElevenLabs'
 * voice-audition hosts: premade voices link to the storage.googleapis.com
 * CDN, but library and designed voices link to signed
 * api(.us|.eu.residency).elevenlabs.io/v1/voices/…/previews/audio URLs.
 */
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        /*
         * `'wasm-unsafe-eval'` lets the page compile WebAssembly, and nothing
         * else: no eval(), no new Function(). Text behind person runs
         * MediaPipe's selfie segmenter as WebAssembly on this computer
         * (services/personCutout.ts); without it the cutter never loads and
         * texts on T2 draw whole, in front of the speaker.
         */
        'script-src': ["'self'", "'wasm-unsafe-eval'"],
        // Vite injects inline styles; Tailwind's runtime does too.
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
        'img-src': ["'self'", 'data:', 'blob:'],
        'media-src': ["'self'", 'blob:', 'data:', 'https://storage.googleapis.com', 'https://*.elevenlabs.io'],
        /*
         * `blob:` is required, not a loosening: the app reads its own
         * generated audio back with fetch() before decoding it into an
         * AudioBuffer (see decodeAudioBlobUrl). Without it every voice
         * conversion ends in "Failed to fetch" after the audio has already
         * been produced. A blob: URL can only be minted by this page, so it
         * adds no exfiltration route.
         */
        'connect-src': ["'self'", 'blob:'],
        'worker-src': ["'self'", 'blob:'],
        'object-src': ["'none'"],
        'frame-ancestors': ["'none'"],
        'base-uri': ["'self'"],
        'form-action': ["'self'"],
        // Only meaningful over HTTPS; harmless on localhost.
        'upgrade-insecure-requests': config.isProduction ? [] : null,
      },
    },
    // Blob URLs for generated audio must stay readable by the page.
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    // HSTS would be wrong for a localhost app and can brick plain-HTTP access.
    hsts: false,
  })
);

app.use(
  compression({
    // Audio and video responses are already compressed; re-compressing wastes
    // CPU and breaks streaming responsiveness.
    filter: (req, res) => {
      const type = res.getHeader('Content-Type');
      if (typeof type === 'string' && /^(audio|video)\//.test(type)) return false;
      if (typeof type === 'string' && type.includes('x-ndjson')) return false;
      return compression.filter(req, res);
    },
  })
);

/*
 * CORS applies to the API only.
 *
 * Static assets are same-origin by definition, and running them through the
 * CORS check rejected the app's own stylesheet and module scripts — browsers
 * do send an Origin header for those.
 *
 * The server's own origins are always allowed, so a production build served by
 * this process works without anyone having to configure CORS_ORIGIN.
 */
const selfOrigins = new Set(
  ['localhost', '127.0.0.1', config.host].flatMap((host) =>
    host && host !== '0.0.0.0' ? [`http://${host}:${config.port}`] : []
  )
);

app.use(
  '/api',
  cors({
    origin: (origin, callback) => {
      // A same-origin fetch or a non-browser client sends no Origin header.
      if (!origin || selfOrigins.has(origin) || config.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Deny by answering without CORS headers rather than throwing, so the
      // browser reports a clean CORS failure instead of a 500.
      return callback(null, false);
    },
    allowedHeaders: ['Content-Type', 'x-elevenlabs-key', 'x-gemini-key', 'x-cartesia-key', 'x-dhvani-memory'],
    // Read by the app to say what was changed about a voice's saved stability.
    exposedHeaders: ['X-Dhvani-Stability-Adjustment'],
  })
);

// Cue lists for a long recording can be sizeable, hence the generous JSON limit.
app.use(express.json({ limit: '32mb' }));
// Which project a request is about, so what it asks an AI follows the memory for that one.
app.use('/api', memoryContext);
app.use(express.urlencoded({ extended: true, limit: '32mb' }));

/*
 * Rate limiting.
 *
 * This is a single-user local app, so the point is not to stop an attacker —
 * it is to stop a stuck retry loop in the UI from spending real money at the
 * provider. Health and settings are exempt so the setup screen stays usable.
 */
if (config.rateLimitPerMinute > 0) {
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: config.rateLimitPerMinute,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      // Spelling lookups fire on every keystroke and would exhaust the budget meant for AI calls.
      // Progress polls (GET …/jobs/:id) are free local reads; a continuous-read dub runs two
      // 700 ms pollers (~170 a minute), which alone used up the budget and failed long dubs.
      // Line-by-line voice change fetches each changed clip (GET /sync/audio/:id) beside its
      // POST, ~90 a minute each, and timeline edits render locally ~60 a minute; neither
      // reaches a provider, so only the paid POST counts.
      skip: (req) =>
        req.path === '/health' ||
        req.path === '/client-log' ||
        req.path === '/transliterate' ||
        req.path.startsWith('/settings') ||
        // Dub many: the window asks how far it is all along; what it sends to a provider goes by the paid routes.
        req.path === '/batch' ||
        req.path.startsWith('/batch/') ||
        // AI apps working in the window: each call is three local requests, and an answer turned away here had the window do its command twice.
        // What a command sends to a provider goes by the paid routes, which count.
        req.path.startsWith('/agent/app/') ||
        req.path === '/sync/edit/render' ||
        // MP4 export sends one PUT per caption picture (a 10-minute video has hundreds); all local ffmpeg work.
        (req.method === 'PUT' && /^\/video-export\/[^/]+\/files\/[^/]+$/.test(req.path)) ||
        (req.method === 'GET' && /\/jobs\/[^/]+(\/result)?$/.test(req.path)) ||
        (req.method === 'GET' && /^\/sync\/audio\/[^/]+$/.test(req.path)) ||
        // An open original is read a stretch at a time (hundreds of Ranges to draw a long one); never a provider.
        /^\/media\/originals(\/[^/]+(\/hold)?)?$/.test(req.path),
      message: {
        error: {
          message:
            'Too many requests to the local Dhvani backend in one minute. This usually means a ' +
            'retry loop. Wait a moment, or raise RATE_LIMIT_PER_MINUTE.',
          code: 'local_rate_limited',
          retryable: true,
        },
      },
    })
  );
}

app.use((req, _res, next) => {
  // An open original is read in hundreds of Ranges; only its upload and its closing are worth a line.
  const originalRead = req.method === 'GET' && req.path.startsWith('/api/media/originals/');
  if (!(req.method === 'GET' && req.path === '/api/batch') && req.path !== '/api/health' && req.path !== '/api/client-log' && !originalRead) logger.info(`${req.method} ${req.path}`);
  next();
});

app.use('/api', healthRouter);
app.use('/api', settingsRouter);
app.use('/api', pipelineRouter);
app.use('/api', transcriptionRouter);
app.use('/api', translationRouter);
app.use('/api', elevenLabsRouter);
app.use('/api', geminiRouter);
app.use('/api', cartesiaRouter);
app.use('/api', transliterateRouter);
app.use('/api', syncRouter);
app.use('/api', usageRouter);
app.use('/api', deliveryRouter);
app.use('/api', subtitlesRouter);
app.use('/api', originalsRouter);
app.use('/api', smallerVideoRouter);
app.use('/api', videoAnalyseRouter);
app.use('/api', threeStepRouter);
app.use('/api', learnedRouter);
app.use('/api', memoryRouter);
app.use('/api', formatsRouter);
app.use('/api', madeEffectsRouter);
app.use('/api', davinciRouter);
app.use('/api', videoExportRouter);
app.use('/api', videoToolsRouter);
app.use('/api', mediaGenerationRouter);
app.use('/api', visualDirectorRouter);
app.use('/api', sayItRouter);
app.use('/api', editChatRouter);
app.use('/api', storyRouter);
app.use('/api', regenerateRouter);
app.use('/api', screenTextRouter);
app.use('/api', archiveRouter);
app.use('/api', clickupRouter);
app.use('/api', linkImportRouter);
app.use('/api', agentRouter);
app.use('/api', batchRouter);
// Originals left by an app that quit with a project open: deleted in a minute unless a page still open holds them again.
void sweepOriginals().catch(() => {});
void sweepSmaller().catch(() => {});
void sweepDownloads().catch(() => {});

/*
 * In production the same process serves the built frontend, so the whole app is
 * one local origin with no separate dev server and no CORS surface.
 */
const distDir = path.join(ROOT_DIR, 'dist');
const hasBuild = fs.existsSync(path.join(distDir, 'index.html'));

if (hasBuild) {
  // Lets the desktop app read what a frozen page was running, for the log (see desktop/main.cjs).
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) res.setHeader('Document-Policy', 'include-js-call-stacks-in-crash-reports');
    next();
  });
  app.use(
    express.static(distDir, {
      // Hashed asset filenames are safe to cache forever; index.html is not.
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (/\.[0-9a-zA-Z_-]{8,}\.(js|css|woff2?|png|jpg|svg)$/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use('/api', notFoundHandler);
app.use(errorHandler);

// Voiced lines kept on disk, so a dub cut short resumes without paying for them again.
openClipStore(path.join(CONFIG_DIR, 'voiced-clips'));
// The user's own corrected lines, which new translations learn from.
openLearnedLines(path.join(CONFIG_DIR, 'learned-lines.json'));
// How the user works, told or seen (lib/memory.js).
openMemory(path.join(CONFIG_DIR, 'memory.json'));
// How whole videos are edited, by name (lib/formats.js).
openFormats(path.join(CONFIG_DIR, 'formats.json'));
openEffects(path.join(CONFIG_DIR, 'effects.json'));

const server = app.listen(config.port, config.host, () => {
  const url = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`;
  logger.success(`Dhvani ${config.version} listening on ${url}`);

  const keys = keySource();
  if (keys.elevenLabs === 'none') {
    logger.warn('No ElevenLabs API key — transcription and voice synthesis will fail.');
  }
  if (keys.gemini === 'none' && keys.gateway === 'none') {
    logger.warn('No Gemini API key and no LLM gateway — translation will fail.');
  }
  if (keys.elevenLabs === 'saved' || keys.gemini === 'saved' || keys.gateway === 'saved') {
    logger.info(`Using API keys saved at ${CONFIG_FILE}`);
  }

  if (systemCertificateCount) {
    logger.info(`Trusting ${systemCertificateCount} certificates from the system store as well as Node's own.`);
  }
  if (proxyInUse()) logger.info(`Outbound requests go through the system proxy ${proxyInUse()}.`);

  const translation = translationSetup();
  if (translation.mode === 'gateway') {
    logger.info(`Translation runs through the LLM gateway at ${translation.gatewayUrl}.`);
  }

  ffmpegAvailable().then((available) => {
    if (available) logger.info('ffmpeg detected — audio will be extracted from uploaded video.');
    else logger.warn('ffmpeg not found — video files will be uploaded to ElevenLabs as-is.');
  });

  // Dub many: what was left when the app closed goes on.
  openBatch().catch((err) => logger.error(`Dub many could not go on: ${err.message}`));

  if (hasBuild) logger.info(`Serving the production build from ${distDir}`);
  else logger.info(`No build found. Run the Vite dev server on port ${config.clientPort} for the UI.`);

  if (config.host === '0.0.0.0') {
    logger.warn(
      'HOST is 0.0.0.0, so this server is reachable from your network. Anyone who can reach it ' +
        'can spend your API credits. Keep it on 127.0.0.1 unless you have put auth in front of it.'
    );
  }
});

// Long uploads and long transcriptions must not be cut off by the default timeouts.
server.requestTimeout = 0;
server.headersTimeout = 0;
server.setTimeout(0);

let shuttingDown = false;
const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — shutting down.`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => logger.error('Unhandled rejection:', reason));
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception:', err?.stack || err);
  shutdown('uncaughtException');
});

export { app, server };
