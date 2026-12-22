/**
 * Two short made-up talks for the twelve-language bench (twelve.mjs), in the
 * way Sadhguru speaks but nobody's real words. `dev` is for working on a
 * change; `held` is only for the final before and after, so a change is never
 * tuned to the lines it is judged on. "|" is a cue end, "‖" a stop inside.
 */
export const TALKS = {
  dev: [
    'People keep telling me they want to be happy, | but what they are really looking for is a reason to be happy.',
    'If your happiness needs a reason, ‖ it will also leave for a reason.',
    'Last week a young man came to me and said, | "I have tried everything, and nothing works."',
    'I asked him, "Have you ever tried doing nothing?"',
    'He looked at me as if I had lost my mind.',
    'See, your body knows how to breathe, how to digest, how to heal, | without taking a single instruction from you.',
    'Only your mind insists on making a mess of everything it touches.',
    'This is not because something is wrong with you, | it is because nobody gave you the user\'s manual.',
    'Somewhere you know this, but you are too busy to sit down and look.',
    'What is the use of a hundred friends, | if you cannot sit alone with yourself for one hour?',
  ],
  held: [
    'Everyone is afraid of losing what they have, | but nobody asks whether they ever really had it.',
    'When I was a boy, I used to climb the tallest tree near our house, ‖ and just sit there till evening.',
    'My grandmother never once scolded me for it.',
    'She would only ask, "Did you see anything worth seeing today?"',
    'It took me twenty years to understand what she was asking.',
    'Most of you are carrying a whole crowd inside your head, | and then you complain that you feel lonely.',
    'Silence is not the absence of noise, it is the absence of you.',
    'You may or may not believe in God, that is your business, | but you cannot deny that you are breathing.',
    'Do not try to control your anger, just see who is making it.',
    'A bird does not ask for permission to sing, | so why are you waiting for somebody to approve of your life?',
  ],
};

const WORDS_A_SECOND = 2.5;

/** A talk as timed cues, spoken at an even pace: a breath between cues of a sentence, a stop at "‖" and between sentences. */
export const cuesOf = (sentences) => {
  const cues = [];
  let t = 0;
  for (const sentence of sentences) {
    for (const part of sentence.split('|')) {
      const words = [];
      const start = t;
      for (const token of part.trim().split(/\s+/)) {
        if (token === '‖') {
          t += 0.6;
          continue;
        }
        words.push({ text: token, start: t, end: t + 0.92 / WORDS_A_SECOND });
        t += 1 / WORDS_A_SECOND;
      }
      cues.push({ id: `c${cues.length + 1}`, startTime: start, endTime: words.at(-1).end, speaker: 'Speaker 1', text: words.map((w) => w.text).join(' '), words });
      t += 0.12;
    }
    t += 0.7;
  }
  return cues;
};
