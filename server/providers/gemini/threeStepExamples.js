/**
 * The examples inside the 3-Step Script prompts, in the language being dubbed.
 *
 * The team wrote their prompts for Telugu, and the examples in them stayed
 * Telugu whatever language was asked for: they could not show how spoken
 * Hindi or Tamil sounds. Here each example has a version in every dub
 * language, and withExamples() puts the right one in as a prompt is sent.
 * The rules around them are never touched, and Telugu keeps the team's own.
 *
 * Three examples are new, in all twelve languages (2026-12-23):
 *  - sync fit: one sentence said too long and said to fit, with the syllables
 *    of both counted by lineSyllables. The fitting one stays near 6 syllables
 *    a second: on real Hindi dubs lines in sync ran at about 5.8 and lines
 *    that came out too long at about 7.5.
 *  - meaning: one sentence word for word, and as he means it.
 *  - talk: four segments of a talk in book language, and as people say it,
 *    with the app's own list of written words and what is said instead
 *    (spokenWords.js), which the other translation modes already had.
 *
 * The eleven languages other than Telugu are drafts, to be corrected by
 * native speakers.
 */
import { lineSyllables } from '../../lib/syllables.js';
import { bookishLine } from '../../lib/spokenWords.js';
import { withoutNukta } from '../../lib/hindiWriting.js';

/** The two segments of the sync fit example: seconds spoken, gap after, English. */
export const FIT_SOURCE = [
  { seconds: 2.3, gap: 0.1, text: 'If you do not take charge of your mind,' },
  { seconds: 2.1, gap: 0.15, text: 'it will go on making trouble for you.' },
];

/** The four segments of the everyday talk example. */
export const TALK_SOURCE = [
  { seconds: 1.9, gap: 0.5, text: 'See, when you buy a new phone,' },
  { seconds: 2.4, gap: 0.7, text: 'you want to know every feature in it.' },
  { seconds: 3.1, gap: 0.45, text: 'But you have been using this mind for thirty years' },
  { seconds: 2.6, gap: 0.9, text: 'and you have never once opened the manual!' },
];

/** The English of the meaning example. */
const MEANING_SOURCE = 'The moment you stop fighting with yourself, everything falls into place.';

/**
 * Per language:
 *  pulses   [pulse by pulse, whole thought poured in] of "the worship of the ... divine ... in the feminine form ... was hugely prevalent"
 *  spoken   [written, spoken] pairs
 *  drop     [written, spoken] of "I went there. I saw it."
 *  quote    [not this, this, why] of "Everyone is asking, "Sadhguru, why are you breaking your head over this?""
 *  because  [WAY 1, WAY 2]: "You won't care, because you won't listen." / "Because you have put so much effort, you are getting good results."
 *  you      the respectful "you", and the informal one
 *  short    [written, spoken] short forms, the last one showing "only"; `only` says how the language adds it (an ending unless given)
 *  fit      [too long, fits], each one string per segment of FIT_SOURCE
 *  meaning  [word for word, as he means it] of MEANING_SOURCE
 *  talk     [stiff, everyday], each one string per segment of TALK_SOURCE
 */
