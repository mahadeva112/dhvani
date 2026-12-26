/**
 * Worked examples of the translation approach, one set per dub language.
 *
 * Each shows English cues, a version that keeps the English word order cue by
 * cue (what to avoid) and the version a native speaker would say: the whole
 * sentence translated first, then split over the same cues by their length.
 * Only the target language's set goes into a prompt: another language's
 * script would only distract the model, and costs time on every call.
 *
 * Hindi and Bengali come from the app's earlier style prompt; the other
 * languages are drafts to be checked by native speakers.
 */

import { bookishLine } from './spokenWords.js';
import { writingRule } from './hindiWriting.js';

/** The English of each example, one string per cue. */
const SOURCES = [
  ['Today, if you say you are a spiritual person, people think you need an investigation.'],
  ['If you sit quietly for just ten minutes', 'every day, your life will change.'],
  ['Most people spend their whole life running after things', 'that they don\'t even need.'],
];

/** What each example teaches, said once above it. */
const LESSONS = [
  'Meaning, not words: the joke lands and nothing sounds translated.',
  '"every day" belongs with sitting, so it moves up into the first cue; translated cue by cue, the life changes every day.',
  'The verb and the "that" part go where the language puts them; the short last cue gets the end of the sentence.',
];

/**
 * Per language: for each of SOURCES, `[wrong, right]`, each one string per
 * cue. `extra` holds further examples with their own English, and a lesson
 * and wrong form when they have one.
 * `note` is one line said under the heading, for what the examples alone do
 * not get across.
 */
