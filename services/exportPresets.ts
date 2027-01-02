/*
 * Video edit's export formats and presets (pack 3, 2026-12-17): what the
 * file is made as (codec, frame rate, bitrate, sound), ready-made presets for
 * where it goes (YouTube, Reels, WhatsApp, a ProRes master…), and the user's
 * own presets kept on this computer.
 */

export type ExportCodec = 'h264' | 'h265' | 'h265x' | 'hlg' | 'pq' | 'av1' | 'prores' | 'dnxhr' | 'vp9';
/** A master for editing: it has no bitrate to set, and its sound is PCM. */
export const isMasterCodec = (codec: ExportCodec) => codec === 'prores' || codec === 'dnxhr';
export type ExportQuality = 'small' | 'standard' | 'high';

export interface ExportFormat {
  codec: ExportCodec;
  /** Frames a second; null keeps the video's own. */
  fps: number | null;
  /** Video bits a second in Mbps; null sets it by quality. ProRes has none. */
  bitrateMbps: number | null;
  /** AAC (or Opus) bits a second; ProRes keeps the sound as 24-bit PCM. */
  audioKbps: number;
  /** 44100 or 48000; 0 keeps the dub's own. */
  sampleRate: number;
  /** A loudness target (pack 6): measured, then one straight gain with a true-peak guard. Off unless picked. */
  loudness?: ExportLoudness;
}

/** Off, YouTube (−14 LUFS, −1 dBTP) or Broadcast (EBU R128, −23 LUFS). */
export type ExportLoudness = 'off' | 'youtube' | 'broadcast';
export const LOUDNESS_OPTIONS: { value: ExportLoudness; label: string; hint: string }[] = [
  { value: 'off', label: 'Off · as mixed', hint: 'The sound as you mixed it: nothing changed' },
  { value: 'youtube', label: 'YouTube −14 LUFS', hint: 'Measured, then turned up or down as a whole to −14 LUFS, peaks under −1 dB' },
  { value: 'broadcast', label: 'Broadcast −23 LUFS', hint: 'EBU R128: measured, then turned as a whole to −23 LUFS, peaks under −1 dB' },
];

/** Everything a preset sets: the format, the size, the quality and whether captions go on the picture. */
export interface ExportSettings extends ExportFormat {
  /** Lines tall; null keeps the video's size (never larger than it). */
  height: number | null;
  quality: ExportQuality;
  burn: boolean;
}

export interface ExportPreset {
  id: string;
  name: string;
  /** One line on where it is for. */
  note: string;
  settings: ExportSettings;
  /** A preset that wants the Frame at this shape (Reels: 9:16). */
  shape?: '9:16';
  /** Made by the user (kept on this computer). */
  own?: boolean;
}

export const DEFAULT_FORMAT: ExportFormat = { codec: 'h264', fps: null, bitrateMbps: null, audioKbps: 256, sampleRate: 0, loudness: 'off' };
export const DEFAULT_SETTINGS: ExportSettings = { ...DEFAULT_FORMAT, height: null, quality: 'standard', burn: true };

export const CODECS: { value: ExportCodec; label: string; ext: 'mp4' | 'mov' | 'webm'; note: string }[] = [
  { value: 'h264', label: 'H.264 · MP4', ext: 'mp4', note: 'Plays everywhere' },
  { value: 'h265', label: 'H.265 · MP4', ext: 'mp4', note: 'Same picture, about 40 % smaller' },
  { value: 'h265x', label: 'H.265 10-bit · MP4', ext: 'mp4', note: 'Smooth skies and walls after a grade; for newer phones, TVs and YouTube' },
  { value: 'hlg', label: 'HDR · H.265 HLG · MP4', ext: 'mp4', note: 'For a video filmed in HDR or in a camera’s log: lights as bright as they were, on phones, TVs and YouTube. An ordinary screen shows it well too' },
  { value: 'pq', label: 'HDR10 · H.265 PQ · MP4', ext: 'mp4', note: 'The same for televisions and cinemas that ask for HDR10; an ordinary screen shows it grey' },
  { value: 'av1', label: 'AV1 · MP4', ext: 'mp4', note: 'The smallest for the picture; quick with a new graphics card, slow without' },
  { value: 'prores', label: 'ProRes 422 · MOV', ext: 'mov', note: 'A master for editing: large' },
  { value: 'dnxhr', label: 'DNxHR · MOV', ext: 'mov', note: 'A master for Avid and television: large; High has 10 bits' },
  { value: 'vp9', label: 'VP9 · WebM', ext: 'webm', note: 'For web pages; slow to make' },
];

