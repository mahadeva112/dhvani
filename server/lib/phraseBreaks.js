/**
 * Phrases cut in two by a pause.
 *
 * Cues end where the original speaker stopped, and a dub in another word
 * order can be left with a stop inside a phrase that is always said together:
 * "मार्गज़ि ‖ में", "আকাশের ‖ দিকে", "பூமியின் ‖ மேல்". Found here in code, at no
 * cost, from small word lists for each dub language: words that never start a
 * phrase (`cling`: a postposition, an ending, a helper verb) and words that
 * never end one (`lean`: a possessive waiting for its noun).
 *
 * The lists hold only words that are clear on their own. One that can also
 * start or end a phrase (Hindi "पर" is "on" and "but", Bengali "সঙ্গে" is "with"
 * and "at once") is left out: a stop that is missed is found by the text
 * model's check (scriptCheck.js), a wrong warning only costs trust.
 *
 * Nothing here changes a word: a repair (moveBreak) moves the stop a few words
 * on or back, and the user accepts it or not.
 */

import { withoutNukta } from './hindiWriting.js';

/** A silence between two cues at least this long is heard as a stop (translationPauses.js). */
export const BREAK_PAUSE_SECONDS = 0.3;
/** The most words a repair moves over the stop. */
const MAX_MOVED = 4;

const nfc = (text) => String(text ?? '').normalize('NFC');
const words = (list) => new Set(nfc(list).split(/\s+/).filter(Boolean));

/**
 * `joins`: words that start a new clause. A possessive before one is not
 * waiting for its noun: Hindi "मदद की ‖ और" ends in the verb "did", not "of".
 */