export const STEP_EXAMPLES = {
  Hindi: {
    pulses: ['की पूजा ... दिव्यता की ... स्त्री रूप में ... बहुत प्रचलित थी', 'दिव्यता को ... स्त्री रूप में ... पूजना ... बहुत आम बात थी'],
    spoken: [['क्या आप जानते हैं', 'पता है'], ['यदि आपको नहीं मालूम', 'पता न हो तो'], ['इस प्रकार से', 'ऐसे']],
    drop: ['मैं वहाँ गया था। मैंने वह देखा था।', 'वहाँ गया। वो देखा।'],
    quote: ['सब लोग, "सद्गुरु, आप इसमें अपना सिर क्यों खपा रहे हैं?" ऐसा पूछ रहे हैं।', 'सब पूछ रहे हैं, "सद्गुरु, आप इसमें अपना सिर क्यों खपा रहे हैं?"', 'Spoken Hindi says the verb of asking first, then the quote.'],
    because: ['आपको फ़र्क़ नहीं पड़ेगा, क्योंकि आप सुनेंगे ही नहीं।', 'आपने इतनी मेहनत की है, इसलिए अच्छे नतीजे मिल रहे हैं।'],
    you: ['आप (with करते हैं, कीजिए)', 'तुम (करते हो, करो) or तू'],
    short: [['यह', 'ये'], ['वह', 'वो'], ['ऐसा हो सकता है कि', 'शायद'], ['सिर्फ़ आपके लिए', 'आपके लिए ही']],
    only: 'a particle',
    fit: [
      ['यदि आप अपने मन की ज़िम्मेदारी अपने हाथों में नहीं लेते हैं,', 'तो वह आपके लिए लगातार परेशानियाँ पैदा करता रहेगा।'],
      ['मन की लगाम अपने हाथ में नहीं ली,', 'तो ये आपको सताता रहेगा।'],
    ],
    meaning: ['क्षण जब आप अपने साथ लड़ना बंद करते हैं, सब कुछ जगह में गिर जाता है।', 'जिस पल आप ख़ुद से लड़ना छोड़ देते हैं, सब अपने आप ठीक हो जाता है।'],
    talk: [
      ['देखिए, जब आप एक नया फ़ोन खरीदते हैं...', 'आप उसमें मौजूद प्रत्येक विशेषता को जानना चाहते हैं।', 'परंतु आप इस मन का उपयोग तीस वर्षों से कर रहे हैं...', 'और आपने एक बार भी उपयोगकर्ता पुस्तिका नहीं खोली!'],
      ['देखिए, नया फ़ोन लेते हैं ना...', 'तो उसका एक-एक फ़ीचर जानना है आपको।', 'पर इस मन को आप तीस साल से चला रहे हैं...', 'और एक बार भी इसका मैनुअल नहीं खोला!'],
    ],
  },
  Bengali: {
    pulses: ['-র উপাসনা ... দিব্যতার ... নারী রূপে ... খুব প্রচলিত ছিল', 'দিব্যতাকে ... নারী রূপে ... পুজো করার চল ... খুব বেশি ছিল'],
    spoken: [['আপনি কি জানেন', 'জানেন'], ['যদি আপনার জানা না থাকে', 'না জানলে'], ['এই প্রকারে', 'এভাবে']],
    drop: ['আমি সেখানে গিয়েছিলাম। আমি সেটি দেখেছিলাম।', 'ওখানে গেলাম। ওটা দেখলাম।'],
    quote: ['সবাই, "সদগুরু, আপনি এটা নিয়ে এত মাথা ঘামাচ্ছেন কেন?" এমন জিজ্ঞেস করছে।', 'সবাই জিজ্ঞেস করছে, "সদগুরু, আপনি এটা নিয়ে এত মাথা ঘামাচ্ছেন কেন?"', 'Spoken Bengali says the verb of asking first, then the quote.'],
    because: ['আপনার কিছু যাবে আসবে না, কারণ আপনি শুনবেনই না।', 'আপনি এত খেটেছেন বলেই, ভালো ফল পাচ্ছেন।'],
    you: ['আপনি (with করেন, করুন)', 'তুমি (করো) or তুই'],
    short: [['এমন হতে পারে যে', 'হয়তো'], ['আরও একটি', 'আরেকটা'], ['করতে পারা যায়', 'করা যায়'], ['কেবলমাত্র আপনার জন্য', 'শুধু আপনার জন্য']],
    only: 'a separate word, শুধু',
    fit: [
      ['আপনি যদি আপনার মনের দায়িত্ব নিজের হাতে তুলে না নেন,', 'তাহলে সেটা আপনার জন্য ক্রমাগত সমস্যা তৈরি করতেই থাকবে।'],
      ['মনের লাগাম যদি হাতে না নেন,', 'সে আপনাকে জ্বালিয়েই যাবে।'],
    ],
    meaning: ['মুহূর্তটি যখন আপনি আপনার নিজের সাথে লড়াই করা বন্ধ করেন, সবকিছু জায়গায় পড়ে যায়।', 'যে মুহূর্তে আপনি নিজের সঙ্গে লড়াই থামান, সব আপনা থেকেই ঠিক হয়ে যায়।'],
    talk: [
      ['দেখুন, যখন আপনি একটি নতুন ফোন ক্রয় করেন...', 'আপনি তার মধ্যে থাকা প্রতিটি বৈশিষ্ট্য জানতে চান।', 'কিন্তু আপনি এই মনকে ত্রিশ বছর যাবৎ ব্যবহার করে আসছেন...', 'এবং আপনি একবারও ব্যবহারকারী নির্দেশিকাটি খোলেননি!'],
      ['দেখুন, নতুন ফোন কিনলে...', 'তার প্রত্যেকটা ফিচার আপনার জানা চাই।', 'কিন্তু এই মনটা তিরিশ বছর ধরে ব্যবহার করছেন...', 'অথচ একবারও ম্যানুয়ালটা খোলেননি!'],
    ],
  },
  Assamese: {
    pulses: ['ৰ পূজা ... দিব্যতাৰ ... নাৰী ৰূপত ... খুব প্ৰচলিত আছিল', 'দিব্যতাক ... নাৰী ৰূপত ... পূজা কৰাটো ... বৰ সাধাৰণ কথা আছিল'],
    spoken: [['আপুনি জানেনে', 'জানেনে'], ['যদি আপুনি নাজানে', 'নাজানিলে'], ['কি প্ৰকাৰে', 'কেনেকৈ']],
    drop: ['মই তালৈ গৈছিলোঁ। মই সেইটো দেখিছিলোঁ।', "তালৈ গ'লোঁ। সেইটো দেখিলোঁ।"],
    quote: ['সকলোৱে সুধিছে, "সদগুৰু, আপুনি এইটোক লৈ কিয় ইমান মূৰ ঘমাইছে?"', 'সকলোৱে, "সদগুৰু, আপুনি এইটোক লৈ কিয় ইমান মূৰ ঘমাইছে?" বুলি সুধিছে।', 'The verb of asking moved after the quote, with বুলি.'],
    because: ['আপোনাৰ একো নাযায় নাহে, কাৰণ আপুনি নুশুনেই।', 'আপুনি ইমান কষ্ট কৰিছে বাবেই, ভাল ফল পাইছে।'],
    you: ['আপুনি (with কৰে, কৰক)', 'তুমি (কৰা) or তই'],
    short: [["এনেকুৱা হ'ব পাৰে যে", 'হয়তো'], ['আন এটা', 'বেলেগ এটা'], ['কৰিবলৈ সক্ষম নহয়', 'কৰিব নোৱাৰে'], ['কেৱল আপোনাৰ বাবে', 'আপোনাৰ বাবেহে']],
    fit: [
      ['যদি আপুনি আপোনাৰ মনৰ দায়িত্ব নিজৰ হাতত তুলি নলয়,', 'তেন্তে ই আপোনাৰ বাবে একেৰাহে সমস্যাৰ সৃষ্টি কৰি থাকিব।'],
      ["মনৰ লেকাম নিজৰ হাতত নল'লে,", 'ই আপোনাক আমনি কৰিয়েই থাকিব।'],
    ],
    meaning: ['মুহূৰ্তটো যেতিয়া আপুনি আপোনাৰ নিজৰ সৈতে যুঁজা বন্ধ কৰে, সকলোবোৰ ঠাইত পৰি যায়।', 'যি মুহূৰ্তত আপুনি নিজৰ লগত যুঁজিবলৈ এৰে, সকলো আপোনা-আপুনি ঠিক হৈ যায়।'],
    talk: [
      ['চাওক, যেতিয়া আপুনি এটা নতুন ফোন ক্ৰয় কৰে...', 'আপুনি তাত থকা প্ৰতিটো বৈশিষ্ট্য জানিব বিচাৰে।', 'কিন্তু আপুনি এই মনটো ত্ৰিশ বছৰ ধৰি ব্যৱহাৰ কৰি আহিছে...', 'আৰু আপুনি এবাৰো ব্যৱহাৰকাৰীৰ নিৰ্দেশিকা খোলা নাই!'],
      ['চাওক, নতুন ফোন এটা কিনিলে...', 'আপুনি তাৰ প্ৰতিটো ফিচাৰ জানিব বিচাৰে।', 'কিন্তু এই মনটো ত্ৰিশ বছৰ ধৰি চলাই আছে...', 'অথচ এবাৰো মেনুৱেলখন খুলি চোৱা নাই!'],
    ],
  },
  Gujarati: {
    pulses: ['ની પૂજા ... દિવ્યતાની ... સ્ત્રી સ્વરૂપમાં ... ખૂબ પ્રચલિત હતી', 'દિવ્યતાને ... સ્ત્રી સ્વરૂપે ... પૂજવાનું ચલણ ... ખૂબ હતું'],
    spoken: [['શું તમે જાણો છો', 'ખબર છે'], ['જો તમને ખબર ન હોય', 'ખબર ન હોય તો'], ['આ પ્રકારે', 'આમ']],
    drop: ['હું ત્યાં ગયો હતો. મેં તે જોયું હતું.', 'ત્યાં ગયો. એ જોયું.'],
    quote: ['બધા, "સદગુરુ, તમે આમાં શું કામ આટલું માથું ફોડો છો?" એવું પૂછે છે.', 'બધા પૂછે છે, "સદગુરુ, તમે આમાં શું કામ આટલું માથું ફોડો છો?"', 'Spoken Gujarati says the verb of asking first, then the quote.'],
    because: ['તમને કોઈ ફરક નહીં પડે, કારણ કે તમે સાંભળશો જ નહીં.', 'તમે આટલી મહેનત કરી છે, એટલે સારાં પરિણામ મળે છે.'],
    you: ['તમે (with કરો છો, કરો)', 'તું (કરે છે, કર)'],
    short: [['એવું બની શકે કે', 'કદાચ'], ['તેમણે', 'એમણે'], ['કરી રહ્યા છે', 'કરે છે'], ['ફક્ત તમારા માટે', 'તમારા માટે જ']],
    only: 'a particle',
    fit: [
      ['જો તમે તમારા મનની જવાબદારી પોતાના હાથમાં નહીં લો,', 'તો તે તમારા માટે સતત મુશ્કેલીઓ ઊભી કરતું જ રહેશે.'],
      ['મનની લગામ જો હાથમાં નહીં લો,', 'તો એ તમને હેરાન કર્યા જ કરશે.'],
    ],
    meaning: ['ક્ષણ જ્યારે તમે તમારી જાત સાથે લડવાનું બંધ કરો છો, બધું જગ્યામાં પડી જાય છે.', 'જે ક્ષણે તમે તમારી જાત સાથે લડવાનું છોડી દો, બધું આપોઆપ ગોઠવાઈ જાય છે.'],
    talk: [
      ['જુઓ, જ્યારે તમે એક નવો ફોન ખરીદો છો...', 'તમે તેમાં રહેલી દરેક વિશેષતા જાણવા માંગો છો.', 'પરંતુ તમે આ મનનો ઉપયોગ ત્રીસ વર્ષથી કરી રહ્યા છો...', 'અને તમે એક પણ વાર વપરાશકર્તા માર્ગદર્શિકા ખોલી નથી!'],
      ['જુઓ, તમે નવો ફોન લો છો ને...', 'તો તમારે એનું એકેએક ફીચર જાણવું હોય.', 'પણ આ મન ત્રીસ વરસથી વાપરો છો...', 'ને એકેય વાર એનું મેન્યુઅલ ખોલ્યું નથી!'],
    ],
  },
  Kannada: {
    pulses: ['ಆರಾಧನೆ ... ದೈವತ್ವದ ... ಸ್ತ್ರೀ ರೂಪದಲ್ಲಿ ... ತುಂಬಾ ಪ್ರಚಲಿತವಾಗಿತ್ತು', 'ದೈವತ್ವಾನ ... ಸ್ತ್ರೀ ರೂಪದಲ್ಲಿ ... ಪೂಜೆ ಮಾಡೋದು ... ತುಂಬಾ ರೂಢಿಯಲ್ಲಿತ್ತು'],
    spoken: [['ನಿಮಗೆ ಗೊತ್ತಿದೆಯೇ', 'ಗೊತ್ತಾ'], ['ಗೊತ್ತಿಲ್ಲದಿದ್ದರೆ', 'ಗೊತ್ತಿಲ್ದಿದ್ರೆ'], ['ಎಂದು ಕೇಳುತ್ತಾರೆ', 'ಅಂತ ಕೇಳ್ತಾರೆ']],
    drop: ['ನಾನು ಅಲ್ಲಿಗೆ ಹೋದೆನು. ನಾನು ಅದನ್ನು ನೋಡಿದೆನು.', 'ಅಲ್ಲಿಗೆ ಹೋದೆ. ಅದನ್ನ ನೋಡ್ದೆ.'],
    quote: ['ಎಲ್ರೂ ಕೇಳ್ತಿದ್ದಾರೆ, "ಸದ್ಗುರು, ನೀವ್ಯಾಕೆ ಇದಕ್ಕೆ ಇಷ್ಟು ತಲೆ ಕೆಡಿಸ್ಕೊಳ್ತೀರಾ?"', 'ಎಲ್ರೂ, "ಸದ್ಗುರು, ನೀವ್ಯಾಕೆ ಇದಕ್ಕೆ ಇಷ್ಟು ತಲೆ ಕೆಡಿಸ್ಕೊಳ್ತೀರಾ?" ಅಂತ ಕೇಳ್ತಿದ್ದಾರೆ.', 'The verb of asking moved after the quote, with ಅಂತ.'],
    because: ['ನೀವು ತಲೆ ಕೆಡಿಸ್ಕೊಳ್ಳಲ್ಲ, ಯಾಕಂದ್ರೆ ನೀವು ಕೇಳೋದೇ ಇಲ್ಲ.', 'ನೀವು ಇಷ್ಟು ಕಷ್ಟಪಟ್ಟಿರೋದ್ರಿಂದ, ಒಳ್ಳೆ ಫಲಿತಾಂಶ ಸಿಗ್ತಿದೆ.'],
    you: ['ನೀವು (with ಮಾಡ್ತೀರಿ, ಮಾಡಿ)', 'ನೀನು (ಮಾಡ್ತೀಯ, ಮಾಡು)'],
    short: [['ಆಗಬಹುದು', 'ಆಗ್ಬೋದು'], ['ಮತ್ತೊಂದು', 'ಇನ್ನೊಂದು'], ['ಮಾಡುತ್ತಾರೆ', 'ಮಾಡ್ತಾರೆ'], ['ನಿಮಗೆ ಮಾತ್ರ', 'ನಿಮಗಷ್ಟೇ']],
    fit: [
      ['ನೀವು ನಿಮ್ಮ ಮನಸ್ಸಿನ ಜವಾಬ್ದಾರಿಯನ್ನು ನಿಮ್ಮ ಕೈಗೆ ತೆಗೆದುಕೊಳ್ಳದಿದ್ದರೆ,', 'ಅದು ನಿಮಗೆ ನಿರಂತರವಾಗಿ ತೊಂದರೆಗಳನ್ನು ಕೊಡುತ್ತಲೇ ಇರುತ್ತದೆ.'],
      ['ಮನಸ್ಸಿನ ಲಗಾಮು ನೀವು ಹಿಡಿಯದಿದ್ರೆ,', 'ಅದು ಕಾಟ ಕೊಡ್ತಾನೇ ಇರುತ್ತೆ.'],
    ],
    meaning: ['ಕ್ಷಣ ನೀವು ನಿಮ್ಮೊಂದಿಗೆ ಹೋರಾಡುವುದನ್ನು ನಿಲ್ಲಿಸುತ್ತೀರಿ, ಎಲ್ಲವೂ ಸ್ಥಳಕ್ಕೆ ಬೀಳುತ್ತದೆ.', 'ನಿಮ್ಮ ಜೊತೆ ನೀವೇ ಜಗಳ ಆಡೋದನ್ನ ನಿಲ್ಸಿದ ಕ್ಷಣಾನೇ, ಎಲ್ಲಾ ತಾನಾಗೇ ಸರಿಹೋಗುತ್ತೆ.'],
    talk: [
      ['ನೋಡಿ, ನೀವು ಒಂದು ಹೊಸ ಫೋನ್ ಅನ್ನು ಖರೀದಿಸಿದಾಗ...', 'ನೀವು ಅದರಲ್ಲಿರುವ ಪ್ರತಿಯೊಂದು ವೈಶಿಷ್ಟ್ಯವನ್ನು ತಿಳಿದುಕೊಳ್ಳಲು ಬಯಸುತ್ತೀರಿ.', 'ಆದರೆ ನೀವು ಈ ಮನಸ್ಸನ್ನು ಮೂವತ್ತು ವರ್ಷಗಳಿಂದ ಬಳಸುತ್ತಿದ್ದೀರಿ...', 'ಮತ್ತು ನೀವು ಒಮ್ಮೆಯೂ ಬಳಕೆದಾರರ ಕೈಪಿಡಿಯನ್ನು ತೆರೆದಿಲ್ಲ!'],
      ['ನೋಡಿ, ಹೊಸ ಫೋನ್ ತಗೊಂಡ್ರೆ...', 'ಅದ್ರ ಒಂದೊಂದು ಫೀಚರೂ ಗೊತ್ತಾಗ್ಬೇಕು.', 'ಆದ್ರೆ ಈ ಮನಸ್ಸನ್ನ ಮೂವತ್ತು ವರ್ಷದಿಂದ ಬಳಸ್ತಿದ್ದೀರಿ...', 'ಒಂದ್ಸಲಾನೂ ಅದ್ರ ಮ್ಯಾನ್ಯುಯಲ್ ತೆಗೆದು ನೋಡಿಲ್ಲ!'],
    ],
  },
  Malayalam: {
    pulses: ['ആരാധന ... ദൈവികതയുടെ ... സ്ത്രീരൂപത്തിൽ ... വളരെ പ്രചാരത്തിലായിരുന്നു', 'ദൈവികതയെ ... സ്ത്രീരൂപത്തിൽ ... ആരാധിക്കുന്നത് ... വളരെ സാധാരണമായിരുന്നു'],
    spoken: [['നിങ്ങൾക്ക് അറിയാമോ', 'അറിയാമോ'], ['പറയുകയാണെങ്കിൽ', 'പറഞ്ഞാൽ'], ['അതിനാൽ', 'അതുകൊണ്ട്']],
    drop: ['ഞാൻ അവിടേക്ക് പോയിരുന്നു. ഞാൻ അതിനെ കണ്ടിരുന്നു.', 'അവിടെ പോയി. അത് കണ്ടു.'],
    quote: ['എല്ലാവരും ചോദിക്കുന്നു, "സദ്ഗുരു, അങ്ങ് എന്തിനാണ് ഇതിനായി ഇത്ര തല പുണ്ണാക്കുന്നത്?"', 'എല്ലാവരും, "സദ്ഗുരു, അങ്ങ് എന്തിനാണ് ഇതിനായി ഇത്ര തല പുണ്ണാക്കുന്നത്?" എന്ന് ചോദിക്കുന്നു.', 'The verb of asking moved after the quote, with എന്ന്.'],
    because: ['നിങ്ങൾ അത് കാര്യമാക്കില്ല, കാരണം നിങ്ങൾ കേൾക്കില്ല.', 'നിങ്ങൾ ഇത്രയും കഷ്ടപ്പെട്ടതുകൊണ്ട്, നല്ല ഫലം കിട്ടുന്നു.'],
    you: ['നിങ്ങൾ (with ചെയ്യൂ)', 'നീ (ചെയ്യ്)'],
    short: [['സംഭവിക്കുകയാണെങ്കിൽ', 'സംഭവിച്ചാൽ'], ['മറ്റൊരു', 'വേറൊരു'], ['ചെയ്യുവാൻ സാധിക്കും', 'ചെയ്യാം'], ['നിങ്ങൾക്ക് മാത്രമേ', 'നിങ്ങൾക്കേ']],
    fit: [
      ['നിങ്ങൾ നിങ്ങളുടെ മനസ്സിന്റെ നിയന്ത്രണം ഏറ്റെടുക്കുന്നില്ലെങ്കിൽ,', 'അത് നിങ്ങൾക്ക് തുടർച്ചയായി പ്രശ്നങ്ങൾ ഉണ്ടാക്കിക്കൊണ്ടേയിരിക്കും.'],
      ['മനസ്സിന്റെ കടിഞ്ഞാൺ കയ്യിലെടുത്തില്ലെങ്കിൽ,', 'അത് നിങ്ങളെ അലട്ടിക്കൊണ്ടിരിക്കും.'],
    ],
    meaning: ['നിമിഷം നിങ്ങൾ നിങ്ങളോട് പോരാടുന്നത് നിർത്തുന്നു, എല്ലാം സ്ഥലത്തേക്ക് വീഴുന്നു.', 'നിങ്ങൾ നിങ്ങളോടുതന്നെയുള്ള വഴക്ക് നിർത്തുന്ന ആ നിമിഷം, എല്ലാം തനിയെ ശരിയാകും.'],
    talk: [
      ['നോക്കൂ, നിങ്ങൾ ഒരു പുതിയ ഫോൺ വാങ്ങുമ്പോൾ...', 'നിങ്ങൾ അതിലുള്ള ഓരോ സവിശേഷതയും അറിയുവാൻ ആഗ്രഹിക്കുന്നു.', 'എന്നാൽ നിങ്ങൾ ഈ മനസ്സിനെ മുപ്പത് വർഷങ്ങളായി ഉപയോഗിച്ചുകൊണ്ടിരിക്കുന്നു...', 'കൂടാതെ നിങ്ങൾ ഒരിക്കൽ പോലും ഉപയോക്തൃ സഹായി തുറന്നിട്ടില്ല!'],
      ['നോക്കൂ, പുതിയൊരു ഫോൺ വാങ്ങിയാൽ...', 'അതിലെ ഓരോ ഫീച്ചറും നിങ്ങൾക്കറിയണം.', 'പക്ഷേ ഈ മനസ്സ് മുപ്പതു കൊല്ലമായി ഉപയോഗിക്കുന്നുണ്ട്...', 'ഒരിക്കൽപ്പോലും മാനുവൽ തുറന്നുനോക്കിയിട്ടില്ല!'],
    ],
  },
  Marathi: {
    pulses: ['ची पूजा ... दिव्यत्वाची ... स्त्री रूपात ... खूप प्रचलित होती', 'दिव्यत्वाची ... स्त्री रूपात ... पूजा करणं ... खूप रूढ होतं'],
    spoken: [['तुम्हाला माहीत आहे का', 'माहीत आहे का'], ['जर तुम्हाला माहीत नसेल', 'माहीत नसेल तर'], ['असे विचारतात', 'असं विचारतात']],
    drop: ['मी तिथे गेलो होतो. मी ते पाहिले होते.', 'तिथे गेलो. ते पाहिलं.'],
    quote: ['सगळे विचारतायत, "सद्गुरू, तुम्ही यावर एवढं डोकं का फोडताय?"', 'सगळे, "सद्गुरू, तुम्ही यावर एवढं डोकं का फोडताय?" असं विचारतायत.', 'The verb of asking moved after the quote, with असं.'],
    because: ['तुम्हाला काही फरक पडणार नाही, कारण तुम्ही ऐकणारच नाही.', 'तुम्ही एवढी मेहनत केलीय, म्हणून चांगले परिणाम मिळतायत.'],
    you: ['तुम्ही (with करता, करा)', 'तू (करतोस, कर)'],
    short: [['असे होऊ शकते की', 'कदाचित'], ['आणखी एक', 'अजून एक'], ['करत आहेत', 'करतायत'], ['फक्त तुमच्यासाठी', 'तुमच्यासाठीच']],
    fit: [
      ['जर तुम्ही तुमच्या मनाची जबाबदारी स्वतःच्या हातात घेतली नाही,', 'तर ते तुमच्यासाठी सतत अडचणी निर्माण करत राहील.'],
      ['मनाचा लगाम हातात घेतला नाही,', 'तर ते तुम्हाला छळत राहील.'],
    ],
    meaning: ['क्षण जेव्हा तुम्ही तुमच्या स्वतःसोबत लढणे थांबवता, सर्व काही जागेत पडते.', 'ज्या क्षणी तुम्ही स्वतःशी भांडणं थांबवता, सगळं आपोआप जागेवर येतं.'],
    talk: [
      ['पहा, जेव्हा तुम्ही एक नवीन फोन खरेदी करता...', 'तुम्हाला त्यामधील प्रत्येक वैशिष्ट्य जाणून घ्यायचे असते.', 'परंतु तुम्ही हे मन तीस वर्षांपासून वापरत आहात...', 'आणि तुम्ही एकदाही वापरकर्ता पुस्तिका उघडली नाही!'],
      ['बघा, नवा फोन घेतला की...', 'त्यातलं एक-एक फीचर माहीत हवं असतं.', 'पण हे मन तुम्ही तीस वर्षं वापरताय...', 'आणि एकदाही त्याचं मॅन्युअल उघडलं नाहीत!'],
    ],
  },
  Nepali: {
    pulses: ['को पूजा ... दिव्यताको ... स्त्री रूपमा ... धेरै प्रचलित थियो', 'दिव्यतालाई ... स्त्री रूपमा ... पुज्ने चलन ... एकदमै धेरै थियो'],
    spoken: [['के तपाईंलाई थाहा छ', 'थाहा छ'], ['यदि तपाईंलाई थाहा छैन भने', 'थाहा छैन भने'], ['यस प्रकारले', 'यसरी']],
    drop: ['म त्यहाँ गएको थिएँ। मैले त्यो देखेको थिएँ।', 'त्यहाँ गएँ। त्यो देखेँ।'],
    quote: ['सबैजना सोधिरहेका छन्, "सद्गुरु, तपाईं यसमा किन यति टाउको दुखाउनुहुन्छ?"', 'सबैजना, "सद्गुरु, तपाईं यसमा किन यति टाउको दुखाउनुहुन्छ?" भनेर सोध्दैछन्।', 'The verb of asking moved after the quote, with भनेर.'],
    because: ['तपाईंलाई केही फरक पर्दैन, किनभने तपाईं सुन्नुहुन्न।', 'तपाईंले यति मेहनत गर्नुभएकोले, राम्रो नतिजा आइरहेको छ।'],
    you: ['तपाईं (with गर्नुहुन्छ, गर्नुहोस्)', 'तिमी (गर्छौ, गर) or तँ'],
    short: [['यस्तो हुन सक्छ कि', 'सायद'], ['अर्को एउटा', 'अर्को'], ['गरिरहेका छन्', 'गर्दैछन्'], ['तपाईंको लागि मात्र', 'तपाईंलाई मात्रै']],
    only: 'a separate word, मात्रै',
    fit: [
      ['यदि तपाईंले आफ्नो मनको जिम्मेवारी आफ्नै हातमा लिनुभएन भने,', 'त्यसले तपाईंका लागि निरन्तर समस्या सिर्जना गरिरहनेछ।'],
      ['मनको लगाम हातमा लिनुभएन भने,', 'यसले दुःख दिइरहन्छ।'],
    ],
    meaning: ['क्षण जब तपाईं आफूसँग लड्न बन्द गर्नुहुन्छ, सबै कुरा ठाउँमा खस्छ।', 'जुन क्षण तपाईं आफैंसँग लड्न छोड्नुहुन्छ, सबै कुरा आफैं मिल्छ।'],
    talk: [
      ['हेर्नुहोस्, जब तपाईं एउटा नयाँ फोन खरिद गर्नुहुन्छ...', 'तपाईं त्यसमा भएको प्रत्येक विशेषता जान्न चाहनुहुन्छ।', 'तर तपाईंले यो मन तीस वर्षदेखि प्रयोग गरिरहनुभएको छ...', 'र तपाईंले एक पटक पनि प्रयोगकर्ता पुस्तिका खोल्नुभएको छैन!'],
      ['हेर्नुस्, नयाँ फोन किन्नुभयो भने...', 'त्यसको एक-एक फिचर जान्न खोज्नुहुन्छ।', 'तर यो मन तीस वर्षदेखि चलाउँदै हुनुहुन्छ...', 'अनि एकचोटि पनि म्यानुअल खोल्नुभएको छैन!'],
    ],
  },
  Odia: {
    pulses: ['ର ପୂଜା ... ଦିବ୍ୟତାର ... ନାରୀ ରୂପରେ ... ବହୁତ ପ୍ରଚଳିତ ଥିଲା', 'ଦିବ୍ୟତାକୁ ... ନାରୀ ରୂପରେ ... ପୂଜା କରିବାଟା ... ବହୁତ ସାଧାରଣ କଥା ଥିଲା'],
    spoken: [['ଆପଣ ଜାଣନ୍ତି କି', 'ଜାଣନ୍ତି କି'], ['ଯଦି ଆପଣଙ୍କୁ ଜଣା ନାହିଁ', 'ଜଣା ନଥିଲେ'], ['ଏହି ପ୍ରକାରେ', 'ଏମିତି']],
    drop: ['ମୁଁ ସେଠାକୁ ଯାଇଥିଲି। ମୁଁ ତାହା ଦେଖିଥିଲି।', 'ସେଠିକି ଗଲି। ସେଇଟା ଦେଖିଲି।'],
    quote: ['ସମସ୍ତେ ପଚାରୁଛନ୍ତି, "ସଦ୍‌ଗୁରୁ, ଆପଣ ଏଥିରେ କାହିଁକି ଏତେ ମୁଣ୍ଡ ଖଟାଉଛନ୍ତି?"', 'ସମସ୍ତେ, "ସଦ୍‌ଗୁରୁ, ଆପଣ ଏଥିରେ କାହିଁକି ଏତେ ମୁଣ୍ଡ ଖଟାଉଛନ୍ତି?" ବୋଲି ପଚାରୁଛନ୍ତି।', 'The verb of asking moved after the quote, with ବୋଲି.'],
    because: ['ଆପଣଙ୍କର କିଛି ଯାଏ ଆସେନି, କାରଣ ଆପଣ ଶୁଣିବେ ହିଁ ନାହିଁ।', 'ଆପଣ ଏତେ ପରିଶ୍ରମ କରିଛନ୍ତି ବୋଲି, ଭଲ ଫଳ ମିଳୁଛି।'],
    you: ['ଆପଣ (with କରନ୍ତି, କରନ୍ତୁ)', 'ତୁମେ (କର) or ତୁ'],
    short: [['ଏମିତି ହୋଇପାରେ ଯେ', 'ବୋଧେ'], ['ଆଉ ଏକ', 'ଆଉ ଗୋଟେ'], ['କରିପାରିବେ ନାହିଁ', 'କରିପାରିବେନି'], ['କେବଳ ଆପଣଙ୍କ ପାଇଁ', 'ଖାଲି ଆପଣଙ୍କ ପାଇଁ']],
    only: 'a separate word, ଖାଲି',
    fit: [
      ['ଯଦି ଆପଣ ନିଜ ମନର ଦାୟିତ୍ୱ ନିଜ ହାତକୁ ନିଅନ୍ତି ନାହିଁ,', 'ତେବେ ତାହା ଆପଣଙ୍କ ପାଇଁ ନିରନ୍ତର ସମସ୍ୟା ସୃଷ୍ଟି କରି ଚାଲିବ।'],
      ['ମନର ଲଗାମ ହାତକୁ ନ ନେଲେ,', 'ସେ ଆପଣଙ୍କୁ ହଇରାଣ କରୁଥିବ।'],
    ],
    meaning: ['ମୁହୂର୍ତ୍ତ ଯେତେବେଳେ ଆପଣ ନିଜ ସହିତ ଲଢ଼ିବା ବନ୍ଦ କରନ୍ତି, ସବୁକିଛି ସ୍ଥାନରେ ପଡ଼ିଯାଏ।', 'ଯେଉଁ ମୁହୂର୍ତ୍ତରେ ଆପଣ ନିଜ ସହ ଲଢ଼ିବା ଛାଡ଼ିଦିଅନ୍ତି, ସବୁ ଆପେ ଆପେ ଠିକ୍ ହୋଇଯାଏ।'],
    talk: [
      ['ଦେଖନ୍ତୁ, ଯେତେବେଳେ ଆପଣ ଗୋଟିଏ ନୂତନ ଫୋନ୍ କ୍ରୟ କରନ୍ତି...', 'ଆପଣ ସେଥିରେ ଥିବା ପ୍ରତ୍ୟେକ ବୈଶିଷ୍ଟ୍ୟ ଜାଣିବାକୁ ଚାହାନ୍ତି।', 'କିନ୍ତୁ ଆପଣ ଏହି ମନକୁ ତିରିଶ ବର୍ଷ ଧରି ବ୍ୟବହାର କରୁଛନ୍ତି...', 'ଏବଂ ଆପଣ ଥରେ ମଧ୍ୟ ବ୍ୟବହାରକାରୀ ପୁସ୍ତିକା ଖୋଲିନାହାନ୍ତି!'],
      ['ଦେଖନ୍ତୁ, ନୂଆ ଫୋନ୍‌ଟେ କିଣିଲେ...', "ତା'ର ସବୁ ଫିଚର୍ ଜାଣିବାକୁ ଚାହାନ୍ତି।", 'କିନ୍ତୁ ଏଇ ମନକୁ ତିରିଶ ବର୍ଷ ହେଲା ଚଳାଉଛନ୍ତି...', "ଥରେ ବି ତା'ର ମାନୁଆଲ୍ ଖୋଲି ଦେଖିନାହାନ୍ତି!"],
    ],
  },
  Punjabi: {
    pulses: ["ਦੀ ਪੂਜਾ ... ਦਿਵਯਤਾ ਦੀ ... ਇਸਤਰੀ ਰੂਪ ਵਿੱਚ ... ਬਹੁਤ ਪ੍ਰਚਲਿਤ ਸੀ", "ਦਿਵਯਤਾ ਨੂੰ ... ਇਸਤਰੀ ਰੂਪ 'ਚ ... ਪੂਜਣ ਦਾ ਰਿਵਾਜ ... ਬਹੁਤ ਸੀ"],
    spoken: [['ਕੀ ਤੁਸੀਂ ਜਾਣਦੇ ਹੋ', 'ਪਤਾ ਏ'], ['ਜੇ ਤੁਹਾਨੂੰ ਪਤਾ ਨਹੀਂ ਹੈ', 'ਪਤਾ ਨਾ ਹੋਵੇ ਤਾਂ'], ['ਪੁੱਛਦੇ ਹਨ', 'ਪੁੱਛਦੇ ਨੇ']],
    drop: ['ਮੈਂ ਉੱਥੇ ਗਿਆ ਸੀ। ਮੈਂ ਉਹ ਦੇਖਿਆ ਸੀ।', 'ਉੱਥੇ ਗਿਆ। ਉਹ ਦੇਖਿਆ।'],
    quote: ["ਸਾਰੇ, \"ਸਦਗੁਰੂ, ਤੁਸੀਂ ਇਹਦੇ 'ਚ ਐਨਾ ਸਿਰ ਕਿਉਂ ਖਪਾ ਰਹੇ ਹੋ?\" ਅਜਿਹਾ ਪੁੱਛ ਰਹੇ ਨੇ।", "ਸਾਰੇ ਪੁੱਛ ਰਹੇ ਨੇ, \"ਸਦਗੁਰੂ, ਤੁਸੀਂ ਇਹਦੇ 'ਚ ਐਨਾ ਸਿਰ ਕਿਉਂ ਖਪਾ ਰਹੇ ਹੋ?\"", 'Spoken Punjabi says the verb of asking first, then the quote.'],
    because: ['ਤੁਹਾਨੂੰ ਕੋਈ ਫ਼ਰਕ ਨਹੀਂ ਪੈਣਾ, ਕਿਉਂਕਿ ਤੁਸੀਂ ਸੁਣਨਾ ਹੀ ਨਹੀਂ।', 'ਤੁਸੀਂ ਐਨੀ ਮਿਹਨਤ ਕੀਤੀ ਏ, ਇਸੇ ਲਈ ਚੰਗੇ ਨਤੀਜੇ ਮਿਲ ਰਹੇ ਨੇ।'],
    you: ['ਤੁਸੀਂ (with ਕਰਦੇ ਹੋ, ਕਰੋ)', 'ਤੂੰ (ਕਰਦਾ ਏਂ, ਕਰ)'],
    short: [['ਹੋ ਸਕਦਾ ਹੈ ਕਿ', 'ਸ਼ਾਇਦ'], ['ਇਸ ਵਿੱਚ', "ਇਹਦੇ 'ਚ"], ['ਕਰਦੇ ਹਨ', 'ਕਰਦੇ ਨੇ'], ['ਸਿਰਫ਼ ਤੁਹਾਡੇ ਲਈ', 'ਤੁਹਾਡੇ ਲਈ ਹੀ']],
    only: 'a particle',
    fit: [
      ['ਜੇ ਤੁਸੀਂ ਆਪਣੇ ਮਨ ਦੀ ਜ਼ਿੰਮੇਵਾਰੀ ਆਪਣੇ ਹੱਥਾਂ ਵਿੱਚ ਨਹੀਂ ਲੈਂਦੇ ਹੋ,', 'ਤਾਂ ਇਹ ਤੁਹਾਡੇ ਲਈ ਲਗਾਤਾਰ ਮੁਸ਼ਕਲਾਂ ਪੈਦਾ ਕਰਦਾ ਰਹੇਗਾ।'],
      ["ਜੇ ਮਨ ਦੀ ਲਗਾਮ ਆਪਣੇ ਹੱਥ 'ਚ ਨਾ ਲਓ,", 'ਤਾਂ ਇਹ ਤੁਹਾਨੂੰ ਤੰਗ ਕਰਦਾ ਰਹੇਗਾ।'],
    ],
    meaning: ['ਪਲ ਜਦੋਂ ਤੁਸੀਂ ਆਪਣੇ ਆਪ ਨਾਲ ਲੜਨਾ ਬੰਦ ਕਰਦੇ ਹੋ, ਸਭ ਕੁਝ ਜਗ੍ਹਾ ਵਿੱਚ ਡਿੱਗ ਜਾਂਦਾ ਹੈ।', 'ਜਿਸ ਪਲ ਤੁਸੀਂ ਆਪਣੇ ਆਪ ਨਾਲ ਲੜਨਾ ਛੱਡ ਦਿੰਦੇ ਹੋ, ਸਭ ਕੁਝ ਆਪੇ ਠੀਕ ਹੋ ਜਾਂਦਾ ਏ।'],
    talk: [
      ['ਦੇਖੋ, ਜਦੋਂ ਤੁਸੀਂ ਇੱਕ ਨਵਾਂ ਫ਼ੋਨ ਖਰੀਦਦੇ ਹੋ...', 'ਤੁਸੀਂ ਉਸ ਵਿੱਚ ਮੌਜੂਦ ਹਰੇਕ ਵਿਸ਼ੇਸ਼ਤਾ ਨੂੰ ਜਾਣਨਾ ਚਾਹੁੰਦੇ ਹੋ।', 'ਪਰੰਤੂ ਤੁਸੀਂ ਇਸ ਮਨ ਦੀ ਵਰਤੋਂ ਤੀਹ ਸਾਲਾਂ ਤੋਂ ਕਰ ਰਹੇ ਹੋ...', 'ਅਤੇ ਤੁਸੀਂ ਇੱਕ ਵਾਰ ਵੀ ਵਰਤੋਂਕਾਰ ਪੁਸਤਿਕਾ ਨਹੀਂ ਖੋਲ੍ਹੀ!'],
      ['ਦੇਖੋ, ਨਵਾਂ ਫ਼ੋਨ ਲੈਂਦੇ ਹੋ ਨਾ...', 'ਤਾਂ ਉਹਦਾ ਇੱਕ-ਇੱਕ ਫ਼ੀਚਰ ਜਾਣਨਾ ਚਾਹੁੰਦੇ ਹੋ।', 'ਪਰ ਇਸ ਮਨ ਨੂੰ ਤੀਹ ਸਾਲਾਂ ਤੋਂ ਚਲਾ ਰਹੇ ਹੋ...', 'ਤੇ ਇੱਕ ਵਾਰ ਵੀ ਇਹਦਾ ਮੈਨੂਅਲ ਨਹੀਂ ਖੋਲ੍ਹਿਆ!'],
    ],
  },
  Tamil: {
    pulses: ['வழிபாடு ... தெய்வீகத்தின் ... பெண் வடிவில் ... மிகவும் பரவலாக இருந்தது', 'தெய்வீகத்த ... பெண் வடிவத்துல ... வழிபடுறது ... ரொம்பப் பரவலா இருந்துச்சு'],
    spoken: [['உங்களுக்குத் தெரியுமா', 'தெரியுமா'], ['தெரியவில்லை என்றால்', 'தெரியலன்னா'], ['என்று கேட்கிறார்கள்', 'ன்னு கேக்குறாங்க']],
    drop: ['நான் அங்கே சென்றேன். நான் அதைப் பார்த்தேன்.', 'அங்க போனேன். அதப் பார்த்தேன்.'],
    quote: ['எல்லாரும் கேக்குறாங்க, "சத்குரு, நீங்க ஏன் இதுக்காக இவ்வளவு மண்டைய ஒடச்சுக்கிறீங்க?"', 'எல்லாரும், "சத்குரு, நீங்க ஏன் இதுக்காக இவ்வளவு மண்டைய ஒடச்சுக்கிறீங்க?"ன்னு கேக்குறாங்க.', 'The verb of asking moved after the quote, with ன்னு.'],
    because: ['நீங்க கண்டுக்க மாட்டீங்க, ஏன்னா நீங்க கேக்கவே மாட்டீங்க.', 'நீங்க இவ்வளவு உழைச்சிருக்கிறதால, நல்ல பலன் கிடைக்குது.'],
    you: ['நீங்க (with செய்றீங்க, செய்யுங்க)', 'நீ (செய்ற, செய்)'],
    short: [['தெரியவில்லை', 'தெரியல'], ['இன்னும் ஒரு', 'இன்னொரு'], ['செய்கிறார்கள்', 'செய்றாங்க'], ['உங்களுக்கு மட்டுமே', 'உங்களுக்கு மட்டும்தான்']],
    only: 'a separate word, மட்டும்தான்',
    fit: [
      ['உங்கள் மனதின் பொறுப்பை நீங்கள் உங்கள் கையில் எடுத்துக்கொள்ளவில்லை என்றால்,', 'அது உங்களுக்குத் தொடர்ந்து பிரச்சனைகளை உருவாக்கிக்கொண்டே இருக்கும்.'],
      ['மனச உங்க கையில எடுத்துக்கலன்னா,', 'அது படுத்திக்கிட்டே இருக்கும்.'],
    ],
    meaning: ['தருணம் நீங்கள் உங்களுடன் சண்டையிடுவதை நிறுத்துகிறீர்கள், எல்லாம் இடத்தில் விழுகிறது.', 'உங்களோட நீங்களே சண்ட போடுறத நிறுத்துற அந்த நிமிஷமே, எல்லாம் தானா சரியாயிடும்.'],
    talk: [
      ['பாருங்கள், நீங்கள் ஒரு புதிய தொலைபேசியை வாங்கும்போது...', 'அதில் உள்ள ஒவ்வொரு அம்சத்தையும் நீங்கள் அறிந்துகொள்ள விரும்புகிறீர்கள்.', 'ஆனால் நீங்கள் இந்த மனதை முப்பது ஆண்டுகளாகப் பயன்படுத்தி வருகிறீர்கள்...', 'மேலும் நீங்கள் ஒருமுறை கூட பயனர் கையேட்டைத் திறக்கவில்லை!'],
      ['பாருங்க, புது ஃபோன் வாங்கினா...', 'அதுல ஒவ்வொரு ஃபீச்சரும் தெரியணும்.', 'ஆனா இந்த மனச முப்பது வருஷமா யூஸ் பண்றீங்க...', 'ஒரு தடவ கூட மேனுவல தொறந்ததில்ல!'],
    ],
  },
  // Telugu, but for fit and meaning, is the team's own, spaces and line break included:
  // it must read exactly as in their prompts, where it is found by these words.
  Telugu: {
    pulses: ['యొక్క ఆరాధన ... దైవాన్ని ... స్త్రీ రూపంలో ... విపరీతంగా ఉండేది', 'దైవాన్ని ... స్త్రీ రూపంలో ... ఆరాధించడం అనేది ... విపరీతంగా ఉండేది'],
    spoken: [['మీకు తెలుసా ', 'తెలుసా'], ['తెలియకపోతే  ', 'తెలీకపోతే'], ['అని అడుగుతారు', 'అనడుగుతారు']],
    drop: ['నేను అక్కడికి వెళ్ళాను. నేను అది చూశాను.', 'అక్కడికి వెళ్ళా. అది చూశా.'],
    quote: ['ప్రతీ ఒక్కరూ అడుగుతున్నారు, "సద్గురు మీరెందుకు దీనిపై మీ తల బద్దలు కొట్టుకుంటున్నారు?"', 'ప్రతీ ఒక్కరూ, "సద్గురు మీరెందుకు దీనిపై మీ తల బద్దలు కొట్టుకుంటున్నారు?" అని అడుగుతున్నారు.', 'The verb of asking moved after the quote.'],
    because: ['మీరు పట్టించుకోరు, ఎందుకంటే ఇప్పుడది వినపడదు.', 'మీరు ఎంతో కృషి చేశారు కాబట్టి, మీకు మంచి ఫలితాలు వస్తున్నాయి.'],
    you: ['మీరు (with\n   చేస్తారు, చేయండి)', 'నువ్వు (చేస్తావు, చెయ్యి)'],
    short: [['తెలియదు', 'తెలీదు'], ['జరగవచ్చు', 'జరగొచ్చు'], ['మరొక', 'మరో'], ['వ్యక్తులకు మాత్రమే', 'వ్యక్తులకే']],
    fit: [
      ['మీరు మీ మనసు బాధ్యతను మీ చేతుల్లోకి తీసుకోకపోతే,', 'అది మీకు నిరంతరం సమస్యలను సృష్టిస్తూనే ఉంటుంది.'],
      ['మనసు పగ్గాలు మీరు పట్టుకోకపోతే,', 'అది మిమ్మల్ని వేధిస్తూనే ఉంటుంది.'],
    ],
    meaning: ['క్షణం మీరు మీతో పోరాడటం ఆపుతారు, ప్రతిదీ స్థలంలోకి పడిపోతుంది.', 'మీతో మీరు పోట్లాడుకోవడం ఆపిన క్షణమే, అన్నీ వాటంతటవే సర్దుకుంటాయి.'],
    talk: [
      ['చూడండి, మీరు ఒక కొత్త ఫోన్‌ను కొనుగోలు చేసినప్పుడు...', 'మీరు అందులో ఉన్న ప్రతి ప్రత్యేకతను తెలుసుకోవాలని కోరుకుంటారు.', 'కానీ మీరు ఈ మనసును ముప్పై సంవత్సరాలుగా ఉపయోగిస్తున్నారు...', 'మరియు మీరు ఒక్కసారి కూడా వినియోగదారు మార్గదర్శినిని తెరవలేదు!'],
      ['చూడండి, కొత్త ఫోన్ కొంటే...', 'అందులో ప్రతి ఫీచరూ తెలియాలి మీకు.', 'కానీ ఈ మనసుని ముప్పై ఏళ్ళుగా వాడుతున్నారు...', 'ఒక్కసారి కూడా మాన్యువల్ తెరిచి చూడలేదు!'],
    ],
  },
};

