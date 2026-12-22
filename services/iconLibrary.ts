/*
 * The Library's icons: Tabler Icons (MIT), written into public/icons/tabler.json
 * by scripts/tabler-icons.mjs, read once when they are first asked for. Found
 * by name, by what they are used for, and by everyday Bangla and Hindi words.
 */

import type { TextIcon } from './iconItem.ts';

export interface LibraryIcon {
  id: string;
  name: string;
  kind: string;
  words: string;
  /** Its lines, the parts of them that are filled, and its filled look ('' where there is none). */
  line: string;
  solid: string;
  filled: string;
}
export type IconLook = 'line' | 'filled';
/** Company marks: kept apart and last, since each company has its own rules for its mark. */
export const BRANDS = 'Brand logos';

/** The file's rows as icons. */
export const iconsFromRows = (rows: unknown): LibraryIcon[] =>
  Array.isArray(rows)
    ? rows
        .filter((r): r is string[] => Array.isArray(r) && r.length >= 7 && r.every((v) => typeof v === 'string'))
        .map(([id, name, kind, words, line, solid, filled]) => ({ id, name, kind, words, line, solid, filled }))
    : [];

let all: LibraryIcon[] | null = null;
let loading: Promise<LibraryIcon[]> | null = null;
/** Every icon, once read; null before. */
export const iconsNow = () => all;
/** Reads the icons (once). A failed read may be tried again. */
export const loadIcons = (): Promise<LibraryIcon[]> => {
  if (all) return Promise.resolve(all);
  loading ??= fetch(new URL('icons/tabler.json', document.baseURI))
    .then(async (r) => {
      if (!r.ok) throw new Error('The icons could not be read.');
      all = iconsFromRows(await r.json());
      return all;
    })
    .catch((err) => {
      loading = null;
      throw err;
    });
  return loading;
};

