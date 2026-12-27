/**
 * ElevenLabs' "Default" voices, which it takes away after 31 December 2026,
 * each with the voice ElevenLabs suggests in its place (its help page "What
 * are Default voices?", read 2026-12-27). The two are not the same voice: the
 * user hears the new one and picks it; nothing is changed for them.
 *
 * Plain JavaScript, shared by the app (services/, components/), the backend
 * and the AI tools (mcp/server.js).
 */

/** They speak through 31 December 2026, by this computer's clock. */
const ENDED_FROM = new Date(2027, 0, 1).getTime();

/** Old ID: its name, then the suggested voice's ID and name, when the library has it. */
const ENDING = {
  CwhRBWXzGAHq8TQ4Fs17: ['Roger', 'gOupLcAkjEnguROwi4oS', 'Darian'],
  EXAVITQu4vr4xnSDxMaL: ['Sarah', 'OZ0L6eISlOejga3XjDFt', 'Talia'],
  FGY2WhTYpPnrIDTdsKH5: ['Laura', 'WQP7cQUF5aAS6Axh5yaa', 'Elara'],
  IKne3meq5aSn9XLyUdCD: ['Charlie', 'jSuBIjxMKhqIfb0wCK1F', 'Baxter'],
  JBFqnCBsd6RMkjVDRZzb: ['George', '6WwXjDDEMyNmFG95zycZ', 'Eldrin'],
  // ElevenLabs names a new Callum (fs2OqxduwXgp9foh2xjK) that its library does not have; the one of that name there is someone else's.
  N2lVS1w4EtoT3dr4eOWO: ['Callum'],
  SAz9YHcvj6GT2YYXdXww: ['River', 'dvbL7qkNGZY1IqPGZAjM', 'Elowen'],
  SOYHLrjzK2X1ezoPC6cr: ['Harry', '10NkTYmU7tSz3Kkl3Lex', 'Kaelen'],
  TX3LPaxmHKxFdv7VOQHJ: ['Liam', 'ktkP7Nsj67dw2zcplQYt', 'Lawrence'],
  Xb7hH8MSUJpSbSDYk0k2: ['Alice', 'BFd5oBc2DDna33pSi4Gf', 'Alicia'],
  XrExE9yKIg1WjnnlVkGX: ['Matilda', 'QtY3JBOUKEB5xzrRfOKc', 'Maisie'],
  bIHbv24MWmeRgasZH58o: ['Will', '7QN34D2r3hCNwbOYIeK0', 'Warren'],
  cgSgspJ2msm6clMCkdW9: ['Jessica', 'g7LVvkPWALzPxOQbF6OE', 'Jade'],
  cjVigY5qzO86Huf0OWal: ['Eric', 'l7kNoIfnJKPg7779LI2t', 'Eddie'],
  iP95p4xoKVk53GoZ742B: ['Chris', 'AaOhDHYJ1XLZk74lXhdE', 'Caleb'],
  nPczCjzI2devNBz1zQrb: ['Brian', '8dEUmyPMdDdK91vboYih', 'Sawyer'],
  onwK4e9ZLuTAKqWW03F9: ['Daniel', 'fnYMz3F5gMEDGMWcH1ex', 'Finley'],
  pFZP5JQG7iQjIQuC4Bku: ['Lily', '22N9cF8z0o7y23njdyaY', 'Florence'],
  pqHfZKP75CvOlQylNhV4: ['Bill', 'FrS6cKLB1wg4WYgPa9GW', 'Wyatt'],
};

/**
 * What to say of a voice ElevenLabs is taking away, or null for any other.
 *
 * @param {string | null | undefined} voiceId
 * @param {number} [now]
 * @returns {{ id: string, name: string, ended: boolean, note: string, instead: { id: string, name: string } | null } | null}
 */
export const endingVoice = (voiceId, now = Date.now()) => {
  const found = voiceId && Object.hasOwn(ENDING, voiceId) ? ENDING[voiceId] : null;
  if (!found) return null;
  const ended = now >= ENDED_FROM;
  return {
    id: voiceId,
    name: found[0],
    ended,
    note: ended ? 'No longer on ElevenLabs' : 'Stops after 31 December',
    instead: found[1] ? { id: found[1], name: found[2] } : null,
  };
};

/** False for one that is about to stop: Dhvani picks it by itself only when there is no other. */
export const isLastingVoice = (voiceId) => !endingVoice(voiceId);

/** Every ending voice's ID, for tests. */
export const ENDING_VOICE_IDS = Object.keys(ENDING);