/** Dub languages whose examples can go into the prompts. */
export const STEP_EXAMPLE_LANGUAGES = Object.keys(STEP_EXAMPLES);

const indented = (lines, by) => lines.map((line) => `${by}${line}`).join('\n');
const heading = (language) => `${language} example (for reference only):`;

/** The note near the top of each prompt that says what its examples are for. */
const noteBlock = (language) =>
  language === 'Telugu'
    ? `A NOTE ON THE TELUGU EXAMPLES
This prompt was first written for Telugu. A few Telugu examples are kept below,
marked "Telugu example". They are given ONLY for reference: they show how a rule
was applied in Telugu. Do not copy Telugu words or Telugu grammar. Apply the same
idea the way it works naturally in TARGET LANGUAGE. Your reply must contain no
Telugu (unless TARGET LANGUAGE is Telugu).`
    : `A NOTE ON THE EXAMPLES
A few examples are kept below, marked "${language} example". They are given ONLY for
reference: they show how a rule sounds in spoken ${language}. Learn the rule from
them; never copy their words into the script unless the English says the same.`;

const quoteLines = (language, { quote }) => [heading(language), `Original:  ${quote[0]}`, `Optimized: ${quote[1]}`, `(${quote[2]})`];
const becauseLines = (language, { because }) => [heading(language), `WAY 1: ${because[0]}`, `WAY 2: ${because[1]}`];