export const FRAME_RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
export const BITRATES = [2, 4, 6, 8, 12, 16, 25, 40, 60];
export const AUDIO_KBPS = [128, 192, 256, 320];

/** The file type a codec makes. */
export const codecExt = (codec: ExportCodec) => CODECS.find((c) => c.value === codec)?.ext ?? 'mp4';

export const BUILT_IN_PRESETS: ExportPreset[] = [
  {
    id: 'youtube-1080',
    name: 'YouTube 1080p',
    note: 'H.264, 1080 lines, high quality, AAC 320k at 48 kHz',
    settings: { codec: 'h264', fps: null, bitrateMbps: null, audioKbps: 320, sampleRate: 48000, height: 1080, quality: 'high', burn: true },
  },
  {
    id: 'reels',
    name: 'Reels 9:16',
    note: 'Instagram, Shorts, TikTok: H.264 at 30 fps, 12 Mbps; needs the Frame at 9:16',
    shape: '9:16',
    settings: { codec: 'h264', fps: 30, bitrateMbps: 12, audioKbps: 256, sampleRate: 48000, height: null, quality: 'high', burn: true },
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    note: 'Small to send: 720 lines, 30 fps, 2 Mbps, AAC 128k',
    settings: { codec: 'h264', fps: 30, bitrateMbps: 2, audioKbps: 128, sampleRate: 48000, height: 720, quality: 'small', burn: true },
  },
  {
    id:'uhd-hevc',name:'UHD HEVC',note:'Up to 2160p · 45 Mbps · source frame rate',
    settings:{...DEFAULT_SETTINGS,codec:'h265',height:2160,bitrateMbps:45,quality:'high',sampleRate:48000,audioKbps:320,burn:false}
  },
  {
    id:'review-720',name:'Review 720p',note:'Small H.264 review copy with captions',
    settings:{...DEFAULT_SETTINGS,codec:'h264',height:720,quality:'small',bitrateMbps:3,audioKbps:128,burn:true}
  },
  {
    id:'broadcast-25',name:'Broadcast 25p',note:'1080p · 25 fps · broadcast loudness',
    settings:{...DEFAULT_SETTINGS,codec:'h264',height:1080,fps:25,bitrateMbps:20,sampleRate:48000,loudness:'broadcast',burn:false}
  },
  {
    id: 'prores-master',
    name: 'Master ProRes',
    note: 'ProRes 422 HQ in a MOV with 24-bit sound, the video’s size, no captions on it',
    settings: { codec: 'prores', fps: null, bitrateMbps: null, audioKbps: 256, sampleRate: 48000, height: null, quality: 'high', burn: false },
  },
  {
    id: 'h265-4k',
    name: 'H.265 4K',
    note: 'H.265 at up to 2160 lines, high quality: about 40 % smaller than H.264',
    settings: { codec: 'h265', fps: null, bitrateMbps: null, audioKbps: 320, sampleRate: 48000, height: 2160, quality: 'high', burn: true },
  },
  {
    id: 'web-webm',
    name: 'Web (WebM)',
    note: 'VP9 and Opus for a web page, 1080 lines',
    settings: { codec: 'vp9', fps: null, bitrateMbps: null, audioKbps: 192, sampleRate: 48000, height: 1080, quality: 'standard', burn: true },
  },
];