/** Everyday words, in Bangla, Hindi and as they are typed in English letters, and what the icons call it. */
const SAID: [string, string][] = [
  ['ফোন ফোনে मोबाइल फोन फ़ोन', 'phone'],
  ['চিঠি মেইল ইমেইল चिट्ठी मेल ईमेल chithi', 'mail'],
  ['হৃদয় ভালোবাসা প্রেম दिल हृदय प्यार प्रेम hridoy bhalobasha dil pyar', 'heart'],
  ['জায়গা ঠিকানা মানচিত্র जगह पता नक्शा thikana jayga', 'map'],
  ['বাড়ি ঘর घर मकान bari ghor ghar', 'home'],
  ['সূর্য রোদ सूरज सूर्य धूप surjo suraj', 'sun'],
  ['চাঁদ चाँद चांद chand', 'moon'],
  ['তারা तारा सितारा tara', 'star'],
  ['বই किताब पुस्तक boi kitab', 'book'],
  ['গাছ পেড় पेड़ वृक्ष gach ped', 'tree'],
  ['পাতা पत्ता पत्ती pata', 'leaf'],
  ['ফুল फूल ful phool', 'flower'],
  ['জল পানি पानी जल jol pani', 'droplet'],
  ['আগুন आग agun aag', 'flame'],
  ['বাতাস হাওয়া हवा batas hawa', 'wind'],
  ['বৃষ্টি बारिश brishti barish', 'rain'],
  ['মেঘ बादल megh badal', 'cloud'],
  ['পাহাড় পর্বত पहाड़ पर्वत pahar', 'mountain'],
  ['পৃথিবী বিশ্ব पृथ्वी दुनिया prithibi duniya', 'world'],
  ['ঘড়ি সময় घड़ी समय ghori somoy ghadi samay', 'clock'],
  ['তারিখ ক্যালেন্ডার तारीख कैलेंडर tarikh', 'calendar'],
  ['মানুষ লোক ব্যক্তি आदमी इंसान लोग manush log', 'user'],
  ['পরিবার দল परिवार समूह poribar parivar', 'users'],
  ['শিশু বাচ্চা बच्चा शिशु bachcha shishu', 'baby'],
  ['হাত हाथ hat haath', 'hand'],
  ['চোখ आँख आंख chokh aankh', 'eye'],
  ['কান कान kan kaan', 'ear'],
  ['মস্তিষ্ক মন মাথা दिमाग मन mon dimag', 'brain'],
  ['যোগ ধ্যান योग ध्यान yoga dhyan meditation jog', 'yoga'],
  ['ওম ॐ ওঁ om', 'om'],
  ['প্রার্থনা প্রণাম प्रार्थना नमस्ते pronam namaste', 'pray'],
  ['হাসি খুশি আনন্দ हँसी हंसी खुशी आनंद hasi khushi anondo', 'smile'],
  ['দুঃখ কান্না दुख दुःख रोना dukkho kanna', 'sad'],
  ['গান সঙ্গীত गाना संगीत gan gaana', 'music'],
  ['মাইক माइक', 'microphone'],
  ['ক্যামেরা ছবি कैमरा तस्वीर फोटो chobi tasveer', 'camera'],
  ['ভিডিও वीडियो', 'video'],
  ['ঘণ্টা ঘন্টা घंटी ghonta ghanti', 'bell'],
  ['উপহার तोहफा उपहार upohar tohfa', 'gift'],
  ['টাকা পয়সা রুপি पैसा रुपया taka poisa paisa rupiya', 'rupee'],
  ['দোকান বাজার दुकान बाज़ार dokan dukan bazar', 'shopping'],
  ['গাড়ি गाड़ी कार gari gadi', 'car'],
  ['ট্রেন ट्रेन रेल', 'train'],
  ['বিমান প্লেন विमान हवाई biman', 'plane'],
  ['সাইকেল साइकिल', 'bike'],
  ['তালা ताला tala', 'lock'],
  ['চাবি चाबी chabi', 'key'],
  ['খোঁজ খোঁজা खोज खोजना khonja khoj', 'search'],
  ['তীর तीर teer', 'arrow'],
  ['ঠিক হ্যাঁ টিক सही हाँ thik sahi', 'check'],
  ['ভুল না কাটা गलत नहीं bhul galat', 'x'],
  ['প্রশ্ন सवाल प्रश्न proshno sawal', 'question'],
  ['সাবধান বিপদ सावधान खतरा sabdhan khatra', 'alert'],
  ['আলো বাতি বুদ্ধি रोशनी बत्ती विचार alo bati roshni', 'bulb'],
  ['বিদ্যুৎ बिजली bidyut bijli', 'bolt'],
  ['খাবার খাওয়া খানা खाना भोजन khabar khana', 'food'],
  ['চা কফি चाय कॉफी cha chai', 'coffee'],
  ['ফল আপেল फल सेब fol seb', 'apple'],
  ['ওষুধ डॉक्टर दवा ডাক্তার oshudh dawa', 'medical'],
  ['স্কুল পড়া স্কুলে स्कूल पढ़ाई porashona padhai', 'school'],
  ['মন্দির मंदिर mondir mandir', 'temple'],
  ['ঘুম नींद ghum neend', 'sleep'],
  ['খেলা खेल khela khel', 'sport'],
  ['কুকুর कुत्ता kukur kutta', 'dog'],
  ['বিড়াল बिल्ली biral billi', 'cat'],
  ['মাছ मछली mach machli', 'fish'],
  ['পাখি पक्षी चिड़िया pakhi chidiya', 'feather'],
  ['কথা বলা বার্তা बात संदेश kotha baat', 'message'],
  ['শেয়ার ভাগ शेयर', 'share'],
  ['পছন্দ লাইক पसंद लाइक pochondo pasand', 'thumb'],
];
const SAID_AS = new Map<string, string>();
for (const [words, icon] of SAID) for (const w of words.split(' ')) SAID_AS.set(w.normalize('NFC').toLowerCase(), icon);