const timed = (source) => source.map((part) => `[${part.seconds.toFixed(2)}s][${part.gap.toFixed(2)}s] ${part.text}`).join(' | ');
const counted = (parts) => parts.map((part) => lineSyllables(part)).join(' | ');
const fitLines = (language, { fit }) => [
  `${language} example of a line that fits (for reference only; | is the gap between two segments):`,
  `English: ${timed(FIT_SOURCE)}`,
  `Too long (${counted(fit[0])} syllables): ${fit[0].join(' | ')}`,
  `Fits (${counted(fit[1])} syllables): ${fit[1].join(' | ')}`,
  '(Nothing he said is lost: a lighter way to say it, not a shorter thought. Each',
  'segment fits by itself, and neither is so short that the voice goes quiet.)',
];
const meaningLines = (language, { meaning }) => [
  `${language} example of saying what he means (for reference only):`,
  `English: ${MEANING_SOURCE}`,
  `Word by word: ${meaning[0]}`,
  `What he means: ${meaning[1]}`,
  '("The moment" is the instant it happens, and "falls into place" is one phrase:',
  'things come right by themselves. Nothing falls.)',
];

const talkLines = (language, { talk }) => [
  `${language} example of a talk said the way people speak (for reference only; | is the gap between two segments):`,
  `English: ${timed(TALK_SOURCE)}`,
  `Like a book (${counted(talk[0])} syllables): ${talk[0].join(' | ')}`,
  `As people say it (${counted(talk[1])} syllables): ${talk[1].join(' | ')}`,
  '(Same thought, same order, still respectful, no slang. "You" goes where the verb or',
  'the context already shows it, and words people say in English stay in English.)',
];
/** Written words and what is said instead: every dub language has a list. */
const wordLines = (language) => [`Written ${language} words, and what people say instead (Sadhguru's own terms stay):`, `${bookishLine(language)}.`];

