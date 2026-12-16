import { ARCHIVE_DATA } from './archiveData.js';

/*
 * Archive names, the ILP way: the folder a finished dub is archived in and
 * the name of every file inside it, by the rules of "How to archive ILP
 * content". A port of ILP Archive Namer's engine (namer/engine.py and
 * namer/slug.py) so Dhvani and the Namer build the same names; the golden
 * examples in archiveNamer.test.js are the Namer's own.
 *
 * Shared by the page (the Archive window, the exports) and the server (which
 * checks every name before it writes a file).
 */

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const LEGAL_NAME = /^[A-Za-z0-9_-]+$/;
/** Windows' path limit is 260: room is left for the NAS path and the files inside. */
export const NAME_SOFT_LIMIT = 120;

export class SpecError extends Error {}

/* ------------------------------------------------------------------ slugs */

/** Characters the spec calls out, and the usual file-name offenders. */
export const FORBIDDEN = new Set(Array.from(`,.%'"()[]{}!?;:@#$^&*+=|\\/<>~\``));
/** Dropped with no word break, so a contraction stays one word. */
const ELIDED = new Set(Array.from("'’ʼ`´"));
const SPECIAL_TRANSLIT = { ß: 'ss', æ: 'ae', Æ: 'Ae', ø: 'o', Ø: 'O', œ: 'oe', Œ: 'Oe', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', þ: 'th', Þ: 'Th', ð: 'd', Ð: 'D' };
/** Branding at the end of a YouTube or Instagram title. */
const TRAILING_NOISE = /(\s*[|\-–—]\s*(sadhguru|sadguru|isha|isha foundation|shorts)\s*$)|(\s*#\w+)|(\s*\bsadhguru\b\s*$)/gi;

/** Any script brought down to plain letters as far as it goes. */
export const transliterate = (text) =>
  Array.from(text || '')
    .map((ch) => SPECIAL_TRANSLIT[ch] ?? ch.normalize('NFKD').replace(/\p{M}/gu, ''))
    .join('');

/** A fetched title without the channel's branding ("| Sadhguru", "#shorts"). Shown, never applied unseen. */
export const cleanTitle = (text) => {
  let prev = null;
  let cur = (text || '').trim();
  while (cur !== prev) {
    prev = cur;
    cur = cur.replace(TRAILING_NOISE, '').trim();
    cur = cur.replace(/^[|\-–—:· ]+|[|\-–—:· ]+$/g, '').trim();
  }
  return cur || (text || '').trim();
};

const isUpper = (s) => /\p{Lu}/u.test(s) && s === s.toUpperCase();

/** Mostly capitals: the inner capitals carry no meaning. */
const looksShouty = (text) => {
  const letters = Array.from(text).filter((c) => /\p{L}/u.test(c));
  if (letters.length < 4) return false;
  return letters.filter((c) => /\p{Lu}/u.test(c)).length / letters.length > 0.6;
};

/** First letter up; a short acronym (USA, GM) kept unless the whole title shouts. */
const capWord = (word, shouty) => {
  if (!word) return '';
  if (!shouty && isUpper(word) && word.length <= 4) return word;
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
};

/** "A lesson from Guru Nanak" -> "A-Lesson-From-Guru-Nanak". Hyphens already in the title stay word breaks. */
export const slugify = (title, forceTitleCase = false) => {
  let text = transliterate(title || '');
  const shouty = forceTitleCase || looksShouty(text);
  text = Array.from(text).filter((c) => !ELIDED.has(c)).join('');
  text = Array.from(text)
    .map((c) => (FORBIDDEN.has(c) || /\s/.test(c) || c === '_' ? ' ' : c))
    .join('');
  text = text.replace(/[^A-Za-z0-9-]/g, ' ');
  const parts = [];
  for (const chunk of text.split(/\s+/)) {
    for (const piece of chunk.split('-')) if (piece) parts.push(capWord(piece, shouty));
  }
  return parts.join('-').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
};

/* ------------------------------------------------------------ the codes */

const channelBy = new Map(ARCHIVE_DATA.channels.map((c) => [c.code, c]));
const languageBy = new Map(ARCHIVE_DATA.languages.map((l) => [l.code, l]));

export const channels = ARCHIVE_DATA.channels;
export const departments = ARCHIVE_DATA.departments;
export const languages = ARCHIVE_DATA.languages;
/** The folders inside an archive folder ("Video Output", "Audio Output", ...). */
export const TEMPLATE = ARCHIVE_DATA.template;
export const TEMPLATE_FOLDERS = TEMPLATE.map((t) => t.name);
export const nasRoute = (category) => ARCHIVE_DATA.nas[category] ?? null;
export const languageName = (code) => languageBy.get(String(code || '').toLowerCase())?.name ?? null;

/**
 * What begins the folder name, before the language. IEC + YT is IECYT, while
 * SGYT already carries its platform (the spec's own examples).
 */
export const prefixFor = (channelCode, platform) => {
  const ch = channelBy.get(String(channelCode || '').toUpperCase());
  if (ch) return ch.prefix_literal;
  const code = String(channelCode || '').toUpperCase();
  const plat = String(platform || '').toUpperCase();
  return plat && !code.endsWith(plat) ? code + plat : code;
};

/** Dhvani's dub languages by their archive code ("Odia" -> "ori"). */
const DHVANI_LANGUAGE_CODES = {
  assamese: 'asm',
  bengali: 'ben',
  bangla: 'ben',
  gujarati: 'guj',
  hindi: 'hin',
  kannada: 'kan',
  malayalam: 'mal',
  marathi: 'mar',
  nepali: 'nep',
  odia: 'ori',
  oriya: 'ori',
  punjabi: 'pan',
  tamil: 'tam',
  telugu: 'tel',
  english: 'eng',
};
/** The archive languages Dhvani works in: its 12 dub languages and English, in the app's order. */
export const APP_LANGUAGE_CODES = [...new Set(Object.values(DHVANI_LANGUAGE_CODES))];
/** The archive's three-letter code for a dub language as Dhvani names it; '' when it has none. */
export const languageCode = (name) => {
  const key = String(name || '').trim().toLowerCase();
  if (DHVANI_LANGUAGE_CODES[key]) return DHVANI_LANGUAGE_CODES[key];
  const found = ARCHIVE_DATA.languages.find((l) => l.name.toLowerCase() === key || l.name.toLowerCase().startsWith(`${key} `));
  return found?.code ?? '';
};

/* ------------------------------------------------------------- pieces */

export const fmtDate = (iso) => {
  if (!iso) throw new SpecError('Date is required');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso).trim());
  if (!m) throw new SpecError(`Date must be yyyy-mm-dd, got "${iso}"`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const when = new Date(Date.UTC(y, mo - 1, d));
  if (mo < 1 || mo > 12 || when.getUTCDate() !== d || when.getUTCMonth() !== mo - 1) throw new SpecError(`Not a real date: ${iso}`);
  return `${String(d).padStart(2, '0')}-${MONTHS[mo - 1]}-${y}`;
};

export const fmtMonthYear = (iso) => {
  if (!iso) throw new SpecError('Month is required');
  const m = /^(\d{4})-(\d{2})/.exec(String(iso).trim());
  if (!m) throw new SpecError(`Month must be yyyy-mm, got "${iso}"`);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) throw new SpecError(`Month out of range: ${iso}`);
  return `${MONTHS[mo - 1]}-${Number(m[1])}`;
};