const RULES = {
  Hindi: {
    cling: words('में से को का की के ने तक है हैं हूँ हूं था थी थे होता होती होते वाला वाली वाले द्वारा ही भी रहा रही रहे'),
    lean: words('का की के मेरा मेरी मेरे हमारा हमारी हमारे आपका आपकी आपके उसका उसकी उसके इसका इसकी इसके उनका उनकी उनके इनका इनकी इनके जिसका जिसकी जिसके'),
    joins: words('और या लेकिन मगर पर परंतु ताकि क्योंकि तो कि जब जिससे फिर तब जो इसलिए बल्कि अगर'),
  },
  Bengali: {
    cling: words('থেকে জন্য জন্যে দ্বারা পর্যন্ত'),
    lean: words('আমার তোমার আপনার তার তাঁর এর যার'),
    leanEnd: /..(?<!দ)ের$/u,
    joins: words('এবং আর কিন্তু বা অথবা কারণ তাই যাতে যখন তখন যে'),
  },
  Assamese: {
    cling: words('পৰা বাবে দ্বাৰা পৰ্যন্ত'),
    lean: words('মোৰ তোমাৰ আপোনাৰ আমাৰ তেওঁৰ তাৰ ইয়াৰ যাৰ'),
    leanEnd: /.(সমূহৰ|বোৰৰ|বিলাকৰ|সকলৰ|লোকৰ|তাৰ)$/u,
    joins: words('আৰু কিন্তু বা কাৰণ সেয়ে যেতিয়া তেতিয়া যে'),
  },
  Odia: {
    cling: words('ପାଇଁ ଠାରୁ ଦ୍ୱାରା ପର୍ଯ୍ୟନ୍ତ ଅଛି ଅଛନ୍ତି ଥିଲା ଥିଲେ ଅଟେ ହିଁ'),
    lean: words('ମୋର ତୁମର ଆମର ଆପଣଙ୍କର ତାର ଏହାର ତାହାର ଯାହାର'),
    leanEnd: /..(?<!^ଶ)ଙ୍କର$/u,
    joins: words('ଏବଂ ଓ ଆଉ କିନ୍ତୁ ବା କାରଣ ତେଣୁ ଯେତେବେଳେ ଯେ'),
  },
  Gujarati: {
    cling: words('માં થી ને નો ની નું ના સુધી વડે દ્વારા છે છીએ છું હતો હતી હતું હતા જ'),
    lean: words('મારા મારી મારું મારો તમારા તમારી તમારું તમારો આપણા આપણી આપણું આપણો તેના તેની તેનું તેનો એના એની એનું એનો તેમના તેમની તેમનું તેમનો'),
    leanEnd: /..ો(ના|ની|નો|નું)$/u,
    keep: words('કોરોના'),
    joins: words('અને પણ પરંતુ કે કારણ તો જ્યારે ત્યારે જો જે'),
  },
  Marathi: {
    cling: words('आहे आहेत होता होती होते साठी मध्ये पर्यंत द्वारे मुळे पेक्षा बद्दल'),
    lean: words('माझा माझी माझे माझ्या तुझा तुझी तुझे तुझ्या तुमचा तुमची तुमचे आमचा आमची आमचे आपला आपली आपले आपल्या'),
    leanEnd: /.(च्या|..[ािीेों]ं?(चा|ची|चे))$/u,
    joins: words('आणि किंवा पण परंतु कारण म्हणून जेव्हा तेव्हा की जर तर जो जी जे'),
  },
  Nepali: {
    cling: words('मा को का की ले लाई बाट सम्म सँग द्वारा लागि छ छन् छु थियो थिए हुन्छ हुन्'),
    lean: words('मेरो मेरा तेरो हाम्रो हाम्रा तपाईंको तपाईंका उनको उनका उहाँको यसको यसका त्यसको त्यसका तिनको'),
    leanEnd: /.(हरूको|हरूका|हरूकी|ताको|ताका)$/u,
    joins: words('र वा तर किनभने किनकि त्यसैले जब तब कि भने'),
  },
  Punjabi: {
    cling: words('ਦਾ ਦੇ ਦੀ ਦੀਆਂ ਨੂੰ ਨੇ ਤੋਂ ਵਿੱਚ ਵਿਚ ਤੱਕ ਤਕ ਲਈ ਹੈ ਹਨ ਸੀ ਸਨ ਹੀ ਵੀ ਰਾਹੀਂ'),
    lean: words('ਦਾ ਦੇ ਦੀ ਦੀਆਂ ਮੇਰਾ ਮੇਰੀ ਮੇਰੇ ਤੁਹਾਡਾ ਤੁਹਾਡੀ ਤੁਹਾਡੇ ਸਾਡਾ ਸਾਡੀ ਸਾਡੇ ਉਸਦਾ ਉਸਦੀ ਉਸਦੇ ਇਸਦਾ ਇਸਦੀ ਇਸਦੇ'),
    joins: words('ਅਤੇ ਤੇ ਜਾਂ ਪਰ ਕਿਉਂਕਿ ਤਾਂ ਕਿ ਜਦੋਂ ਜੋ ਇਸ'),
  },
  Tamil: {
    cling: words('பற்றி மூலம் வரை போல போன்ற விட தான் கூட'),
    lean: words('என் உன் தன் நம் எனது உனது நமது உங்கள் எங்கள் அதன் இதன்'),
    leanEnd: /..(களின்|த்தின்|யின்|வின்|ுடைய)$/u,
    joins: words('மற்றும் அல்லது ஆனால் ஏனெனில் ஏனென்றால் அதனால்'),
  },
  Telugu: {
    cling: words('గురించి కోసం నుండి నుంచి వరకు ద్వారా కంటే వల్ల యొక్క లాంటి వంటి కూడా'),
    lean: words('యొక్క నా మీ మన మా తన వారి అతని దాని వాటి దీని'),
    leanEnd: /..(ాల|ుల)$/u,
    joins: words('మరియు లేదా కానీ ఎందుకంటే కాబట్టి'),
  },
  Kannada: {
    cling: words('ಬಗ್ಗೆ ಮೂಲಕ ತನಕ ವರೆಗೆ ಗಿಂತ ಕೂಡ ಸಹ'),
    lean: words('ನನ್ನ ನಿಮ್ಮ ನಮ್ಮ ಅವರ ಅದರ ಇದರ ತನ್ನ ಅವನ ಅವಳ'),
    leanEnd: /..(ಗಳ|ಯವರ|ತ್ತಿನ)$/u,
    keep: words('ಜಗಳ'),
    joins: words('ಮತ್ತು ಅಥವಾ ಆದರೆ ಏಕೆಂದರೆ ಆದ್ದರಿಂದ'),
  },
  Malayalam: {
    cling: words('കുറിച്ച് പറ്റി വേണ്ടി വരെ പോലെ പോലും തന്നെ ആണ് ആയിരുന്നു'),
    lean: words('എന്റെ നിന്റെ നമ്മുടെ നിങ്ങളുടെ അതിന്റെ ഇതിന്റെ'),
    leanEnd: /.(ന്റെ|ൻറെ|ൻ്റെ|ുടെ)$/u,
    joins: words('എന്നാൽ പക്ഷേ അല്ലെങ്കിൽ കാരണം അതുകൊണ്ട്'),
  },
};