/** Every example as it stands in the prompts, in one language. */
const BLOCKS = [
  noteBlock,
  (language, { pulses }) =>
    indented(
      [
        heading(language),
        'English pulses: the worship of the ... divine ... in the feminine form ... was hugely prevalent',
        `Wrong (pulse by pulse, broken): ${pulses[0]}`,
        `Right (whole thought, then poured into the pulses): ${pulses[1]}`,
        '(In the right version each pulse holds a natural phrase, and the verb has moved',
        `to the end, as ${language} needs.)`,
      ],
      '  '
    ),
  (language, { spoken }) => indented([heading(language), ...spoken.map(([written, said]) => `Written: ${written} ->  Tuned for dubbing: ${said}`)], '   '),
  (language, { drop }) => [heading(language), `Written: ${drop[0]}`, `Spoken:  ${drop[1]}   (pronoun dropped; shorter spoken endings)`].join('\n'),
  (language, example) => indented(quoteLines(language, example), '   '),
  (language, example) => quoteLines(language, example).join('\n'),
  (language, example) => indented(becauseLines(language, example), '   '),
  (language, example) => becauseLines(language, example).join('\n'),
  (language, { you }) => `   ${heading(language)} Sadhguru's "you" is always ${you[0]}; never ${you[1]}.`,
  (language, { short, only = 'an ending' }) =>
    `${language} example (for reference only - spoken short forms):\n${short.map(([written, said]) => `${written} -> ${said}`).join(';  ')} ("only" as ${only})`,
  (language, example) => fitLines(language, example).join('\n'),
  (language, example) => meaningLines(language, example).join('\n'),
  (language, example) => indented(meaningLines(language, example), '   '),
  (language, example) => talkLines(language, example).join('\n'),
  (language) => wordLines(language).join('\n'),
];

