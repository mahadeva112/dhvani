/**
 * Reads the rules of a user's own translation style (ownStyles.js) out of the
 * lines they corrected: what they keep changing, said once each, with a line
 * of theirs as the example. The model names the rule and says which line shows
 * it; the line itself is taken from the script here, so an example is always
 * the user's own words. A rule that points at no line is left out.
 */
import { lineWords } from './wordSwaps.js';
import { cleanRule } from './ownStyles.js';

/** The most rules one reading gives. */
export const READ_RULES = 8;
const MAX_CORRECTIONS = 90;
/** Of those, lines where only the punctuation changed. */
const MAX_MARKS = 12;
const MAX_LINES = 40;
const MAX_CHARS = 16_000;

/** Up to `most` of `list`, spread over the whole of it, within `room` letters. */
const spread = (list, most, room, size) => {
  const step = Math.max(1, list.length / most);
  const out = [];
  let left = room;
  for (let i = 0; i < list.length && out.length < most; i += step) {
    const item = list[Math.floor(i)];
    if (size(item) > left) continue;
    left -= size(item);
    out.push(item);
  }
  return out;
};

/** What the reader is shown of a style's sentences: the corrected ones as c1, c2…, and some it holds without a first version as s1, s2… */
export const rulesMaterial = (pairs) => {
  const size = ({ english, was = '', line }) => english.length + was.length + line.length;
  // A correction of one word in a long sentence says less than a sentence said anew, but both say something: all kinds stay.
  const reworded = (p) => lineWords(p.was).join(' ') !== lineWords(p.line).join(' ');
  const changed = pairs.filter((p) => p.was);
  const marks = spread(changed.filter((p) => !reworded(p)), MAX_MARKS, MAX_CHARS / 8, size);
  const corrected = [...spread(changed.filter(reworded), MAX_CORRECTIONS - marks.length, MAX_CHARS, size), ...marks];
  const lines = spread(pairs.filter((p) => !p.was), corrected.length >= 20 ? 15 : MAX_LINES, MAX_CHARS / 2, size);
  return {
    corrections: corrected.map((p, i) => ({ ...p, id: `c${i + 1}` })),
    lines: lines.map((p, i) => ({ ...p, id: `s${i + 1}` })),
  };
};

export const rulesPrompt = (language, { corrections, lines }, have = []) => `You study how one person writes ${language} dubbing scripts, so that a translator can write as they do.
${corrections.length ? `
CORRECTIONS: "first" is what a translator wrote, "theirs" is what this person made of it. What they change again and again is their style.
${JSON.stringify(corrections.map(({ id, english, was, line }) => ({ id, english, first: was, theirs: line })), null, 1)}
` : ''}${lines.length ? `
LINES THEY APPROVED as they stand:
${JSON.stringify(lines.map(({ id, english, line }) => ({ id, english, theirs: line })), null, 1)}
` : ''}${have.length ? `
RULES THEY HAVE ALREADY (never give one of these again, in other words either):
${have.map((rule) => `- ${rule.title}${rule.say ? `: ${rule.say}` : ''}`).join('\n')}
` : ''}
Write the rules of their style, at most ${READ_RULES}, the one seen most often first. A rule has to be:
- about manner: how whole or how short a sentence is, its order, its register, which kind of word they pick for which kind of thing, how they address people, punctuation, how a joke, a story or a sacred matter is said;
- seen in at least two of the lines above${corrections.length ? ', best in the corrections' : ''};
- of use for a talk about something else: no rule about one name, one sentence or one topic;
- true to every line above: never say "always" of something they do only sometimes; say when they do it.
Leave out a correction that only repaired a mistake of meaning. Say nothing about how single letters are spelled, about timing, or that the meaning should be kept: that is settled elsewhere. When the lines show no such habit, give fewer rules, or none.

Answer in JSON only:
{"rules": [{"title": "at most six plain English words", "say": "one or two plain English sentences telling the translator what to do, and when", "line": "the id of the one line above that shows it best"}]}`;

/** The rules in the model's answer, each with the user's own line as its example. */
export const readRules = (answer, { corrections, lines }) => {
  const byId = new Map([...corrections, ...lines].map((line) => [line.id, line]));
  const seen = new Set();
  return (Array.isArray(answer?.rules) ? answer.rules : [])
    .map((raw) => {
      const shown = byId.get(String(raw?.line ?? '').trim());
      if (!shown || typeof raw?.title !== 'string' || !raw.title.trim()) return null;
      const key = raw.title.trim().toLocaleLowerCase();
      if (seen.has(key)) return null;
      seen.add(key);
      return cleanRule({ title: raw.title, say: raw.say, english: shown.english, was: shown.was, now: shown.line });
    })
    .filter(Boolean)
    .slice(0, READ_RULES);
};
