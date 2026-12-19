/**
 * Dhvani's own phrase rules for Hindi and Bengali subtitles, on top of the
 * Srutilekha tables (subtitleGrammarData.ts, which stay generated and
 * untouched).
 *
 * Dub text often has no danda or comma, and a TTS read has almost no pauses,
 * so the splitter's only clue is the words themselves. These lists say which
 * words belong with the word after them (एक खास, किसी होटल, अच्छी तरह), which
 * complete the word before them (रख दें, के बाद, यहां तक कि), and which finite
 * verbs close a clause (है, होगा, चाहिए, दिखेगा), since Hindi and Bengali put
 * the verb last.
 *
 * Checked on a real Hindi dub (2026-11-27): without these, cuts landed inside
 * "रख | दें", "के | बाद", "यहां तक | कि" and joined "सोते हैं तो हमारे ऊर्जा".
 */

/** Complete the word before them. */
export const EXTRA_BIND_BACK: readonly string[] = [
  // Hindi light verbs and compound-verb parts: रख दें, कर लें, छोड़ दिया.
  'दें', 'दे', 'दीजिए', 'दिया', 'दी', 'दिए', 'लें', 'लीजिए', 'लिया', 'ली',
  // के बाद, अच्छी तरह, यहां तक कि, समेट कर.
  'बाद', 'तरह', 'कि', 'कर',
  // Bengali: করে দাও, নিয়ে নাও.
  'দাও', 'দিন', 'দিয়েছে', 'নাও', 'নিন',
];

/** Read as opening the next phrase, never as finishing the one before. */
export const NOT_BIND_BACK: readonly string[] = [
  // Hindi "तो" is "then" and opens the clause after it (the table's entry is
  // Urdu "تو" spelt in Devanagari). Bengali emphatic "তো" stays as it was.
  'तो',
];

/** Belong with the word after them: determiners, possessives, quantifiers, clause openers. */
export const EXTRA_BIND_FWD: readonly string[] = [
  // Hindi
  'तो', 'वरना', 'एक', 'किसी', 'कोई', 'हर', 'प्रत्येक', 'हमारे', 'हमारा', 'हमारी',
  'आपके', 'आपका', 'आपकी', 'मेरे', 'मेरा', 'मेरी', 'तुम्हारे', 'तुम्हारा', 'तुम्हारी',
  'उसके', 'उसका', 'उसकी', 'इसके', 'इसका', 'इसकी', 'उनके', 'उनका', 'उनकी', 'इनके', 'इनका', 'इनकी',
  'अपने', 'अपना', 'अपनी', 'उस', 'इस', 'उन', 'इन', 'कुछ', 'सभी', 'कई', 'अच्छी',
  'ऐसी', 'ऐसा', 'वैसी', 'वैसा', 'थोड़ी', 'थोड़ा', 'पूरी', 'पूरा', 'पूरे',
  // Bengali
  'এক', 'একটা', 'একটি', 'কোনো', 'কোনও', 'প্রতি', 'প্রত্যেক', 'আমাদের', 'আমার', 'আপনার',
  'তোমার', 'তাদের', 'ওদের', 'এদের', 'তার', 'এর', 'এই', 'ওই', 'সেই', 'সব', 'সমস্ত', 'অনেক',
  'কিছু', 'খুব', 'নাহলে', 'তাহলে',
  // Kannada: "a/one", "your/our/my/their", "this/that", and ಎಂದರೆ ("means"),
  // which ends in -ದರೆ like a condition but leads into what follows
  'ಒಂದು', 'ಒಬ್ಬ', 'ಒಬ್ಬಳು', 'ನಿಮ್ಮ', 'ನಮ್ಮ', 'ನನ್ನ', 'ಅವರ', 'ಅವನ', 'ಅವಳ', 'ಅದರ', 'ಇದರ',
  'ಈ', 'ಆ', 'ಎಂದರೆ', 'ಪ್ರತಿ', 'ಎಲ್ಲಾ', 'ಕೆಲವು',
  // Telugu, the same: "a", "your/our/my/their/its", "this/that", "many",
  // అంటే ("means") and అయితే ("but/if")
  'ఒక', 'ఒకటి', 'మీ', 'మా', 'నా', 'మన', 'వారి', 'అతని', 'ఆమె', 'దాని', 'దీని',
  'ఈ', 'ఆ', 'ప్రతి', 'అన్ని', 'కొన్ని', 'చాలా', 'అంటే', 'అయితే',
];

/**
 * Words that end like a verb but are not one: they never end a clause.
 * Telugu మంది ("people", చాలా మంది) ends in -ంది like ఉంది ("is").
 */
export const NOT_FINITE: readonly string[] = ['మంది'];

/** Listed as clause openers by the tables, but here they finish the phrase before. */
export const NOT_BIND_FWD: readonly string[] = ['कि'];