/**
 * Words a repair never leaves on the wrong side of the stop, though a stop
 * there is not reported: words that wait for the next one ("this", "a",
 * "very", "and") at the end of a line, and Hindi "पर" and the like at the start
 * of one, where they are most likely the ending of the word before.
 */
const REPAIR = {
  Hindi: { end: words('अपना अपनी अपने इस उस इन उन ये वो वे वह यह एक दो दोनों हर कई कुछ सब सभी बहुत बड़ा बड़ी बड़े खास ख़ास ज़्यादा ज्यादा सबसे किसी किस जिस पहले न नहीं सिर्फ़ सिर्फ ना'), start: words('पर साथ बीच बाद पास लिए तरह ओर वजह बारे मौजूद नहीं') },
  Bengali: { end: words('এই সেই ওই এক একটা একটি দুই দুটো প্রতিটি প্রতি সব খুব অনেক কিছু কোনো কোন সবচেয়ে নিজের না শুধু'), start: words('মধ্যে সঙ্গে সাথে কাছে মতো মত দিকে পরে নিয়ে দিয়ে না') },
  Assamese: { end: words('এই সেই এটা এক দুটা প্ৰতিটো সকলো বহুত বৰ কিছু কোনো আটাইতকৈ নিজৰ'), start: words('মাজত লগত কাৰণে দৰে ফালে পিছত নাই') },
  Odia: { end: words('ଏହି ସେହି ଏଇ ସେଇ ଏକ ଗୋଟିଏ ଦୁଇ ପ୍ରତି ସବୁ ବହୁତ କିଛି କୌଣସି ନିଜର'), start: words('ମଧ୍ୟରେ ସହ ସହିତ ପାଖରେ ଭଳି ପରି ପରେ ନାହିଁ') },
  Gujarati: { end: words('આ તે એ એક બે બંને દરેક બધા બધી ઘણા ઘણી ખૂબ કોઈ સૌથી પોતાના પોતાની પોતાનું ન માત્ર'), start: words('માટે સાથે પછી પાસે જેવું જેવા તરફ વિશે પર નથી') },
  Marathi: { end: words('हा ही हे या त्या तो ती ते एक दोन प्रत्येक सर्व सगळे सगळ्या खूप काही कोणी सर्वात स्वतःच्या न फक्त'), start: words('वर सोबत नंतर जवळ सारखे सारखा कडे नाही') },
  Nepali: { end: words('यो त्यो यी ती यस त्यस एक एउटा दुई हरेक सबै धेरै केही कुनै सबैभन्दा आफ्नो न'), start: words('सँगै पछि जस्तो जस्तै तिर बारे माथि') },
  Punjabi: { end: words('ਇਹ ਉਹ ਇਸ ਉਸ ਇੱਕ ਇਕ ਦੋ ਹਰ ਸਾਰੇ ਬਹੁਤ ਕੁਝ ਕੋਈ ਕਿਸੇ ਸਭ ਆਪਣਾ ਆਪਣੀ ਆਪਣੇ ਨਾ'), start: words('ਨਾਲ ਉੱਤੇ ਬਾਅਦ ਕੋਲ ਵਾਂਗ ਵੱਲ ਬਾਰੇ ਨਹੀਂ') },
  Tamil: { end: words('இந்த அந்த ஒரு இரண்டு ஒவ்வொரு எல்லா மிக மிகவும் சில பல எந்த'), start: words('மேல் கீழ் பிறகு பின் முன் உள்ள இல்லை') },
  Telugu: { end: words('ఈ ఆ ఒక రెండు ప్రతి అన్ని చాలా కొన్ని ఏ'), start: words('మీద కింద తర్వాత లో తో కి కు లేదు') },
  Kannada: { end: words('ಈ ಆ ಒಂದು ಎರಡು ಪ್ರತಿ ಎಲ್ಲಾ ಎಲ್ಲ ತುಂಬಾ ಕೆಲವು ಯಾವ'), start: words('ಮೇಲೆ ಕೆಳಗೆ ನಂತರ ಜೊತೆ ಹಾಗೆ ಇಲ್ಲ') },
  Malayalam: { end: words('ഈ ആ ഒരു രണ്ട് ഓരോ എല്ലാ വളരെ ചില ഏത്'), start: words('മേൽ മുകളിൽ താഴെ ശേഷം കൂടെ ഇല്ല അല്ല') },
};

