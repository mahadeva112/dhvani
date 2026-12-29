import { toIsoCode } from './languages.js';

// Each group names one owner. Keep inclusive/exclusive "we" separate even
// when both translate as "our". Gender and number can vary with each noun.
const owners = {
  asm: { my: ['মোৰ'], our: ['আমাৰ'] },
  ben: { my: ['আমার'], our: ['আমাদের'] },
  guj: { my: ['મારો મારી મારા મારું મારાં'], our: ['આપણો આપણી આપણા આપણું આપણાં', 'અમારો અમારી અમારા અમારું અમારાં'] },
  hin: { my: ['मेरा मेरी मेरे'], our: ['हमारा हमारी हमारे'] },
  kan: { my: ['ನನ್ನ'], our: ['ನಮ್ಮ'] },
  mal: { my: ['എന്റെ'], our: ['നമ്മുടെ', 'ഞങ്ങളുടെ'] },
  mar: { my: ['माझा माझी माझे माझं माझ्या'], our: ['आपला आपली आपले आपलं आपल्या', 'आमचा आमची आमचे आमचं आमच्या'] },
  nep: { my: ['मेरो मेरी मेरा'], our: ['हाम्रो हाम्री हाम्रा'] },
  ori: { my: ['ମୋ ମୋର'], our: ['ଆମ ଆମର'] },
  pan: { my: ['ਮੇਰਾ ਮੇਰੀ ਮੇਰੇ ਮੇਰੀਆਂ'], our: ['ਸਾਡਾ ਸਾਡੀ ਸਾਡੇ ਸਾਡੀਆਂ'] },
  tam: { my: ['என் எனது'], our: ['நம் நமது நம்முடைய நம்ம', 'எங்கள் எங்களுடைய எங்க'] },
  tel: { my: ['నా'], our: ['మన', 'మా'] },
};

// No hard pauses, repeated nouns, multi-clause phrases or changes of owner.
function* enumerations(english) {
  const series = /\b(my|our|your|their|his|her|its) +[a-z-]+(?:, *(?:¦ *)?(?:(?:and|or) +)?\1 +[a-z-]+){2,}(?= *[,.;:?!‖]|$)/gi;
  for (const match of english.matchAll(series)) {
    const [list, owner] = match;
    const items = list.toLowerCase().split(/,\s*(?:¦\s*)?(?:(?:and|or)\s+)?/);
    if (new Set(items).size === items.length) yield { list, owner, index: match.index, count: items.length };
  }
}

// Show the writer the spoken grouping without altering the original for review.
export const listHints = (english) => {
  const hints = [];
  for (const { list, owner } of enumerations(english)) {
    hints.push(list.replace(new RegExp(`(, *(?:¦ *)?(?:(?:and|or) +)?)${owner} +`, 'gi'), '$1'));
  }
  return hints.length ? hints : undefined;
};

// Only shorten a one-item-per-cue list if the first owner is repeated.
// Some drafts repeat it only on the last item. Keep every marker verbatim.
// The resulting sentence still goes through the ordinary meaning review.
export const shareListOwner = (english, line, language) => {
  const forms = owners[toIsoCode(language)];
  if (!forms || !line || !english.includes('¦')) return line;
  const marks = (s) => s.replace(/[^¦‖]/g, '');
  if (marks(english) !== marks(line)) return line;
  const parts = line.split(/([¦‖])/);
  for (const { list, owner, index, count } of enumerations(english)) {
    const groups = forms[owner.toLowerCase()];
    if (!groups || marks(list).length !== count - 1) continue;
    const start = 2 * marks(english.slice(0, index)).length;
    const entries = Array.from({ length: count }, (_, i) => {
      const part = parts[start + 2 * i];
      // The first noun can follow an introduction. Later cues must contain
      // only the owner, one noun and punctuation.
      return part.match(i === 0
        ? /(?:^|\s)(\S+)\s+([\p{L}\p{M}'’\u200c\u200d-]+),\s*$/u
        : /^\s*(?:(\S+)\s+)?([\p{L}\p{M}'’\u200c\u200d-]+)\s*[,.;।!?…–—-]?\s*$/u);
    });
    if (!entries.every(Boolean) || new Set(entries.map((e) => e[2].normalize())).size !== count) continue;
    if (!groups.some((group) => entries.every((e) => !e[1] || group.split(' ').includes(e[1])))) continue;
    for (let i = 1; i < count; i++) {
      if (!entries[i][1]) continue;
      const pos = start + 2 * i;
      parts[pos] = parts[pos].replace(/^(\s*)\S+\s+/, '$1');
    }
  }
  return parts.join('');
};
