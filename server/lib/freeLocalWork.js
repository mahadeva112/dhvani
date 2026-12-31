/*
 * Requests the backend's limit of so many a minute does not count: work done on
 * this computer alone, which reaches no provider and costs nothing.
 */

// Spelling lookups fire on every keystroke and would exhaust the budget meant for AI calls.
// Progress polls (GET …/jobs/:id) are free local reads; a continuous-read dub runs two
// 700 ms pollers (~170 a minute), which alone used up the budget and failed long dubs.
// Line-by-line voice change fetches each changed clip (GET /sync/audio/:id) beside its
// POST, ~90 a minute each, and timeline edits render locally ~60 a minute; neither
// reaches a provider, so only the paid POST counts.
export const freeLocalWork = (req) =>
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
  // A clip's masks and Motion's effects on the video: its frames go to the page and back a few at a time
  // (ten seconds of 1080p is over a hundred PUTs), so an MP4 stopped here half made. Local too.
  /^\/video-export\/[^/]+\/effects\/[^/]+$/.test(req.path) ||
  (req.method === 'GET' && /\/jobs\/[^/]+(\/result)?$/.test(req.path)) ||
  (req.method === 'GET' && /^\/sync\/audio\/[^/]+$/.test(req.path)) ||
  // How far an AI part's download is, asked while it comes; its words in English go to a provider, and count.
  (req.method === 'GET' && req.path.startsWith('/ai-models/')) ||
  // An open original is read a stretch at a time (hundreds of Ranges to draw a long one); never a provider.
  /^\/media\/originals(\/[^/]+(\/hold)?)?$/.test(req.path);