/**
 * Finite verbs that end a Hindi or Bengali clause. A cue closes after one when
 * the next word does not complete it (है → "जाती है | ऐसे में", but "हो गया है").
 */
export const FINITE_VERBS: readonly string[] = [
  // Hindi auxiliaries and modals
  'है', 'हैं', 'था', 'थे', 'थी', 'थीं', 'हूं', 'हूँ', 'होगा', 'होगी', 'होंगे', 'होंगी', 'चाहिए',
  // Hindi subjunctive / imperative light verbs
  'दें', 'दीजिए', 'लें', 'लीजिए',
  // Bengali
  'আছে', 'আছেন', 'আছি', 'ছিল', 'ছিলো', 'ছিলেন', 'ছিলাম', 'হবে', 'হবেন', 'হয়', 'হলো', 'হল',
  'যায়', 'যাবে', 'পারে', 'পারেন', 'পারি', 'উচিত',
  // Marathi and Nepali (Devanagari, so these may close a cue as Hindi है does)
  'आहे', 'आहेत', 'आहोत', 'आहेस', 'छ', 'छन्', 'छु', 'थियो', 'थिए',
  // Gujarati, Punjabi, Odia: placing the line break only
  'છે', 'છું', 'છો', 'હતો', 'હતી', 'હતું', 'હતા',
  'ਹੈ', 'ਹਨ', 'ਹਾਂ', 'ਸੀ', 'ਸਨ',
  'ଅଛି', 'ଅଛନ୍ତି', 'ଥିଲା', 'ଥିଲେ',
  // Kannada "is not" (ವ್ಯಾಯಾಮ ಅಲ್ಲ "not exercise"): it ends the clause
  'ಅಲ್ಲ',
  // Telugu "is not", "does not know"
  'కాదు', 'తెలియదు',
];

/**
 * Past and future person endings the Srutilekha tables leave out, for the
 * Dravidian scripts. They place the line break inside a cue; they never close
 * a cue on their own (see CUE_CLOSING_SCRIPTS in subtitleCues.ts).
 */
export const EXTRA_VERB_END: Readonly<Record<string, readonly string[]>> = {
  // போனான், வந்தாள், சொன்னார், போவான், பார்த்தான்
  taml: ['னான்', 'னாள்', 'னார்', 'னார்கள்', 'னேன்', 'னோம்', 'ந்தான்', 'ந்தாள்', 'த்தான்', 'த்தாள்', 'ட்டான்', 'ட்டாள்', 'வான்', 'வாள்', 'வார்', 'வார்கள்'],
  // ಹೋದನು, ಬಂದಳು, ಹೋದರು
  knda: ['ದನು', 'ದಳು', 'ದರು', 'ದೆನು', 'ದೆವು'],
  // പോയി, പറഞ്ഞു, വന്നു, ചെയ്തു
  mlym: ['ോയി', 'ഞ്ഞു', 'ന്നു', 'ച്ചു', 'ത്തു', 'യ്തു', 'ണ്ടു'],
  // వెళ్ళాను, కలిశాను, చేశాము, వచ్చాను, చూశావు, తెలియదు. Not a bare -ాము: పాము is "snake".
  telu: ['ళ్ళాను', 'ళ్ళాము', 'శాను', 'శాము', 'శావు', 'చ్చాను', 'చ్చాము', 'చ్చావు', 'డాను', 'డాము', 'ియదు', 'ింది'],
};

/**
 * Endings that close a clause without ending the sentence: "if" and "when"
 * (ಮಾಡಿದರೆ "if you do", ಬಂದಾಗ "when he came"). A line or a cut prefers to
 * fall after them, but a cue never has to close on one.
 */
export const SOFT_VERB_END: Readonly<Record<string, readonly string[]>> = {
  knda: ['ದರೆ', 'ದಾಗ'],
  // చేస్తే, వస్తే "if", వచ్చినప్పుడు "when"
  telu: ['్తే', 'ినప్పుడు'],
};

/** Endings of finite verbs (future and progressive/perfect forms), checked on the whole word. */
export const FINITE_ENDINGS: readonly string[] = [
  // Hindi future: दिखेगा, जाएगा, करेंगे, होओगे
  'ेगा', 'ेगी', 'ेंगे', 'ेंगी', 'एगा', 'एगी', 'एंगे', 'एँगे', 'ोगे', 'ोगी', 'ूंगा', 'ूँगा', 'ूंगी', 'ूँगी',
  // Bengali progressive / perfect: করছে, করেছে, করেছিল
  'চ্ছে', 'চ্ছেন', 'চ্ছি', 'েছে', 'েছেন', 'েছি', 'েছিল', 'েছিলেন', 'েছিলাম',
];
