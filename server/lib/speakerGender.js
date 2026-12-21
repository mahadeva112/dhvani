/**
 * Who says a line, as the text model needs it: a woman or a man. In Hindi,
 * Marathi, Gujarati, Punjabi, Urdu and many other languages a speaker's
 * words about themself agree with their gender ("मैं गया" / "मैं गई"), and
 * the English never says which. The user sets it per speaker in the Cast;
 * nothing is guessed here. A speaker without one is left as the model reads it.
 */

/** The genders a speaker can be given. */
export const SPEAKER_GENDERS = ['woman', 'man'];

/** `{ speaker name: 'woman' | 'man' }` from a request, anything else dropped. */
export const cleanSpeakerGenders = (input) => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  return Object.fromEntries(
    Object.entries(input)
      .filter(([speaker, gender]) => typeof speaker === 'string' && speaker.length <= 128 && SPEAKER_GENDERS.includes(gender))
      .slice(0, 64)
  );
};

/** The gender of the speaker of `cue`, or undefined. */
export const genderOfCue = (cue, genders) => {
  const speaker = cue?.speaker || 'Speaker';
  return genders && Object.hasOwn(genders, speaker) ? genders[speaker] : undefined;
};

/** The field a cue carries in a prompt's JSON when its speaker's gender is known. */
export const speakerField = (cue) => (cue?.speakerIs ? { speaker: cue.speakerIs } : {});

/**
 * The rule that goes with `speakerField`, or '' when no cue has one. Only the
 * speaker's words about themself follow their gender; words about anyone
 * else follow who they are about.
 */
export const speakerGenderRule = (cues, targetLanguage = 'the translation') =>
  cues.some((cue) => cue?.speakerIs)
    ? `
WHO IS SPEAKING
A cue with "speaker": "woman" is said by a woman, "speaker": "man" by a man. Where the speaker talks about themself (I, me, my, myself, and "we" when it means them), every word that agrees with the speaker in ${targetLanguage} (verb endings, participles, adjectives) takes the speaker's gender: a woman says "I went", "I am ready", "I was tired" in the feminine forms, a man in the masculine. Words about anyone else follow who they are about, never the speaker. A cue with no "speaker" keeps the forms it has.
`
    : '';

/** The reviewer's extra problem when genders are known, or ''. */
export const speakerGenderReview = (cues) =>
  cues.some((cue) => cue?.speakerIs)
    ? `\n- the speaker talks about themself in the wrong gender: a cue with "speaker": "woman" uses masculine forms for the speaker's own "I" (or "man" uses feminine), in a language whose verbs or adjectives show it;`
    : '';

/** Below this the model's answer is shown as "not sure", never as a pick. */
export const HEARD_SURE_ENOUGH = 0.6;

/** Below this a heard "it is Sadhguru" is not acted on: his voice is fixed only when the model is this sure. */
export const SADHGURU_SURE_ENOUGH = 0.8;

/**
 * The prompt for hearing one speaker's clip: who the voice is (a man, a
 * woman, a boy, a girl, a child, or a crowd of several people) and whether it
 * is Sadhguru. The Cast picks a matching voice from it on its own; the user
 * can change any of it.
 */
export const HEAR_SPEAKER_PROMPT = `Listen to this clip. It is meant to be one speaker (a few of their lines joined).

Whose voice is it?
- "man" or "woman" for one adult.
- "boy" or "girl" for one child; "child" when it is a child but you can't tell which.
- "crowd" when several people speak or chant together (an audience, a chorus, a group answering).
- "unsure" when it could be either, or music or noise covers the voice.
Judge only the voice, never the words.

Also say how sure you are that this is Sadhguru (Jaggi Vasudev) himself speaking: 0 when it is clearly someone else.

Respond with ONLY this JSON:
{"voice":"man" | "woman" | "boy" | "girl" | "child" | "crowd" | "unsure","sure":<0 to 1, how sure you are of voice>,"sadhguru":<0 to 1>}`;

const clamp01 = (value, fallback) => {
  const raw = Number(value);
  return Number.isFinite(raw) ? Math.min(1, Math.max(0, raw > 1 && raw <= 100 ? raw / 100 : raw)) : fallback;
};

/**
 * The model's answer as `{ voice, kind, sure, sadhguru }`: `kind` is who the
 * voice is ('man' | 'woman' | 'child' | 'crowd'), `voice` the gender the
 * translation can use ('man' | 'woman', a boy or girl included). Anything it
 * could not decide, or decided below HEARD_SURE_ENOUGH, is null.
 */
export const readHeardVoice = (answer) => {
  const said = String(answer?.voice ?? answer?.gender ?? '').trim().toLowerCase();
  const kinds = {
    man: ['man', 'male'],
    woman: ['woman', 'female'],
    boy: ['boy'],
    girl: ['girl'],
    child: ['child', 'kid'],
    crowd: ['crowd', 'group', 'chorus', 'audience'],
  };
  const heard = Object.keys(kinds).find((k) => kinds[k].includes(said)) ?? null;
  const sure = clamp01(answer?.sure ?? answer?.confidence, heard ? HEARD_SURE_ENOUGH : 0);
  const sadhguru = Math.round(clamp01(answer?.sadhguru, 0) * 100) / 100;
  const ok = heard && sure >= HEARD_SURE_ENOUGH ? heard : null;
  const kind = ok === 'boy' || ok === 'girl' ? 'child' : ok;
  const voice = ok === 'man' || ok === 'boy' ? 'man' : ok === 'woman' || ok === 'girl' ? 'woman' : null;
  return { voice, kind, sure: Math.round(sure * 100) / 100, sadhguru };
};