const normLang = (code) => {
  const c = String(code || '').trim().toLowerCase();
  if (!/^[a-z]{3}$/.test(c)) throw new SpecError(`Language code must be exactly 3 lowercase letters, got "${c}"`);
  return c;
};
/** #4 and #7 write the language as "Tel", not "tel". */
const langTitle = (code) => {
  const c = normLang(code);
  return c[0].toUpperCase() + c.slice(1);
};

const normVideoId = (vid) => {
  const v = String(vid || '').trim();
  if (!v) throw new SpecError('Video ID is required');
  if (!/^[A-Za-z0-9_-]+$/.test(v)) throw new SpecError(`Video ID may only contain letters, digits, hyphen and underscore (got "${v}")`);
  return v;
};

const needSlug = (title, force, label = 'Title') => {
  const slug = slugify(title, force);
  if (!slug) throw new SpecError(`${label} is required (and must contain letters or digits)`);
  return slug;
};

const part = (label, text, field = null) => ({ kind: 'part', label, text: String(text), field });
const sep = (text = '_') => ({ kind: 'sep', label: '', text, field: null });
export const joined = (segments) => segments.map((s) => s.text).join('');

/* ---------------------------------------------------- the categories */

const ytStyle = (f) => {
  const lang = normLang(f.lang);
  const prefix = prefixFor(f.channel, f.platform);
  if (!prefix) throw new SpecError('Channel code is required');
  return [
    part('channel + lang', prefix + lang, 'channel'),
    sep(),
    part('video code', normVideoId(f.video_id), 'video_id'),
    sep(),
    part('title', needSlug(f.title, f.force_title_case), 'title'),
    sep(),
    part('created', fmtDate(f.date), 'date'),
  ];
};

