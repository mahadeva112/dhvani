/**
 * What the v4 tag bench voices: each test is one tag (or one way of writing a
 * pause or a stress) on one carrier line, compared with the same line voiced
 * plain. p1 = the tags Dhvani needs most (calm talk delivery, pace, pauses,
 * intonation, stress); p2 = light reactions and volume.
 */

const quoteWord = (line, word) => {
  const at = line.indexOf(word);
  return at < 0 ? line : `${line.slice(0, at)}"${word}"${line.slice(at + word.length)}`;
};

const tag = (cue) => (line) => `[${cue}] ${line}`;
const between = (mark) => (l) => `${l.pauseA}${mark}${l.pauseB}`;

/** Carrier -> its plain test id. Every tagged test is compared with its carrier's plain read. */
export const BASE_OF = { calm: 'plain', ask: 'plain-ask', stress: 'plain-stress', pause: 'plain-pause' };

const carrierText = (carrier, l) => (carrier === 'pause' ? `${l.pauseA} ${l.pauseB}` : l[carrier]);

const t = (id, group, set, carrier, label, build) => ({ id, group, set, carrier, label, build });
const onCarrier = (carrier, fn) => (l) => fn(carrierText(carrier, l));

export const TESTS = [
  // Plain reads every tag is measured against.
  t('plain', 'Plain', 'base', 'calm', 'no tag', (l) => l.calm),
  t('plain-ask', 'Plain', 'base', 'ask', 'no tag (question)', (l) => l.ask),
  t('plain-stress', 'Plain', 'base', 'stress', 'no tag (stress line)', (l) => l.stress),
  t('plain-pause', 'Plain', 'base', 'pause', 'no mark (two sentences)', (l) => `${l.pauseA} ${l.pauseB}`),

  // Delivery for a calm talk.
  ...[
    'calm',
    'warm',
    'matter-of-fact',
    'thoughtful',
    'serious',
    'gentle',
    'focused',
    'firm',
    'hushed and reverent',
    'explaining, calm, slow',
  ].map((cue) => t(`d:${cue}`, 'Delivery', 'p1', 'calm', `[${cue}]`, onCarrier('calm', tag(cue)))),

  // Pace.
  ...['slow', 'normal pace', 'brisk', 'fast', 'drawn out', 'long words', 'short words'].map((cue) =>
    t(`pace:${cue}`, 'Pace', 'p1', 'calm', `[${cue}]`, onCarrier('calm', tag(cue)))
  ),

  // Intonation and thought.
  t('i:questioning', 'Intonation', 'p1', 'ask', '[questioning]', onCarrier('ask', tag('questioning'))),
  t('i:curious', 'Intonation', 'p1', 'ask', '[curious]', onCarrier('ask', tag('curious'))),
  ...['explaining', 'narrating', 'storytelling', 'concluding, falling pitch'].map((cue) =>
    t(`i:${cue}`, 'Intonation', 'p1', 'calm', `[${cue}]`, onCarrier('calm', tag(cue)))
  ),

  // Pauses between two sentences.
  t('p:pause', 'Pause', 'p1', 'pause', '[pause]', between(' [pause] ')),
  t('p:short pause', 'Pause', 'p1', 'pause', '[short pause]', between(' [short pause] ')),
  t('p:long pause', 'Pause', 'p1', 'pause', '[long pause]', between(' [long pause] ')),
  t('p:ellipsis', 'Pause', 'p1', 'pause', '… (three dots)', between('... ')),
  t('p:two dots', 'Pause', 'p1', 'pause', '.. (two dots)', between(' .. ')),
  t('p:dash', 'Pause', 'p1', 'pause', '— (dash)', between(' — ')),
  t('p:sentence-build', 'Pause', 'p1', 'pause', '[sentence-build pause] (ours)', between(' [sentence-build pause] ')),
  t('p:audience-think', 'Pause', 'p1', 'pause', '[audience-think pause] (ours)', between(' [audience-think pause] ')),

  // Stressing one word.
  t('s:tag+quotes', 'Stress', 'p1', 'stress', '[emphasize the word "x"] + "x"', (l) =>
    `[emphasize the word "${l.stressWord}"] ${quoteWord(l.stress, l.stressWord)}`
  ),
  t('s:quotes', 'Stress', 'p1', 'stress', '"x" only', (l) => quoteWord(l.stress, l.stressWord)),
  t('s:tag', 'Stress', 'p1', 'stress', '[emphasize the word "x"] only', (l) =>
    `[emphasize the word "${l.stressWord}"] ${l.stress}`
  ),

  // Light reactions and volume.
  ...['chuckles', 'laughs softly', 'amused', 'playful', 'dry', 'sighs', 'exhales'].map((cue) =>
    t(`r:${cue}`, 'Reaction', 'p2', 'calm', `[${cue}]`, onCarrier('calm', tag(cue)))
  ),
  ...['softly', 'quietly'].map((cue) => t(`v:${cue}`, 'Volume', 'p2', 'calm', `[${cue}]`, onCarrier('calm', tag(cue)))),
];

/** The tests of a set ('p1', 'p2' or 'all'), always with the plain reads they are measured against. */
export const testsOf = (set) => {
  const wanted = TESTS.filter((test) => set === 'all' || test.set === set);
  const bases = new Set(wanted.map((test) => BASE_OF[test.carrier]));
  return TESTS.filter((test) => test.set === 'base' ? bases.has(test.id) : wanted.includes(test));
};