/** The languages whose stops can be judged here. */
export const PHRASE_LANGUAGES = Object.keys(RULES);

const rulesOf = (language) => RULES[String(language ?? '').trim()] ?? null;
/** Whether stops in this language can be judged in code. */
export const knowsPhrases = (language) => rulesOf(language) !== null;

const ISO = { Hindi: 'hi', Bengali: 'bn', Assamese: 'as', Odia: 'or', Gujarati: 'gu', Marathi: 'mr', Nepali: 'ne', Punjabi: 'pa', Tamil: 'ta', Telugu: 'te', Kannada: 'kn', Malayalam: 'ml' };
const monthsCache = new Map();
/** The month names of a language, as this computer writes them. */
const monthsOf = (language) => {
  if (!monthsCache.has(language)) {
    let names = new Set();
    try {
      const form = new Intl.DateTimeFormat(`${ISO[language]}-u-ca-gregory`, { month: 'long', timeZone: 'UTC' });
      names = new Set(Array.from({ length: 12 }, (_, m) => nfc(form.format(new Date(Date.UTC(2024, m, 15))))));
      // फरवरी as well as फ़रवरी: a translated script has no nukta there.
      if (language === 'Hindi') names = new Set([...names].flatMap((name) => [name, withoutNukta(name)]));
    } catch {}
    monthsCache.set(language, names);
  }
  return monthsCache.get(language);
};
/** Day numbers written as words, the way a Hindi dub script writes them. Other languages: digits here, words by the text model's check. */
const DAY_WORDS = {
  Hindi: words(
    'एक दो तीन चार पाँच पांच छह छः सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह पन्द्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस अठ्ठाईस उनतीस तीस इकतीस पहली'
  ),
};