const deptCode = (raw, example) => {
  const dept = String(raw || '').trim().toUpperCase();
  if (!/^[A-Z]{3,4}$/.test(dept)) throw new SpecError(`Department code must be 3 uppercase letters (e.g. ${example})`);
  return dept;
};

const BUILDERS = {
  dubbed_yt: ytStyle,
  other_channel_yt: ytStyle,
  unlisted_yt: (f) => [
    part('channel + lang', prefixFor(f.channel || 'SGL', f.platform || 'YT') + normLang(f.lang), 'channel'),
    sep(),
    part('video made', fmtDate(f.video_made_date), 'video_made_date'),
    sep(),
    part('title', needSlug(f.title, f.force_title_case), 'title'),
    sep(),
    part('created', fmtDate(f.date), 'date'),
  ],
  department: (f) => [
    part('department', deptCode(f.department, 'IPC, HYS'), 'department'),
    sep(),
    part('title', needSlug(f.title, f.force_title_case), 'title'),
    sep(),
    part('language', langTitle(f.lang), 'lang'),
    sep(),
    part('created', fmtDate(f.date), 'date'),
  ],
  sg_exclusive: (f) => {
    const lang = normLang(f.lang);
    const code = String(f.exclusive_code || '').trim();
    if (!/^\d{1,4}$/.test(code)) throw new SpecError('Exclusive video code must be 1-4 digits (it is zero-padded to 4)');
    const series = needSlug(f.series, f.force_title_case, 'Series name');
    const title = needSlug(f.title, f.force_title_case, 'Episode title');
    const ep = String(f.episode || '').trim();
    if (ep && !/^\d{1,3}$/.test(ep)) throw new SpecError('Episode number must be digits');
    const middle = ep ? `${series}-Ep-${String(Number(ep)).padStart(2, '0')}-${title}` : `${series}-${title}`;
    return [part('series + lang', `SGEX${lang}`, 'lang'), part('exclusive code', code.padStart(4, '0'), 'exclusive_code'), sep(), part('series / episode / title', middle, 'series')];
  },
  instagram: (f) => ytStyle({ ...f, channel: f.channel || 'SGIG', platform: f.platform || 'IG' }),
  satsang: (f) => {
    const my = fmtMonthYear(f.month);
    const lng = langTitle(f.lang);
    const kind = String(f.satsang_kind || 'video').trim();
    const title = needSlug(f.title, f.force_title_case);
    const tail = [sep(), part('title', title, 'title'), sep(), part('language', lng, 'lang')];
    if (kind === 'video') return [part('satsang month', `Satsang-${my}-Video`, 'month'), ...tail];
    if (kind === 'audio_quote') return [part('satsang month', `Satsang-${my}-Audio-Quote`, 'month'), ...tail];
    if (kind === 'audio_gm') {
      const strand = needSlug(f.gm_strand, f.force_title_case, 'Meditation name');
      return [part('satsang month', `Satsang-${my}-Audio`, 'month'), sep(), part('guided meditation', 'GM', 'satsang_kind'), sep(), part('meditation', strand, 'gm_strand'), ...tail];
    }
    throw new SpecError(`Unknown satsang type "${kind}"`);
  },
  dept_backup: (f) => [part('backup', 'Department-Backup'), sep('-'), part('department', deptCode(f.department, 'ILP'), 'department'), sep('-'), part('month', fmtMonthYear(f.month), 'month')],
};