const HOLDERS = new Set(['file', 'calendar', 'database', 'clipboard', 'device', 'square', 'circle', 'folder', 'message', 'sticker', 'user', 'zoom', 'building', 'shield', 'cloud', 'browser', 'script', 'shopping', 'credit', 'basket', 'clock', 'eye', 'route']);

/**
 * The icons a search finds, the nearest first: its own name, then names that
 * start with it, then names and uses that hold it. Each word typed must be
 * found; a Bangla or Hindi word is looked up as what the icons call it.
 */
export const findIcons = (icons: LibraryIcon[], query: string, look: IconLook = 'line', kind = ''): LibraryIcon[] => {
  const typed = query.trim().normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
  const pool = icons.filter((i) => (look === 'line' || i.filled) && (!kind || i.kind === kind));
  if (!typed.length) return kind ? pool : [...pool.filter((i) => i.kind !== BRANDS), ...pool.filter((i) => i.kind === BRANDS)];
  const found: { icon: LibraryIcon; score: number }[] = [];
  for (const icon of pool) {
    let score = 0;
    const name = icon.name.toLowerCase();
    const uses = ` ${icon.words} ${icon.kind.toLowerCase()} `;
    const whole = typed.join(' ');
    for (const t of typed) {
      let best = 0;
      for (const w of new Set([t, SAID_AS.get(t) ?? t])) {
        const at = ` ${name}`.indexOf(` ${w}`);
        const s = name === w ? 100 : at === 0 ? 60 : at > 0 ? 40 : uses.includes(` ${w} `) ? 25 : w.length > 2 && name.includes(w) ? 15 : w.length > 2 && uses.includes(` ${w}`) ? 10 : 0;
        best = Math.max(best, s);
      }
      if (!best) {
        score = 0;
        break;
      }
      score += best;
    }
    if (!score) continue;
    // A file, a calendar… with it on is less it than the thing itself.
    if (HOLDERS.has(name.split(' ')[0]) && !typed.some((t) => name.startsWith(t))) score -= 8;
    // A short name is the plain one of its kind ("Phone" before "Phone incoming"); struck-out ones and company marks come after.
    score -= Math.min(12, name.length / 3) + (/ off$/.test(name) ? 12 : 0) + (icon.kind === BRANDS && name !== whole ? 10 : 0);
    found.push({ icon, score });
  }
  return found.sort((a, b) => b.score - a.score || a.icon.name.length - b.icon.name.length || a.icon.id.localeCompare(b.icon.id)).map((f) => f.icon);
};

/** The ones most often put on a video, for the top of the page before anything is typed. */
export const OFTEN = (
  'heart star map-pin phone mail home sun moon leaf plant-2 flower trees droplet flame bolt bulb brain yoga om pray mood-smile user users calendar-event clock bell gift book music ' +
  'microphone camera video player-play message-circle quote check x plus arrow-right arrow-down hand-finger thumb-up share shopping-cart currency-rupee world lock alert-triangle info-circle circle-check confetti trophy target rocket peace cloud eye ear'
).split(' ');

/** The kinds, by name, company marks last, each with how many it has in this look. */
export const iconKinds = (icons: LibraryIcon[], look: IconLook = 'line'): { id: string; count: number }[] => {
  const counts = new Map<string, number>();
  for (const i of icons) if (look === 'line' || i.filled) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  return [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => Number(a.id === BRANDS) - Number(b.id === BRANDS) || a.id.localeCompare(b.id));
};

/** A library icon as it goes on the picture; its lines when it has no filled look. */
export const libraryIcon = (icon: LibraryIcon, look: IconLook = 'line'): TextIcon =>
  look === 'filled' && icon.filled
    ? { id: icon.id, name: icon.name, solid: icon.filled, vw: 24, vh: 24, stroke: 2 }
    : { id: icon.id, name: icon.name, line: icon.line, ...(icon.solid ? { solid: icon.solid } : {}), vw: 24, vh: 24, stroke: 2 };
/** Which look an icon on the picture has. */
export const lookOf = (icon: TextIcon): IconLook => (icon.line ? 'line' : 'filled');
