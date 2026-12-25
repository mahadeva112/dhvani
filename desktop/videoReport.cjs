/*
 * What a problem report says about video: which part of this computer decodes
 * it, and the notes the page wrote in backend.log when a picture did not open,
 * stood still or stuttered (services/videoWatch.ts).
 */

/** Each codec at the two sizes that matter; asked of the page, as only it knows what it can play and how. */
const DECODERS_SCRIPT = `(async () => {
  const codecs = [['H.264', 'avc1.640033'], ['HEVC', 'hvc1.1.6.L153.90'], ['HEVC 10-bit', 'hvc1.2.4.L153.90'], ['VP9', 'vp09.00.51.08'], ['AV1', 'av01.0.12M.08']];
  const ask = async (codec, width, height) => {
    try {
      const r = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video: { contentType: 'video/mp4; codecs="' + codec + '"', width, height, bitrate: 20000000, framerate: 30 } });
      return !r.supported ? 'no' : r.powerEfficient ? 'graphics card' : 'processor';
    } catch { return 'unknown'; }
  };
  return Promise.all(codecs.map(async ([name, codec]) => [name, await ask(codec, 1920, 1080), await ask(codec, 3840, 2160)]));
})()`;

/** "H.264 graphics card; AV1 processor; HEVC cannot play": where each is decoded, 4K told apart only when it differs. */
const describeDecoders = (rows) => {
  if (!Array.isArray(rows)) return '';
  const say = (where) => (where === 'no' ? 'cannot play' : where);
  return rows.map(([name, hd, uhd]) => `${name} ${say(hd)}${uhd === hd ? '' : ` (4K ${say(uhd)})`}`).join('; ');
};

/** The graphics cards with their drivers, the one in use marked; Windows' own stand-in left out. */
const describeGraphicsCards = (info) =>
  (info?.gpuDevice ?? [])
    .filter((d) => !/basic render/i.test(d.deviceString ?? ''))
    .map((d) => `${d.deviceString || `vendor ${d.vendorId}, device ${d.deviceId}`}${d.driverVersion ? `, driver ${d.driverVersion}` : ''}${d.active ? ' (in use)' : ''}`)
    .join('; ');

/** The page's video notes in the log, without the colours of the terminal. */
const videoNotes = (log) =>
  log
    .split('\n')
    .map((line) => line.replace(/\u001b\[[0-9;]*m/g, '').trim())
    .filter((line) => /\bApp: Video: /.test(line));

module.exports = { DECODERS_SCRIPT, describeDecoders, describeGraphicsCards, videoNotes };