const nameOf = (targetLanguage) => {
  const language = String(targetLanguage ?? '').trim();
  return Object.hasOwn(STEP_EXAMPLES, language) ? language : '';
};

/**
 * An example as it is sent: Hindi without its nuktas (hindiWriting.js). Its
 * "वह" stays, as it stands only in the written forms shown as what not to say.
 * The list above keeps the nuktas, so prompts saved with them are still found.
 */
const asSent = (language, text) => (language === 'Hindi' ? withoutNukta(text) : text);

/**
 * The prompt with its examples in `targetLanguage`. An example is swapped only
 * where it stands word for word as the app wrote it (in Telugu or any other
 * dub language), so one the user edited in their own prompts stays theirs. A
 * language without examples gets the prompt as it is.
 */
export const withExamples = (prompt, targetLanguage) => {
  const language = nameOf(targetLanguage);
  if (!language) return prompt;
  let out = prompt;
  for (const block of BLOCKS) {
    const wanted = asSent(language, block(language, STEP_EXAMPLES[language]));
    for (const other of STEP_EXAMPLE_LANGUAGES) {
      const first = block(other, STEP_EXAMPLES[other]);
      for (const was of new Set([first, asSent(other, first)])) {
        if (was !== wanted) out = out.replaceAll(was, () => wanted);
      }
    }
  }
  return out;
};