const F_LANG = { key: 'lang', label: 'Language', type: 'lang', required: true };
const F_TITLE = { key: 'title', label: 'Video title in English', type: 'text', required: true };
const F_DATE = { key: 'date', label: 'Date the dubbed video was made', type: 'date', required: true };
const F_VID = { key: 'video_id', label: 'Video link or code', type: 'video_url', required: true };

/** The eight categories of the spec, in its order. `files`: whether finished files go inside. */
export const CATEGORIES = [
  {
    id: 'dubbed_yt',
    label: 'Dubbed YouTube video (Sadhguru / Isha Foundation)',
    ref: '#1',
    example: 'SGYThin_xVbcVQApKig_A-Lesson-From-Guru-Nanak_09-Jul-2021',
    fields: [{ key: 'channel', label: 'Channel', type: 'channel', required: true, default: 'SGYT', platforms: ['YT'] }, F_LANG, F_VID, F_TITLE, F_DATE],
    files: true,
  },
  {
    id: 'other_channel_yt',
    label: 'Other official Isha channel / self-created',
    ref: '#2',
    example: 'IECYThin_xVbcVQApKig_Take-Charge-Of-Your-Life_07-Apr-2019',
    fields: [{ key: 'channel', label: 'Channel', type: 'channel', required: true, default: 'IEC' }, F_LANG, F_VID, F_TITLE, F_DATE],
    files: true,
  },
  {
    id: 'unlisted_yt',
    label: 'YouTube video whose original is unlisted',
    ref: '#3',
    example: 'SGLYThin_12-Mar-2021_A-Lesson-From-Guru-Nanak_09-Jul-2021',
    fields: [
      { key: 'channel', label: 'Channel', type: 'channel', required: true, default: 'SGL' },
      F_LANG,
      { key: 'video_made_date', label: 'Date the video was made (its code)', type: 'date', required: true },
      F_TITLE,
      F_DATE,
    ],
    files: true,
  },
  {
    id: 'department',
    label: 'Video requested by a department',
    ref: '#4',
    example: 'IPC_How-To-Meditate_Tel_03-Oct-2022',
    fields: [
      { key: 'department', label: 'Department', type: 'department', required: true },
      { key: 'title', label: 'Video title in English', type: 'text', required: true },
      F_LANG,
      { key: 'date', label: 'Date the video was made', type: 'date', required: true },
    ],
    files: true,
  },
  {
    id: 'sg_exclusive',
    label: 'Sadhguru Exclusive video',
    ref: '#5',
    example: 'SGEXhin0040_Realized-Beings-Ep-04-The-Rascal-Saint',
    fields: [
      F_LANG,
      { key: 'exclusive_code', label: 'Exclusive video code', type: 'text', required: true, placeholder: '0040' },
      { key: 'series', label: 'Series name', type: 'text', required: true, placeholder: 'Realized Beings' },
      { key: 'episode', label: 'Episode number', type: 'text', required: false, placeholder: '4' },
      { key: 'title', label: 'Episode title', type: 'text', required: true, placeholder: 'The Rascal Saint' },
    ],
    files: true,
  },
  {
    id: 'instagram',
    label: 'Instagram reel / post',
    ref: '#6',
    example: 'SGIGhin_CgTjVwqFBTQ_Keep-This-In-Mind-For-Your-Next-Meal_07-Apr-2019',
    fields: [
      { key: 'channel', label: 'Instagram account', type: 'channel', required: true, default: 'SGIG', platforms: ['IG'] },
      F_LANG,
      { key: 'video_id', label: 'Reel link or code', type: 'video_url', required: true },
      { key: 'title', label: 'Video description (from the caption)', type: 'text', required: true },
      F_DATE,
    ],
    files: true,
  },
  {
    id: 'satsang',
    label: 'Satsang video / audio',
    ref: '#7',
    example: 'Satsang-Jun-2022-Audio_GM_Chitshakti_Meditation-Peace_Tel',
    fields: [
      {
        key: 'satsang_kind',
        label: 'Item type',
        type: 'select',
        required: true,
        default: 'video',
        options: [
          { value: 'video', label: 'Video' },
          { value: 'audio_quote', label: 'Audio quote' },
          { value: 'audio_gm', label: 'Audio - guided meditation' },
        ],
      },
      { key: 'month', label: 'Satsang month', type: 'month', required: true },
      { key: 'gm_strand', label: 'Meditation name', type: 'text', required: false, placeholder: 'Chitshakti', showIf: { satsang_kind: 'audio_gm' } },
      { key: 'title', label: 'Title', type: 'text', required: true, placeholder: 'What Is Grace' },
      F_LANG,
    ],
    files: true,
  },
  {
    id: 'dept_backup',
    label: 'Department backup',
    ref: 'backup',
    example: 'Department-Backup-ILP-Sep-2021',
    fields: [
      { key: 'department', label: 'Department', type: 'department', required: true, default: 'ILP' },
      { key: 'month', label: 'Backup month', type: 'month', required: true },
    ],
    files: false,
  },
];
export const categoryById = (id) => CATEGORIES.find((c) => c.id === id) ?? null;

