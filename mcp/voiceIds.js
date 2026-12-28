/* Voice ids an AI app gives, checked against the voices there are. */

import { searchVoices } from '../server/lib/voiceSearch.js';

/** What is wrong with `ids` (a name in place of an id, one not on the account), in words that say what to give; null when all are right. */
export const voiceTrouble = (ids, voices) => {
  const known = new Set(voices.map((v) => v.id));
  const wrong = [...new Set(ids)].filter((id) => !known.has(id));
  if (!wrong.length) return null;
  const said = wrong.map((id) => {
    const like = id ? searchVoices(voices, id).slice(0, 3) : [];
    return `There is no voice with the id "${id}" on this account.${like.length ? ` Voices like that: ${like.map((v) => `${v.name} = ${v.id}`).join('; ')}.` : ''}`;
  });
  return `${said.join(' ')} Nothing was changed. Give voice ids, not names (dhvani_voices lists them), and only a voice the user picked.`;
};