const OWN_KEY = 'dhvani.exportPresets';

/** Settings made whole and sane, from anything read back. */
export const cleanSettings = (raw: Partial<ExportSettings> | null | undefined): ExportSettings => {
  const s = raw ?? {};
  const codec: ExportCodec = CODECS.some((c) => c.value === s.codec) ? (s.codec as ExportCodec) : 'h264';
  const fps = typeof s.fps === 'number' && FRAME_RATES.some((r) => Math.abs(r - s.fps!) < 0.01) ? s.fps : null;
  const bitrateMbps = !isMasterCodec(codec) && typeof s.bitrateMbps === 'number' && s.bitrateMbps >= 0.5 && s.bitrateMbps <= 400 ? s.bitrateMbps : null;
  const audioKbps = typeof s.audioKbps === 'number' && s.audioKbps >= 96 && s.audioKbps <= 320 ? Math.round(s.audioKbps) : 256;
  const sampleRate = s.sampleRate === 44100 || s.sampleRate === 48000 ? s.sampleRate : 0;
  const height = typeof s.height === 'number' && s.height >= 144 && s.height <= 4320 ? Math.round(s.height) : null;
  const quality: ExportQuality = s.quality === 'small' || s.quality === 'high' ? s.quality : 'standard';
  const loudness: ExportLoudness = s.loudness === 'youtube' || s.loudness === 'broadcast' ? s.loudness : 'off';
  return { codec, fps, bitrateMbps, audioKbps, sampleRate, loudness, height, quality, burn: s.burn !== false };
};

/** Whether two settings make the same file. */
export const sameSettings = (a: ExportSettings, b: ExportSettings) => {
  const x = cleanSettings(a);
  const y = cleanSettings(b);
  return (Object.keys(x) as (keyof ExportSettings)[]).every((k) => x[k] === y[k]);
};

/** The settings of the last export, for the next one. */
const SETTINGS_KEY = 'dhvani.exportSettings';
export const readExportSettings = (): ExportSettings => {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? cleanSettings(JSON.parse(raw)) : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
};
export const keepExportSettings = (settings: ExportSettings) => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* Not kept. */
  }
};

/** The user's own presets, kept on this computer. */
export const readOwnPresets = (): ExportPreset[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(OWN_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && p.name.trim())
      .slice(0, 50)
      .map((p) => ({ id: p.id, name: String(p.name).slice(0, 60), note: describeSettings(cleanSettings(p.settings)), settings: cleanSettings(p.settings), own: true }));
  } catch {
    return [];
  }
};

export const writeOwnPresets = (presets: ExportPreset[]) => {
  try {
    localStorage.setItem(OWN_KEY, JSON.stringify(presets.filter((p) => p.own).map(({ id, name, settings }) => ({ id, name, settings }))));
  } catch {
    /* Not kept: it lasts until the window closes. */
  }
};

/** "H.265 · 1080p · 30 fps · 8 Mbps · AAC 256k 48 kHz · captions" */
export const describeSettings = (s: ExportSettings) => {
  const codec = CODECS.find((c) => c.value === s.codec)?.label.split(' · ')[0] ?? 'H.264';
  const sound = isMasterCodec(s.codec) ? 'PCM 24-bit' : `${s.codec === 'vp9' ? 'Opus' : 'AAC'} ${s.audioKbps}k`;
  return [
    codec,
    s.height ? `${s.height}p` : 'video size',
    s.fps ? `${s.fps} fps` : null,
    isMasterCodec(s.codec) ? null : s.bitrateMbps ? `${s.bitrateMbps} Mbps` : `${s.quality} quality`,
    `${sound}${s.sampleRate ? ` ${s.sampleRate / 1000} kHz` : ''}`,
    s.loudness === 'youtube' ? '−14 LUFS' : s.loudness === 'broadcast' ? '−23 LUFS' : null,
    s.burn ? 'captions' : 'no captions',
  ]
    .filter(Boolean)
    .join(' · ');
};