/* ------------------------------------------------------- validation */

const MONTH_SET = new Set(MONTHS);
const capsExempt = (token, opaque) => opaque.has(token) || /^[a-z]{3}$/.test(token) || /^\d+$/.test(token) || MONTH_SET.has(token);

/** The spec's hard rules on a finished name: [{ level: 'error' | 'warning', message, rule }]. */
export const validateName = (name, category = null, opaqueList = [], checkCaps = true) => {
  const opaque = new Set(opaqueList.filter(Boolean));
  const issues = [];
  const add = (level, message, rule) => issues.push({ level, message, rule });
  if (!name) {
    add('error', 'Name is empty', 'non-empty');
    return issues;
  }
  if (name.includes(' ')) add('error', 'Contains a space - spaces are not allowed anywhere', 'no-spaces');
  const bad = [...new Set(Array.from(name).filter((c) => FORBIDDEN.has(c)))].sort();
  if (bad.length) add('error', `Contains forbidden character(s): ${bad.join(' ')}`, 'only-hyphen-underscore');
  const others = [...new Set(Array.from(name).filter((c) => !/[A-Za-z0-9_-]/.test(c) && !bad.includes(c) && c !== ' '))].sort();
  if (others.length) add('error', `Contains character(s) outside A-Z a-z 0-9 - _ : ${others.join(' ')}`, 'only-hyphen-underscore');
  if (checkCaps) {
    for (const token of name.split(/[_-]/).slice(1)) {
      if (!token || capsExempt(token, opaque)) continue;
      if (/\p{Ll}/u.test(token[0])) {
        add('warning', `"${token}" starts with a lowercase letter - every letter after a hyphen or underscore should be capital`, 'capital-after-separator');
        break;
      }
    }
  }
  if (/--|__|_-|-_/.test(name)) add('warning', 'Doubled or mixed separators', 'single-separator');
  if ('-_'.includes(name[0]) || '-_'.includes(name[name.length - 1])) add('error', 'Starts or ends with a separator', 'no-edge-separator');
  if (name.length > NAME_SOFT_LIMIT) add('warning', `${name.length} characters - long names risk the Windows 260-character path limit`, 'path-length');
  if (category === 'instagram' && /\bIG_Output/.test(name)) add('error', "Never name the MP4 'IG_Output' - Archives will reject it", 'output-prefix');
  return issues;
};

const segmentFlag = (text, opaque) => {
  if (!text) return null;
  if (text.includes(' ') || Array.from(text).some((c) => FORBIDDEN.has(c) || !/[A-Za-z0-9_-]/.test(c))) return 'error';
  for (const token of text.split(/[_-]/)) {
    if (!token || capsExempt(token, opaque)) continue;
    if (/\p{Ll}/u.test(token[0])) return 'warning';
  }
  return null;
};

