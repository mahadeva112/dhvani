import { cleanTitle, extractVideoId, languageCode } from './archiveNamer.js';
import { toDisplayName, toIsoCode } from './languages.js';

/**
 * A ClickUp task from the team's Monthly Calendar, read into what Dhvani
 * needs to start a dub: the original video's link, the kind of video, the
 * translated script's Drive folder, the dub language and the archive name.
 *
 * Fields are found by name, not id, so a list copied for another language
 * ("Logs (Tamil)", "Video title (Tamil)") reads the same way.
 */

const fieldByName = (task, test) => (task.custom_fields || []).find((f) => test(String(f.name || '').trim()));

/** A custom field's value as text: a dropdown gives its picked option's name. */
export const fieldText = (field) => {
  if (!field) return '';
  const v = field.value;
  if (v === undefined || v === null) return '';
  if (field.type === 'drop_down') {
    if (typeof v === 'object' && v.name) return String(v.name);
    const options = field.type_config?.options || [];
    const picked = options.find((o) => o.id === v || o.orderindex === v || String(o.orderindex) === String(v));
    return picked ? String(picked.name) : '';
  }
  if (typeof v === 'object') return String(v.name ?? v.value ?? '');
  return String(v);
};

/**
 * The language in a field's name: "Logs (Hindi)" → Hindi; "(ILP)", "(Description)" are not languages.
 * Other spellings come back under Dhvani's own name ("Oriya" or "ODIA" → Odia, "Bangla" → Bengali),
 * so the dub language is one the app knows.
 */
const nameLanguage = (field) => {
  const m = /\(([A-Za-z]+)\)\s*$/.exec(String(field?.name || ''));
  const code = m && languageCode(m[1]);
  if (!code) return '';
  const written = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  return toIsoCode(written) ? written : toDisplayName(code, written);
};

/**
 * The language a task is dubbed into, from its "(Hindi)"-style field names.
 *
 * A view can carry every language's fields on every task ("Logs (Marathi)"
 * left empty on a Hindi task), so the fields that hold something decide: the
 * language most of them name. Empty ones count only when nothing is filled.
 */
export const taskLanguage = (task) => {
  const count = (fields) => {
    const tally = new Map();
    for (const f of fields) {
      const lang = nameLanguage(f);
      if (lang) tally.set(lang, (tally.get(lang) ?? 0) + 1);
    }
    return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  };
  const all = task.custom_fields || [];
  return count(all.filter((f) => fieldText(f).trim())) || count(all);
};

/** A field by name, the task's own language first: "Logs (Hindi)" over an empty "Logs (Marathi)". */
const fieldFor = (task, language, test) => {
  const matches = (task.custom_fields || []).filter((f) => test(String(f.name || '').trim()));
  return (
    matches.find((f) => language && nameLanguage(f) === language) ??
    matches.find((f) => fieldText(f).trim()) ??
    matches.find((f) => !nameLanguage(f)) ??
    matches[0]
  );
};

/** "2026 ko apna..." titles come after a ━━ line; the English title is before it. */
const firstBlock = (text) => String(text || '').split(/\n?━{4,}\n?/)[0].trim();

/** The English title from the task name, without the " | Sadhguru - YouTube" tails people paste in. */
export const englishTitle = (name) =>
  String(name || '')
    .replace(/\s*-\s*YouTube\s*$/i, '')
    // "Title | Guest & Sadhguru": the title is before the first bar.
    .split(/\s+\|\s+/)[0]
    .replace(/\s*[-–]\s*Sg\.?\s*$/i, '')
    .trim();

/** The date a ClickUp ms timestamp falls on, as YYYY-MM-DD in local time. */
const isoDay = (ms) => {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  const d = new Date(n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * The archive a task starts with: YouTube long videos and shorts as #1 Dubbed
 * YouTube, reels as #6 Instagram. The date is left for the archive's own
 * default (the day the dub is made).
 */
export const taskArchive = ({ video, kind, title, language }) => {
  const lang = languageCode(language) || '';
  if (video.platform === 'IG' || /reel/i.test(kind)) {
    return { category: 'instagram', fields: { channel: 'SGIG', lang, video_id: video.id, title } };
  }
  return { category: 'dubbed_yt', fields: { channel: video.channel === 'SGYT' || !video.channel ? 'SGYT' : video.channel, lang, video_id: video.id, title } };
};

/** One task, read. `null` fields mean the task does not have them. */
export const readTask = (task) => {
  const link = fieldText(fieldByName(task, (n) => /^eng(lish)?\s*link$/i.test(n)));
  const kind = fieldText(fieldByName(task, (n) => /^video\s*type$/i.test(n)));
  const scriptLink = fieldText(fieldByName(task, (n) => /^script\s*link/i.test(n)));
  const language = taskLanguage(task);
  const logsField = fieldFor(task, language, (n) => /^logs\b/i.test(n));
  const titleField = fieldFor(task, language, (n) => /^video\s*title\s*\((?!description)/i.test(n));
  const thumbField = fieldFor(task, language, (n) => /^thumb?n?ail\s*text/i.test(n));
  const video = extractVideoId(link);
  const title = cleanTitle(englishTitle(task.name));
  const localTitle = (() => {
    const text = fieldText(titleField);
    const after = text.split(/━{4,}/)[1] || '';
    const first = after.replace(/^\s*[A-Za-z]+:\s*/m, '').split('\n').map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim()).find(Boolean);
    return first || '';
  })();
  return {
    id: String(task.id),
    name: String(task.name || ''),
    url: String(task.url || `https://app.clickup.com/t/${task.id}`),
    status: String(task.status?.status ?? task.status ?? ''),
    statusColor: String(task.status?.color ?? ''),
    due: isoDay(task.due_date),
    listId: String(task.list?.id || ''),
    kind,
    link,
    video,
    scriptLink,
    language,
    englishTitle: firstBlock(englishTitle(task.name)),
    localTitle,
    thumbnailText: fieldText(thumbField),
    logsFieldId: logsField ? String(logsField.id) : '',
    logs: fieldText(logsField),
    archive: taskArchive({ video, kind, title, language }),
  };
};

/** A log line in the team's style: "[13 Dec 16:40] 🎙 Dub done → name". */
export const logLine = (text, at = new Date()) => {
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][at.getMonth()];
  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  return `[${at.getDate()} ${mon} ${hh}:${mm}] ${String(text).trim()}`;
};

/** The Logs field with `line` on top, newest first as the list keeps it. */
export const withLogLine = (logs, line) => (String(logs || '').trim() ? `${line}\n${String(logs).trim()}` : line);