const LANGUAGE_EXAMPLES = {
  Hindi: {
    // The app's Hindi kept every idea but still sounded written: नश्वरता for "that we are mortal",
    // संशय for a doubt, समयबद्ध for "limited". spokenWords.js lists the words a dub voice should not say.
    note: `Write the Hindi a speaker says aloud, not written or classical Hindi, unless the style above asks for it or the word is a spiritual term the speaker means as one (mukti, sadhana). An abstract English noun usually becomes a short spoken clause with a verb ("I saw our mortality" → मुझे साफ दिख गया कि हम नश्वर हैं, not नश्वरता).`,
    pairs: [
      [
        ['आज, यदि आप कहते हैं कि आप एक आध्यात्मिक व्यक्ति हैं, लोग सोचते हैं कि आपको एक जाँच की जरूरत है।'],
        ['आज, अगर आप कहें कि आप आध्यात्मिक इंसान हैं, तो लोग सोचते हैं कि आपकी जाँच होनी चाहिए!'],
      ],
      [
        ['अगर आप शांति से बैठते हैं केवल दस मिनट के लिए', 'हर दिन, आपका जीवन बदल जाएगा।'],
        ['अगर आप रोज सिर्फ दस मिनट चुपचाप बैठें,', 'तो आपकी जिंदगी बदल जाएगी!'],
      ],
      [
        ['ज्यादातर लोग अपना पूरा जीवन बिताते हैं चीजों के पीछे भागते हुए', 'जिनकी उन्हें जरूरत भी नहीं है।'],
        ['ज्यादातर लोग अपनी पूरी जिंदगी उन चीजों के पीछे भागने में बिता देते हैं,', 'जिनकी उन्हें जरूरत तक नहीं!'],
      ],
    ],
    extra: [
      {
        english: ['not with a sword or any kind of weapon, but simply out of their consciousness.'],
        right: ['किसी तलवार या हथियार के बल पर नहीं, बल्कि सिर्फ अपनी चेतना से।'],
      },
      {
        lesson: 'Spoken words, not bookish ones, and the idea said as a clause rather than an abstract noun.',
        english: ['Once you know your time is limited,', 'you will live with clarity.'],
        wrong: ['यदि आपको अपनी समयबद्धता का ज्ञान हो,', 'तो आप स्पष्टता के साथ जिएँगे।'],
        right: ['एक बार आपको पता चल जाए कि आपका समय सीमित है,', 'तो आप साफ समझ के साथ जिएँगे।'],
      },
      {
        lesson: 'Indian-English "simply because" and "somewhere" said by what they mean, not word for word.',
        english: ['I keep going back there, simply because somewhere', 'it feels like home.'],
        wrong: ['मैं बार-बार वहाँ वापस जाता हूँ, सिर्फ इसलिए क्योंकि कहीं न कहीं', 'वह घर जैसा लगता है।'],
        right: ['मैं बार-बार वहीं लौट जाता हूँ, क्योंकि पता नहीं क्यों,', 'वो जगह अपने घर जैसी लगती है।'],
      },
    ],
  },
  Bengali: {
    note: 'Use spoken Bengali (cholito), the way people talk in a talk or a film, never sadhu bhasha (তাহার, করিয়া, হইল) or heavy Sanskrit words (অতএব, অত্যন্ত, পুনরায়) where an everyday word exists, unless the style above asks for them or the word is a spiritual term the speaker means as one.',
    pairs: [
      [
        ['আজ, যদি আপনি বলেন যে আপনি একজন আধ্যাত্মিক ব্যক্তি, লোকেরা মনে করে যে আপনার একটি তদন্তের প্রয়োজন।'],
        ['আজ, আপনি যদি বলেন যে আপনি আধ্যাত্মিক মানুষ, তবে লোকে মনে করে আপনার ওপর তদন্ত চালানো দরকার!'],
      ],
      [
        ['যদি আপনি চুপচাপ বসেন মাত্র দশ মিনিটের জন্য', 'প্রতিদিন, আপনার জীবন বদলে যাবে।'],
        ['আপনি যদি রোজ মাত্র দশ মিনিট চুপচাপ বসেন,', 'তাহলে আপনার জীবন বদলে যাবে!'],
      ],
      [
        ['বেশিরভাগ মানুষ তাদের পুরো জীবন কাটায় জিনিসের পেছনে দৌড়ে', 'যা তাদের এমনকি দরকারও নেই।'],
        ['বেশিরভাগ মানুষ সারা জীবন এমন সব জিনিসের পেছনে ছুটে কাটিয়ে দেয়,', 'যেগুলোর তাদের দরকারই নেই!'],
      ],
    ],
    extra: [
      {
        english: ['not with a sword or any kind of weapon, but simply out of their consciousness.'],
        right: ['কোনো তলোয়ার বা অস্ত্রের জোরে নয়, বরং স্রেফ তাঁদের চেতনার ক্ষমতায়।'],
      },
      {
        lesson: 'Indian-English "simply because" and "somewhere" said by what they mean, not word for word: never "স্রেফ এই কারণে যে" or a "কোথাও" that is no place.',
        english: ['I keep going back there, simply because somewhere', 'it feels like home.'],
        wrong: ['আমি বারবার সেখানে ফিরে যাই, স্রেফ এই কারণে যে কোথাও', 'এটা বাড়ির মতো মনে হয়।'],
        right: ['ওখানে বারবার ফিরে যাই, কারণ কেন জানি না,', 'জায়গাটা নিজের বাড়ির মতো লাগে।'],
      },
    ],
  },
  Assamese: {
    note: 'Use everyday spoken Assamese, as people say it aloud, not the formal written register or heavy Sanskrit words where an everyday word exists, unless the style above asks for them.',
    pairs: [
      [
        ['আজি, যদি আপুনি কয় যে আপুনি এজন আধ্যাত্মিক ব্যক্তি, মানুহে ভাবে যে আপোনাক এটা তদন্তৰ প্ৰয়োজন।'],
        ['আজি আপুনি যদি কয় যে আপুনি আধ্যাত্মিক মানুহ, তেন্তে মানুহে ভাবে আপোনাৰ ওপৰত তদন্ত চলোৱা উচিত!'],
      ],
      [
        ['যদি আপুনি মনে মনে বহে মাত্ৰ দহ মিনিটৰ বাবে', 'প্ৰতিদিনে, আপোনাৰ জীৱন সলনি হ\'ব।'],
        ['আপুনি যদি প্ৰতিদিনে মাত্ৰ দহ মিনিট মনে মনে বহে,', 'তেন্তে আপোনাৰ জীৱন সলনি হৈ যাব!'],
      ],
      [
        ['বেছিভাগ মানুহে তেওঁলোকৰ গোটেই জীৱন কটায় বস্তুৰ পিছত দৌৰি', 'যিবোৰ তেওঁলোকক আনকি প্ৰয়োজন নাই।'],
        ['বেছিভাগ মানুহে গোটেই জীৱনটো এনেবোৰ বস্তুৰ পিছত দৌৰি কটাই দিয়ে,', 'যিবোৰৰ তেওঁলোকৰ প্ৰয়োজনেই নাই!'],
      ],
    ],
  },
  Gujarati: {
    note: 'Use everyday spoken Gujarati, as people say it aloud (પણ, ફક્ત, હંમેશા), not formal written Gujarati or Sanskrit connectives (પરંતુ, કેવળ, સદૈવ), unless the style above asks for them.',
    pairs: [
      [
        ['આજે, જો તમે કહો છો કે તમે એક આધ્યાત્મિક વ્યક્તિ છો, લોકો વિચારે છે કે તમને એક તપાસની જરૂર છે.'],
        ['આજે જો તમે કહો કે તમે આધ્યાત્મિક માણસ છો, તો લોકોને લાગે છે કે તમારી તપાસ થવી જોઈએ!'],
      ],
      [
        ['જો તમે શાંતિથી બેસો છો ફક્ત દસ મિનિટ માટે', 'દરરોજ, તમારું જીવન બદલાઈ જશે.'],
        ['જો તમે રોજ ફક્ત દસ મિનિટ શાંતિથી બેસો,', 'તો તમારું જીવન બદલાઈ જશે!'],
      ],
      [
        ['મોટાભાગના લોકો તેમનું આખું જીવન વિતાવે છે વસ્તુઓની પાછળ દોડતા', 'જેની તેમને જરૂર પણ નથી.'],
        ['મોટાભાગના લોકો આખી જિંદગી એવી વસ્તુઓ પાછળ દોડવામાં વિતાવી દે છે,', 'જેની તેમને જરૂર પણ નથી!'],
      ],
    ],
  },
  Kannada: {
    // Written Kannada (ಹೇಳಿದರೆ, ಮಾಡುತ್ತದೆ) in the examples made the dub mix it with spoken forms in one line.
    note: 'Use spoken Kannada, as it is said aloud (ಹೇಳಿದ್ರೆ, ಕೂತ್ರೆ, ಬದಲಾಗುತ್ತೆ, ಅಂದ್ಕೊಳ್ತಾರೆ), not written Kannada (ಹೇಳಿದರೆ, ಕುಳಿತರೆ, ಬದಲಾಗುತ್ತದೆ, ಅಂದುಕೊಳ್ಳುತ್ತಾರೆ), and never both in one line, unless the style above asks for written Kannada. An English word Kannada speakers say in English in everyday talk stays English, in Kannada letters (ಕೆಮಿಸ್ಟ್ರಿ, ಸಿಸ್ಟಮ್), not the textbook Kannada word (ರಸಾಯನಶಾಸ್ತ್ರ).',
    pairs: [
      [
        ['ಇಂದು, ನೀವು ಒಬ್ಬ ಆಧ್ಯಾತ್ಮಿಕ ವ್ಯಕ್ತಿ ಎಂದು ನೀವು ಹೇಳಿದರೆ, ಜನರು ನಿಮಗೆ ಒಂದು ತನಿಖೆಯ ಅಗತ್ಯವಿದೆ ಎಂದು ಯೋಚಿಸುತ್ತಾರೆ.'],
        ['ಇವತ್ತಿನ ದಿನ ನೀವೇನಾದ್ರೂ ನಾನು ಆಧ್ಯಾತ್ಮಿಕ ವ್ಯಕ್ತಿ ಅಂತ ಹೇಳಿದ್ರೆ, ಜನ ನಿಮ್ಮ ಮೇಲೆ ತನಿಖೆ ಮಾಡ್ಬೇಕು ಅಂತ ಅಂದ್ಕೊಳ್ತಾರೆ!'],
      ],
      [
        ['ನೀವು ಶಾಂತವಾಗಿ ಕುಳಿತರೆ ಕೇವಲ ಹತ್ತು ನಿಮಿಷಗಳ ಕಾಲ', 'ಪ್ರತಿದಿನ, ನಿಮ್ಮ ಜೀವನ ಬದಲಾಗುತ್ತದೆ.'],
        ['ನೀವು ದಿನಾ ಬರೀ ಹತ್ತು ನಿಮಿಷ ಸುಮ್ನೆ ಶಾಂತವಾಗಿ ಕೂತ್ಕೊಂಡ್ರೆ,', 'ನಿಮ್ಮ ಜೀವನಾನೇ ಬದಲಾಗೋಗುತ್ತೆ!'],
      ],
      [
        ['ಹೆಚ್ಚಿನ ಜನರು ತಮ್ಮ ಇಡೀ ಜೀವನವನ್ನು ಕಳೆಯುತ್ತಾರೆ ವಸ್ತುಗಳ ಹಿಂದೆ ಓಡುತ್ತಾ', 'ಅವರಿಗೆ ಅಗತ್ಯವೂ ಇಲ್ಲದ.'],
        ['ತುಂಬಾ ಜನ ತಮ್ಮ ಇಡೀ ಜೀವನಾನ, ತಮಗೆ ಬೇಕೇ ಇಲ್ಲದ ವಸ್ತುಗಳ ಹಿಂದೆ', 'ಓಡ್ತಾ ಓಡ್ತಾನೇ ಕಳೆದುಬಿಡ್ತಾರೆ!'],
      ],
    ],
    extra: [
      {
        lesson: 'When a part moves into the other cue, the cue it left gets another part of the sentence, so neither cue goes quiet; a describing word stays with its word.',
        english: ['Every human being has the capacity to live', 'a joyful and peaceful life.'],
        wrong: ['ಪ್ರತಿಯೊಬ್ಬ ಮನುಷ್ಯನಿಗೂ ಆನಂದದ ಮತ್ತು ಶಾಂತಿಯುತ ಜೀವನವನ್ನು ಬದುಕುವ ಸಾಮರ್ಥ್ಯ', 'ಇದೆ.'],
        right: ['ಪ್ರತಿಯೊಬ್ಬ ಮನುಷ್ಯನಿಗೂ ಬದುಕೋಕೆ ಸಾಮರ್ಥ್ಯ ಇದೆ,', 'ಅದೂ ಆನಂದವಾಗಿ, ನೆಮ್ಮದಿಯಾಗಿ!'],
      },
    ],
  },
  Malayalam: {
    note: 'Use everyday spoken Malayalam, as people say it aloud (പറഞ്ഞാൽ, അതുകൊണ്ട്, പക്ഷേ), not written or literary Malayalam (പറയുകയാണെങ്കിൽ, അതിനാൽ, എന്നാൽ), unless the style above asks for it.',
    pairs: [
      [
        ['ഇന്ന്, നിങ്ങൾ ഒരു ആത്മീയ വ്യക്തിയാണെന്ന് നിങ്ങൾ പറയുകയാണെങ്കിൽ, നിങ്ങൾക്ക് ഒരു അന്വേഷണം ആവശ്യമാണെന്ന് ആളുകൾ ചിന്തിക്കുന്നു.'],
        ['ഇന്ന് ഞാനൊരു ആത്മീയ മനുഷ്യനാണെന്ന് നിങ്ങൾ പറഞ്ഞാൽ, നിങ്ങളെക്കുറിച്ച് അന്വേഷണം നടത്തണമെന്നാണ് ആളുകൾ കരുതുന്നത്!'],
      ],
      [
        ['നിങ്ങൾ ശാന്തമായി ഇരുന്നാൽ വെറും പത്ത് മിനിറ്റ് നേരത്തേക്ക്', 'എല്ലാ ദിവസവും, നിങ്ങളുടെ ജീവിതം മാറും.'],
        ['നിങ്ങൾ ദിവസവും വെറും പത്തു മിനിറ്റ് ശാന്തമായി ഇരുന്നാൽ,', 'നിങ്ങളുടെ ജീവിതം മാറും!'],
      ],
      [
        ['മിക്ക ആളുകളും അവരുടെ ജീവിതം മുഴുവൻ ചെലവഴിക്കുന്നു സാധനങ്ങളുടെ പിന്നാലെ ഓടി', 'അവർക്ക് ആവശ്യം പോലുമില്ലാത്ത.'],
        ['മിക്കവരും, തങ്ങൾക്ക് ആവശ്യം പോലുമില്ലാത്ത കാര്യങ്ങളുടെ പിന്നാലെ ഓടി', 'ജീവിതം മുഴുവൻ കഴിച്ചുകൂട്ടുന്നു!'],
      ],
    ],
  },
  Marathi: {
    note: 'Use everyday spoken Marathi, as people say it aloud (वाटतं, आयुष्य, पण, फक्त), not formal written Marathi or Sanskrit connectives (परंतु, केवळ, अतः), unless the style above asks for them.',
    pairs: [
      [
        ['आज, जर तुम्ही म्हणता की तुम्ही एक आध्यात्मिक व्यक्ती आहात, लोक विचार करतात की तुम्हाला एका चौकशीची गरज आहे.'],
        ['आज जर तुम्ही म्हणालात की तुम्ही आध्यात्मिक माणूस आहात, तर लोकांना वाटतं की तुमची चौकशी झाली पाहिजे!'],
      ],
      [
        ['जर तुम्ही शांतपणे बसलात फक्त दहा मिनिटांसाठी', 'दररोज, तुमचं आयुष्य बदलेल.'],
        ['जर तुम्ही रोज फक्त दहा मिनिटं शांत बसलात,', 'तर तुमचं आयुष्य बदलून जाईल!'],
      ],
      [
        ['बहुतेक लोक त्यांचं संपूर्ण आयुष्य घालवतात गोष्टींच्या मागे धावत', 'ज्यांची त्यांना गरजसुद्धा नाही.'],
        ['बहुतेक लोक आपलं सगळं आयुष्य अशा गोष्टींच्या मागे धावण्यात घालवतात,', 'ज्यांची त्यांना गरजही नसते!'],
      ],
    ],
  },
  Nepali: {
    note: 'Use everyday spoken Nepali, as people say it aloud (मान्छे, भने, तर, सधैं), not formal written Nepali (मानिसहरू, यदि, परन्तु, सदैव), unless the style above asks for it.',
    pairs: [
      [
        ['आज, यदि तपाईं भन्नुहुन्छ कि तपाईं एक आध्यात्मिक व्यक्ति हुनुहुन्छ, मानिसहरू सोच्छन् कि तपाईंलाई एउटा अनुसन्धानको आवश्यकता छ।'],
        ['आज तपाईंले म आध्यात्मिक मान्छे हुँ भन्नुभयो भने, मान्छेहरूलाई लाग्छ कि तपाईंको छानबिन हुनुपर्छ!'],
      ],
      [
        ['यदि तपाईं शान्त भएर बस्नुहुन्छ केवल दस मिनेटको लागि', 'हरेक दिन, तपाईंको जीवन बदलिनेछ।'],
        ['तपाईं दिनहुँ दस मिनेट मात्र शान्त भएर बस्नुभयो भने,', 'तपाईंको जीवन बदलिन्छ!'],
      ],
      [
        ['धेरैजसो मानिसहरू आफ्नो पूरै जीवन बिताउँछन् चीजहरूको पछि दौडँदै', 'जुन उनीहरूलाई चाहिँदैन पनि।'],
        ['धेरैजसो मान्छे जिन्दगीभर, आफूलाई चाहिँदै नचाहिने', 'कुराको पछि दौडेर बिताउँछन्!'],
      ],
    ],
  },
  Odia: {
    note: 'Use everyday spoken Odia, as people in Odisha say it aloud at home (ଲୋକେ, ଦରକାର, ପୁଣି, ଏମିତି, ସେମିତି, ଏଇଟା, ବି, ଆଉ, ଖାଲି, ପୂରା), not formal written or newspaper Odia, and no heavy Sanskrit words (ଆବଶ୍ୟକତା, ପୁନର୍ବାର, ଅତଏବ, ଏପରି, ଏହା, ମଧ୍ୟ, ଏବଂ, କେବଳ, ସମ୍ପୂର୍ଣ୍ଣ), unless the style above asks for them. Use the short spoken verb forms people say, not the long written ones.',
    pairs: [
      [
        ['ଆଜି, ଯଦି ଆପଣ କୁହନ୍ତି ଯେ ଆପଣ ଜଣେ ଆଧ୍ୟାତ୍ମିକ ବ୍ୟକ୍ତି, ଲୋକମାନେ ଚିନ୍ତା କରନ୍ତି ଯେ ଆପଣଙ୍କୁ ଗୋଟିଏ ତଦନ୍ତର ଆବଶ୍ୟକତା ଅଛି।'],
        ['ଆଜି ଆପଣ ଯଦି କୁହନ୍ତି ଆପଣ ଜଣେ ଆଧ୍ୟାତ୍ମିକ ମଣିଷ, ତେବେ ଲୋକେ ଭାବନ୍ତି ଆପଣଙ୍କ ଉପରେ ତଦନ୍ତ ହେବା ଦରକାର!'],
      ],
      [
        ['ଯଦି ଆପଣ ଚୁପଚାପ୍ ବସନ୍ତି କେବଳ ଦଶ ମିନିଟ୍ ପାଇଁ', 'ପ୍ରତିଦିନ, ଆପଣଙ୍କ ଜୀବନ ବଦଳିଯିବ।'],
        ['ଆପଣ ଯଦି ସବୁଦିନ ଖାଲି ଦଶ ମିନିଟ୍ ଚୁପଚାପ୍ ବସନ୍ତି,', 'ତେବେ ଆପଣଙ୍କ ଜୀବନ ବଦଳିଯିବ!'],
      ],
      [
        ['ଅଧିକାଂଶ ଲୋକ ସେମାନଙ୍କ ପୂରା ଜୀବନ ବିତାନ୍ତି ଜିନିଷ ପଛରେ ଦୌଡ଼ି', 'ଯାହା ସେମାନଙ୍କୁ ଏପରିକି ଦରକାର ନାହିଁ।'],
        ['ବେଶୀଭାଗ ଲୋକ ସାରା ଜୀବନ ଏମିତି ଜିନିଷ ପଛରେ ଦୌଡ଼ି ବିତାଇ ଦିଅନ୍ତି,', 'ଯାହା ସେମାନଙ୍କର ଦରକାର ହିଁ ନାହିଁ!'],
      ],
    ],
  },
  Punjabi: {
    note: 'Use everyday spoken Punjabi, as people say it aloud (ਸੋਚਦੇ ਨੇ, ਇਨਸਾਨ, ਪਰ, ਸਿਰਫ਼), not formal written Punjabi or Sanskrit words (ਵਿਅਕਤੀ, ਪਰੰਤੂ, ਕੇਵਲ), unless the style above asks for them.',
    pairs: [
      [
        ['ਅੱਜ, ਜੇ ਤੁਸੀਂ ਕਹਿੰਦੇ ਹੋ ਕਿ ਤੁਸੀਂ ਇੱਕ ਅਧਿਆਤਮਿਕ ਵਿਅਕਤੀ ਹੋ, ਲੋਕ ਸੋਚਦੇ ਹਨ ਕਿ ਤੁਹਾਨੂੰ ਇੱਕ ਜਾਂਚ ਦੀ ਲੋੜ ਹੈ।'],
        ['ਅੱਜ ਜੇ ਤੁਸੀਂ ਕਹੋ ਕਿ ਤੁਸੀਂ ਅਧਿਆਤਮਿਕ ਇਨਸਾਨ ਹੋ, ਤਾਂ ਲੋਕ ਸੋਚਦੇ ਨੇ ਕਿ ਤੁਹਾਡੀ ਜਾਂਚ ਹੋਣੀ ਚਾਹੀਦੀ ਹੈ!'],
      ],
      [
        ['ਜੇ ਤੁਸੀਂ ਚੁੱਪਚਾਪ ਬੈਠਦੇ ਹੋ ਸਿਰਫ਼ ਦਸ ਮਿੰਟ ਲਈ', 'ਹਰ ਰੋਜ਼, ਤੁਹਾਡੀ ਜ਼ਿੰਦਗੀ ਬਦਲ ਜਾਵੇਗੀ।'],
        ['ਜੇ ਤੁਸੀਂ ਰੋਜ਼ ਸਿਰਫ਼ ਦਸ ਮਿੰਟ ਚੁੱਪਚਾਪ ਬੈਠੋ,', 'ਤਾਂ ਤੁਹਾਡੀ ਜ਼ਿੰਦਗੀ ਬਦਲ ਜਾਵੇਗੀ!'],
      ],
      [
        ['ਜ਼ਿਆਦਾਤਰ ਲੋਕ ਆਪਣੀ ਪੂਰੀ ਜ਼ਿੰਦਗੀ ਬਿਤਾਉਂਦੇ ਹਨ ਚੀਜ਼ਾਂ ਦੇ ਪਿੱਛੇ ਭੱਜਦੇ ਹੋਏ', 'ਜਿਨ੍ਹਾਂ ਦੀ ਉਨ੍ਹਾਂ ਨੂੰ ਲੋੜ ਵੀ ਨਹੀਂ ਹੈ।'],
        ['ਜ਼ਿਆਦਾਤਰ ਲੋਕ ਸਾਰੀ ਜ਼ਿੰਦਗੀ ਉਹਨਾਂ ਚੀਜ਼ਾਂ ਪਿੱਛੇ ਭੱਜਣ \'ਚ ਲੰਘਾ ਦਿੰਦੇ ਨੇ,', 'ਜਿਨ੍ਹਾਂ ਦੀ ਉਹਨਾਂ ਨੂੰ ਲੋੜ ਤੱਕ ਨਹੀਂ!'],
      ],
    ],
  },
  Tamil: {
    // Written Tamil (நீங்கள், சொன்னால்) is not how anyone talks; examples in it made the dub sound read out.
    note: 'Use spoken Tamil, as it is said aloud (நீங்க, சொன்னா, நினைக்கிறாங்க), not written Tamil (நீங்கள், சொன்னால், நினைக்கிறார்கள்), unless the style above asks for written Tamil.',
    pairs: [
      [
        ['இன்று, நீங்கள் ஒரு ஆன்மீக நபர் என்று நீங்கள் சொன்னால், மக்கள் உங்களுக்கு ஒரு விசாரணை தேவை என்று நினைக்கிறார்கள்.'],
        ['இன்னைக்கு நீங்க ஆன்மீகவாதின்னு சொன்னா, உங்கள விசாரிக்கணும்னு மக்கள் நினைக்கிறாங்க!'],
      ],
      [
        ['நீங்கள் அமைதியாக உட்கார்ந்தால் வெறும் பத்து நிமிடங்களுக்கு', 'ஒவ்வொரு நாளும், உங்கள் வாழ்க்கை மாறும்.'],
        ['தினமும் வெறும் பத்து நிமிஷம் அமைதியா உட்கார்ந்தா,', 'உங்க வாழ்க்கையே மாறிடும்!'],
      ],
      [
        ['பெரும்பாலான மக்கள் தங்கள் முழு வாழ்க்கையையும் செலவிடுகிறார்கள் பொருட்களின் பின்னால் ஓடி', 'அவர்களுக்குத் தேவை கூட இல்லாத.'],
        ['பெரும்பாலானவங்க வாழ்நாள் முழுக்க, தேவையே இல்லாத விஷயங்களுக்குப் பின்னாடி', 'ஓடியே கழிச்சிடுறாங்க!'],
      ],
    ],
  },
  Telugu: {
    note: 'Use everyday spoken Telugu (vyavaharika), as people say it aloud (జనం, అంటే, కాబట్టి), not bookish or formal Telugu (ప్రజలు for ordinary people, మరియు, అనగా, కావున), unless the style above asks for it.',
    pairs: [
      [
        ['ఈ రోజు, మీరు ఒక ఆధ్యాత్మిక వ్యక్తి అని మీరు చెబితే, ప్రజలు మీకు ఒక దర్యాప్తు అవసరం అని ఆలోచిస్తారు.'],
        ['ఈరోజు మీరు ఆధ్యాత్మిక వ్యక్తినని చెబితే, మీ మీద దర్యాప్తు జరగాలని జనం అనుకుంటారు!'],
      ],
      [
        ['మీరు ప్రశాంతంగా కూర్చుంటే కేవలం పది నిమిషాల పాటు', 'ప్రతిరోజూ, మీ జీవితం మారుతుంది.'],
        ['మీరు రోజూ కేవలం పది నిమిషాలు ప్రశాంతంగా కూర్చుంటే,', 'మీ జీవితం మారిపోతుంది!'],
      ],
      [
        ['చాలా మంది ప్రజలు తమ జీవితమంతా గడుపుతారు వస్తువుల వెనక పరిగెత్తుతూ', 'వాళ్ళకి అవసరం కూడా లేని.'],
        ['చాలామంది జీవితమంతా, తమకు అవసరమే లేని వాటి వెనక', 'పరిగెత్తుతూనే గడిపేస్తారు!'],
      ],
    ],
  },
};