/* --------------------------------------------------------- the files */

/**
 * The files that go inside a video folder (spec 1.1 - 1.5), plus Dhvani's own
 * project file. `role`: what Dhvani saves there.
 */
export const innerFiles = (slug, lang, voices = 1) => {
  const code = normLang(lang);
  const out = [];
  for (let n = 1; n <= Math.max(1, Math.min(Math.round(voices) || 1, 12)); n++) {
    out.push({ role: `voice${n}`, label: `Voice ${n}`, name: `Voice${n}_${slug}_${code}.wav`, folder: 'Audio Output', mandatory: false });
  }
  out.push(
    { role: 'script', label: 'Script', name: `Script_${slug}_${code}.docx`, folder: 'SRT_Transcript', mandatory: false },
    { role: 'subtitles', label: 'Subtitles', name: `Subtitles_${slug}_${code}.srt`, folder: 'SRT_Transcript', mandatory: false },
    { role: 'output', label: 'Output MP4', name: `Output_${slug}_${code}.mp4`, folder: 'Video Output', mandatory: true },
    { role: 'project', label: 'Dhvani project', name: `Dhvani-Project_${slug}_${code}.dhvani`, folder: 'Audio Project', mandatory: false }
  );
  return out;
};

/**
 * Everything about one archive folder: its name in labelled pieces, what is
 * wrong with it, where on the NAS it goes, and the files inside. Throws
 * SpecError while a field is missing or wrong.
 */
export const buildArchive = (categoryId, fields, { voices = 1 } = {}) => {
  const cat = categoryById(categoryId);
  if (!cat) throw new SpecError(`Unknown category "${categoryId}"`);
  const segments = BUILDERS[cat.id](fields || {});
  const folder = joined(segments);
  const opaque = new Set([String(fields?.video_id || '').trim()].filter(Boolean));
  const issues = validateName(folder, cat.id, [...opaque]);
  let files = [];
  if (cat.files) {
    const slug = cat.id === 'sg_exclusive' ? folder.split('_').slice(1).join('_') : needSlug(fields.title, fields.force_title_case);
    files = innerFiles(slug, fields.lang, voices).map((f) => ({ ...f, issues: validateName(f.name.replace(/\.[^.]+$/, ''), cat.id, [...opaque]) }));
  }
  return {
    category: cat.id,
    folder,
    segments: segments.map((s) => (s.kind === 'part' ? { ...s, flag: segmentFlag(s.text, opaque) } : { ...s, flag: null })),
    issues,
    nas: nasRoute(cat.id),
    files,
    ok: !issues.some((i) => i.level === 'error'),
  };
};

/** The same, or the reason it can't be built yet. */
export const tryBuildArchive = (categoryId, fields, options) => {
  try {
    return { result: buildArchive(categoryId, fields, options), error: null };
  } catch (err) {
    if (err instanceof SpecError) return { result: null, error: err.message };
    throw err;
  }
};

/* --------------------------------------------------------- video links */

/** The video's code from a pasted link (or a bare code): { id, platform, channel }. */
export const extractVideoId = (raw) => {
  const text = String(raw || '').trim();
  if (!text) return { id: '', platform: '', channel: '' };
  const yt = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(text);
  if (yt) return { id: yt[1], platform: 'YT', channel: 'SGYT' };
  // The account name may sit before reel/: instagram.com/sadhgurutamil/reel/<code>/.
  const ig = /instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/.exec(text);
  if (ig) return { id: ig[1], platform: 'IG', channel: 'SGIG' };
  const fb = /facebook\.com\/.+?\/videos\/(\d+)/.exec(text);
  if (fb) return { id: fb[1], platform: 'FB', channel: 'SGFB' };
  return { id: text, platform: '', channel: '' };
};

/** A name the archive accepts for a file inside a folder: legal stem and an extension. */
export const legalFileName = (name) => {
  const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9]{2,8})$/.exec(String(name || ''));
  return Boolean(m);
};