/** Where the new examples go in the team's prompts: straight before these words. */
const NEW_EXAMPLES = {
  step1: [
    { before: '\n5. Thought flow between sentences.', text: (language, example) => indented(meaningLines(language, example), '   ') },
    { before: '\n================================================================================\nFINAL CHECK BEFORE YOU ANSWER', text: (language, example) => [...fitLines(language, example), '', ...talkLines(language, example)].join('\n') },
  ],
  step2: [
    { before: '\nRules:\n- This is not a grammar check.', text: (language, example) => meaningLines(language, example).join('\n') },
    { before: '\nPART B - THE METHOD FOR HEAVY WORDS', text: (language, example) => [...talkLines(language, example), '', ...wordLines(language)].join('\n') },
  ],
  step3: [{ before: '\nWhile shortening:\n', text: (language, example) => fitLines(language, example).join('\n') }],
};

/**
 * One of the team's own prompts (`step1`, `step2`, `step3`) with its examples
 * in `targetLanguage` and the new ones added. The user's
 * own prompts only go through withExamples: nothing is added to those.
 */
export const teamPromptIn = (prompt, step, targetLanguage) => {
  const language = nameOf(targetLanguage);
  if (!language) return prompt;
  let out = withExamples(prompt, language);
  for (const { before, text } of NEW_EXAMPLES[step] || []) {
    out = out.replace(before, () => `\n${asSent(language, text(language, STEP_EXAMPLES[language]))}\n${before}`);
  }
  return out;
};