/** Dub languages that have examples. */
export const EXAMPLE_LANGUAGES = Object.keys(LANGUAGE_EXAMPLES);

/** Cues in one line, "|" between them, each quoted. */
const cueLine = (cues) => cues.map((text) => `"${text}"`).join(' | ');

/**
 * The examples for `targetLanguage` as a prompt section, or '' when it has
 * none. The same text for every batch of a language, so it can sit in the
 * part of the prompt a model can cache.
 */
export const examplesBlock = (targetLanguage) => {
  const set = LANGUAGE_EXAMPLES[String(targetLanguage || '').trim()];
  if (!set) return '';
  const lines = [
    `EXAMPLES IN ${targetLanguage.toUpperCase()}`,
    `How the approach above sounds in ${targetLanguage}. "|" separates cues. "Not this" keeps the English word order cue by cue, or makes the mistake its lesson names; "This" says the whole sentence the way a ${targetLanguage} speaker would, then splits it over the same cues by their length. Learn the approach from them; never copy their words into the translation.`,
    ...(set.note ? [set.note] : []),
    ...(writingRule(targetLanguage) ? [writingRule(targetLanguage)] : []),
    ...(bookishLine(targetLanguage.trim()) ? [`Say these the spoken way: ${bookishLine(targetLanguage.trim())}.`] : []),
  ];
  set.pairs.forEach(([wrong, right], index) => {
    lines.push('', `${index + 1}. ${LESSONS[index]}`, `English: ${cueLine(SOURCES[index])}`, `Not this: ${cueLine(wrong)}`, `This: ${cueLine(right)}`);
  });
  let number = set.pairs.length;
  for (const example of set.extra || []) {
    lines.push('');
    if (example.lesson) lines.push(`${(number += 1)}. ${example.lesson}`);
    lines.push(`English: ${cueLine(example.english)}`);
    if (example.wrong) lines.push(`Not this: ${cueLine(example.wrong)}`);
    lines.push(`This: ${cueLine(example.right)}`);
  }
  return `${lines.join('\n')}\n`;
};