/** Marks and tags are not words: `[pause 0.5s]`, `[laughs]`, "‖". */
const spoken = (text) => nfc(text).replace(/\[[^\]]*\]/g, ' ').replace(/[‖¦]\d*/gu, ' ').trim();
const tokensOf = (text) => spoken(text).split(/\s+/).filter(Boolean);
const bare = (token) => String(token ?? '').replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '');
/** A mark the voice stops at by itself, at the end of a word. */
const STOPS = /[,;:.!?।॥|…—–-]["'”’»)\]]*$/u;
const ENDS = /[.!?।॥|…]["'”’»)\]]*$/u;

/**
 * What a stop between `before` and `after` cuts in two: `{ kind, word }`, or
 * null when it falls well (or the language is not known here). `kind`:
 * 'cling' (`after` starts with a word that belongs to the one before it),
 * 'lean' (`before` ends with a possessive) or 'date' (a day and its month).
 */
export const phraseBreak = (before, after, language) => {
  const rules = rulesOf(language);
  if (!rules) return null;
  const last = tokensOf(before).at(-1);
  const first = tokensOf(after)[0];
  if (!last || !first || STOPS.test(last)) return null;
  const end = bare(last);
  const start = bare(first);
  if (!end || !start) return null;
  // "हो, ..." / "ही," said on its own is not the ending of the word before.
  if (rules.cling.has(start) && !/,$/.test(first)) return { kind: 'cling', word: start };
  if (monthsOf(language.trim()).has(start) && (/^\p{Nd}{1,2}$/u.test(end) || DAY_WORDS[language.trim()]?.has(end))) return { kind: 'date', word: end };
  const leans = rules.lean.has(end) || (rules.leanEnd?.test(end) && !rules.keep?.has(end));
  return leans && !rules.joins.has(start) ? { kind: 'lean', word: end } : null;
};

/** A word left waiting at the end of a line ("this ‖ year"), or an ending at the head of one (REPAIR). */
const leavesWaiting = (before, after, language) => {
  const wait = REPAIR[String(language ?? '').trim()];
  const last = tokensOf(before).at(-1);
  if (!wait || !last || STOPS.test(last)) return false;
  return wait.end.has(bare(last)) || wait.start.has(bare(tokensOf(after)[0]));
};

/**
 * True when a line should not end between `before` and `after`: a phrase cut
 * in two, a word left waiting, or a clause parted from the "and" or "that" it
 * starts with. Wider than phraseBreak, whose finds are shown to the user: this
 * is for choosing a place, not for judging one.
 */
export const cutsPhrase = (before, after, language) => {
  if (phraseBreak(before, after, language) || leavesWaiting(before, after, language)) return true;
  const last = tokensOf(before).at(-1);
  if (!last || STOPS.test(last)) return false;
  // Not Hindi "पर", which also closes a phrase ("on").
  return Boolean(rulesOf(language)?.joins.has(bare(last))) && !REPAIR[String(language).trim()]?.start.has(bare(last));
};

/**
 * True when a phrase is known to end between `before` and `after`: at a mark,
 * after a word that closes its phrase ("अंधकार में ‖ पुनर्जन्म"), or before one
 * that starts a clause. False when that can't be told, as between "गहरे" and
 * "अंधकार", which only a reader knows belong together.
 */
export const endsPhrase = (before, after, language) => {
  const last = tokensOf(before).at(-1);
  const first = tokensOf(after)[0];
  if (!last || !first) return false;
  if (STOPS.test(last)) return true;
  const rules = rulesOf(language);
  if (!rules || cutsPhrase(before, after, language)) return false;
  return (rules.cling.has(bare(last)) && !rules.lean.has(bare(last))) || rules.joins.has(bare(first));
};

/** In REPAIR's `start` but no ending of a phrase: "not", which goes with its verb, and words that are more than one thing. */
const NOT_ENDINGS = words('नहीं না নাই ନାହିଁ નથી नाही ਨਹੀਂ இல்லை లేదు ಇಲ್ಲ ഇല്ല അല്ല पर પર मौजूद');
/** Words that join two of a kind ("चौथी और पाँचवीं") as often as two clauses. */
const PAIRS = words('और या এবং আর বা অথবা আৰু ଏବଂ ଓ ଆଉ ବା અને आणि किंवा र वा ਅਤੇ ਤੇ ਜਾਂ மற்றும் அல்லது మరియు లేదా ಮತ್ತು ಅಥವಾ അല്ലെങ്കിൽ');

/** Hindi words that wait for the noun after them: "होने वाली ‖ चीज़ें", "चक्रीय ‖ गति", "कोई ‖ घटना". */
const WAITS_FOR_NOUN = /^(वाला|वाली|वाले|कोई|..+ीय)$/u;

/**
 * True when no stop may be put between `before` and `after` for the voice: it
 * would cut a phrase (cutsPhrase), part a Hindi word from the noun it waits
 * for, or fall inside "में से एक" or "कम से कम".
 */
export const noStopAt = (before, after, language) => {
  if (cutsPhrase(before, after, language)) return true;
  if (String(language ?? '').trim() !== 'Hindi') return false;
  const said = tokensOf(before);
  if (STOPS.test(said.at(-1) ?? '')) return false;
  const last = bare(said.at(-1));
  const earlier = bare(said.at(-2));
  return WAITS_FOR_NOUN.test(last) || (last === 'से' && (earlier === 'में' || earlier === bare(tokensOf(after)[0])));
};

/**
 * True when the voice can be given a stop between `before` and `after`: the
 * phrase is known to end there (endsPhrase), also after an ending like "के लिए"
 * or "এর মধ্যে". Stricter than endsPhrase at an "and" or "or", which as often
 * joins two words.
 */
export const canStopAt = (before, after, language) => {
  if (!rulesOf(language) || noStopAt(before, after, language)) return false;
  const next = bare(tokensOf(after)[0]);
  const last = bare(tokensOf(before).at(-1));
  if (!last || !next || PAIRS.has(next)) return false;
  if (endsPhrase(before, after, language)) return true;
  return Boolean(REPAIR[String(language).trim()]?.start.has(last)) && !NOT_ENDINGS.has(last);
};

/**
 * The same words with the stop moved to the nearest place that cuts no phrase:
 * `{ before, after }`, or null when there is none within a few words. A line is
 * never emptied, no word moves into another sentence, and `fits(before, after)`
 * can turn a place down (a line too long for its time).
 */
export const moveBreak = (before, after, language, { fits = () => true } = {}) => {
  // A line with tags or line breaks of its own is left to the user.
  if (/[[\]‖¦\n]/u.test(`${before}${after}`)) return null;
  const left = String(before).trim().split(/\s+/);
  const right = String(after).trim().split(/\s+/);
  let best = null;
  for (let k = -MAX_MOVED; k <= MAX_MOVED; k += 1) {
    if (k === 0 || k >= right.length || -k >= left.length) continue;
    const moved = k > 0 ? right.slice(0, k) : left.slice(k);
    // Words may move up to the end of their own sentence, never past it.
    if (moved.some((word, i) => ENDS.test(word) && !(k > 0 && i === moved.length - 1))) continue;
    if (k < 0 && ENDS.test(left.at(k - 1))) continue;
    const next = {
      before: (k > 0 ? [...left, ...moved] : left.slice(0, k)).join(' '),
      after: (k > 0 ? right.slice(k) : [...moved, ...right]).join(' '),
    };
    // One tiny word alone on a line is most likely the first half of a name ("तै पूसम").
    if ([next.before, next.after].some((side) => tokensOf(side).length === 1 && [...bare(tokensOf(side)[0])].length <= 2)) continue;
    if (phraseBreak(next.before, next.after, language) || leavesWaiting(next.before, next.after, language)) continue;
    if (!fits(next.before, next.after)) continue;
    // The least text moved; a place with a mark of its own is a little better.
    const cost = [...moved.join(' ')].length - (STOPS.test(next.before) ? 3 : 0);
    if (!best || cost < best.cost) best = { ...next, cost };
  }
  return best && { before: best.before, after: best.after };
};

/**
 * Every place in `cues` (`{ id, text, start, end, speaker }`, in order) where
 * the speaker's stop between two cues cuts a dub phrase in two: `{ id, nextId,
 * gap, kind, word, fix }`, `fix` the two lines with the stop moved
 * (`{ before, after }`) or null. `maxCps`: characters a second a line may be
 * filled to by the words moved into it, unless it was that full already.
 */
export const findPhraseBreaks = (cues, language, { maxCps = 17 } = {}) => {
  if (!knowsPhrases(language)) return [];
  const found = [];
  for (let i = 1; i < cues.length; i += 1) {
    const a = cues[i - 1];
    const b = cues[i];
    const gap = b.start - a.end;
    if (!(gap >= BREAK_PAUSE_SECONDS) || (a.speaker || null) !== (b.speaker || null)) continue;
    const cut = phraseBreak(a.text, b.text, language);
    if (!cut) continue;
    const rate = (text, cue) => [...text].length / Math.max(0.1, cue.end - cue.start);
    const room = (text, cue) => rate(text, cue) <= Math.max(maxCps, rate(String(cue.text ?? ''), cue));
    const fix = moveBreak(a.text, b.text, language, { fits: (before, after) => room(before, a) && room(after, b) });
    found.push({ id: String(a.id), nextId: String(b.id), gap, ...cut, fix });
  }
  return found;
};
