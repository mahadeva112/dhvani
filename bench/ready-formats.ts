// Ready-made formats bench: each of the six put on a video by the app's own
// putFormat, for every dub language, drawn by the app's own title and caption
// painters in the fonts that come with it. ?shape=tall|square|wide, ?from=0&n=4
// (languages), ?h=picture height.
import { BUNDLED_FONTS, isBundledFont } from '../services/bundledFonts';
import { drawCaption, normalizeCaptionStyle } from '../services/captionStyle';
import { putFormat } from '../services/formats';
import { paintFade } from '../services/formatStore';
import { READY_FORMATS } from '../services/readyFormats';
import { drawTextItem } from '../services/textOverlay';
import { lookMath, svgMatrixValues } from '../services/videoLooks';

const WORDS: Record<string, { title: string; lines: string[] }> = {
  Hindi: { title: "जीवन आपके हाथ में है", lines: ["भीतर शांति हो तो","सब कुछ सुंदर लगता है"] },
  Marathi: { title: "जीवन तुमच्या हातात आहे", lines: ["आत शांतता असेल तर","सगळं सुंदर वाटतं"] },
  Nepali: { title: "जीवन तपाईंको हातमा छ", lines: ["भित्र शान्ति भए","सबै कुरा सुन्दर लाग्छ"] },
  Bengali: { title: "জীবন আপনার হাতে", lines: ["ভেতরে শান্তি থাকলে","সবকিছুই সুন্দর লাগে"] },
  Assamese: { title: "জীৱন আপোনাৰ হাতত", lines: ["ভিতৰত শান্তি থাকিলে","সকলো সুন্দৰ লাগে"] },
  Gujarati: { title: "જીવન તમારા હાથમાં છે", lines: ["અંદર શાંતિ હોય તો","બધું સુંદર લાગે છે"] },
  Punjabi: { title: "ਜੀਵਨ ਤੁਹਾਡੇ ਹੱਥ ਵਿੱਚ ਹੈ", lines: ["ਅੰਦਰ ਸ਼ਾਂਤੀ ਹੋਵੇ ਤਾਂ","ਸਭ ਕੁਝ ਸੋਹਣਾ ਲੱਗਦਾ ਹੈ"] },
  Tamil: { title: "வாழ்க்கை உங்கள் கையில்", lines: ["உள்ளே அமைதி இருந்தால்","எல்லாமே அழகாகத் தெரியும்"] },
  Telugu: { title: "జీవితం మీ చేతుల్లో ఉంది", lines: ["లోపల శాంతి ఉంటే","అంతా అందంగా కనిపిస్తుంది"] },
  Kannada: { title: "ಜೀವನ ನಿಮ್ಮ ಕೈಯಲ್ಲಿದೆ", lines: ["ಒಳಗೆ ಶಾಂತಿ ಇದ್ದರೆ","ಎಲ್ಲವೂ ಸುಂದರವಾಗಿ ಕಾಣುತ್ತದೆ"] },
  Malayalam: { title: "ജീവിതം നിങ്ങളുടെ കൈകളിലാണ്", lines: ["ഉള്ളിൽ ശാന്തിയുണ്ടെങ്കിൽ","എല്ലാം മനോഹരമായി തോന്നും"] },
  Odia: { title: "ଜୀବନ ଆପଣଙ୍କ ହାତରେ", lines: ["ଭିତରେ ଶାନ୍ତି ଥିଲେ","ସବୁକିଛି ସୁନ୍ଦର ଲାଗେ"] },
};
const ask = new URLSearchParams(location.search);
const aspect = { tall: 9 / 16, square: 1, wide: 16 / 9 }[ask.get('shape') ?? 'tall'] ?? 9 / 16;
const h = Number(ask.get('h')) || 400;
const w = Math.round(h * aspect);
const from = Number(ask.get('from')) || 0;
const names = Object.keys(WORDS).slice(from, from + (Number(ask.get('n')) || 12));

const person = (ctx: CanvasRenderingContext2D) => {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#8fb4c9');
  sky.addColorStop(0.55, '#d9c49b');
  sky.addColorStop(1, '#5d6b4a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const [x, y, r] = [w / 2, h * (aspect < 1 ? 0.4 : 0.42), h * 0.085];
  ctx.fillStyle = '#a4553a';
  ctx.beginPath();
  ctx.ellipse(x, y + r * 4.6, r * 2.5, r * 3.2, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#bb8a69';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.95, r * 1.2, 0, 0, 7);
  ctx.fill();
};
const file = new File([new Uint8Array([1])], 'x.png', { type: 'image/png' });

const main = async () => {
  await Promise.all(BUNDLED_FONTS.map(async (f) => document.fonts.add(await new FontFace(f.family, `url(/${f.file})`, { weight: f.weight }).load())));
  for (const language of names) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<b>${language}</b>`;
    for (const format of READY_FORMATS) {
      let id = 0;
      const { updates } = putFormat({} as never, format, { length: 60, starts: [], captioned: true, cues: { words: 5, lines: 1, chars: 32, seconds: 3.5 }, title: WORDS[language].title, language, draws: isBundledFont, aspect, fade: file, logo: file, newId: () => `n${++id}` });
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      person(ctx);
      if (format.parts.fade) paintFade(ctx, format.parts.fade.height, format.parts.fade.strength, w, h);
      if (format.parts.look) {
        const m = svgMatrixValues(lookMath(format.parts.look)).split(' ').map(Number);
        const picture = ctx.getImageData(0, 0, w, h);
        const d = picture.data;
        for (let i = 0; i < d.length; i += 4) {
          const [r, g, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
          for (let c = 0; c < 3; c++) d[i + c] = 255 * (m[c * 5] * r + m[c * 5 + 1] * g + m[c * 5 + 2] * b + m[c * 5 + 4]);
        }
        ctx.putImageData(picture, 0, 0);
      }
      const { logo } = format.parts;
      if (logo?.all) {
        const side = Math.min(w, h) * 0.2;
        ctx.fillStyle = '#d92d20';
        ctx.fillRect(w / 2 + logo.transform!.x! * w - side / 2, h / 2 + logo.transform!.y! * h - side / 2, side, side * 0.6);
      }
      for (const title of updates.videoTexts ?? []) {
        ctx.save();
        drawTextItem(ctx, title, w, h);
        ctx.restore();
      }
      const cues = updates.captionCues!;
      const said = WORDS[language].lines.join(' ').split(' ');
      const lines = Array.from({ length: cues.lines! }, (_, i) => said.slice(i * cues.words!, (i + 1) * cues.words!).join(' ')).filter(Boolean);
      ctx.save();
      drawCaption(ctx, lines.join('\n'), { ...normalizeCaptionStyle(updates.captionStyle), animIn: 'none' }, w, h, -1);
      ctx.restore();
      row.append(canvas);
    }
    document.getElementById('root')!.append(row);
  }
  document.title = 'ready';
};
void main();
