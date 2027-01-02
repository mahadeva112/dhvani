/*
 * An HDR film (the HLG and HDR10 formats). All of it is put together in one
 * kind of picture, "the room": HLG with BT.2020 colours for a 1,000-nit
 * screen, written by BT.709's numbers so that everything that draws in this
 * graph works on it as it is (colourMatrix.js). What comes in is brought there
 * once: an HDR video by its own curve, and ordinary video, pictures, texts and
 * captions as bright as they are on an ordinary screen, their white at 203
 * nits as BT.2408 has it. A camera's log comes in as the light it filmed
 * (services/hdrRoom.ts makes that table). At the very end the film says what
 * it is, in HLG, or in PQ for HDR10.
 */
const [A, B, C] = [0.17883277, 0.28466892, 0.55991073];
/** Light from the scene (0–1) as HLG records it. */
export const hlg = (e) => (e <= 1 / 12 ? Math.sqrt(3 * Math.max(0, e)) : A * Math.log(12 * e - B) + C);
/** How bright a 1,000-nit screen is, and how bright ordinary white is on it. */
const SCREEN = 1000;
const WHITE = 203;
const GAMMA = 1.2;
const TO_2020 = [0.627404, 0.329283, 0.043313, 0.069097, 0.91954, 0.011362, 0.016391, 0.088013, 0.895595];

/** An ordinary picture's colour (BT.709, 0–1) in the room. */
export const ordinary = ([r, g, b]) => {
  const light = [r, g, b].map((v) => Math.max(0, v) ** 2.4 * (WHITE / SCREEN));
  const wide = [0, 1, 2].map((i) => TO_2020[i * 3] * light[0] + TO_2020[i * 3 + 1] * light[1] + TO_2020[i * 3 + 2] * light[2]);
  const y = 0.2627 * wide[0] + 0.678 * wide[1] + 0.0593 * wide[2];
  // What the screen does to the scene's light, undone.
  const undo = y > 0 ? y ** ((1 - GAMMA) / GAMMA) : 0;
  return wide.map((v) => Math.min(1, hlg(v * undo)));
};

/** That as a .cube, for lut3d. */
export const ordinaryCube = (n = 65) => {
  const lines = ['TITLE "Ordinary colours in HLG"', `LUT_3D_SIZE ${n}`];
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) lines.push(ordinary([r, g, b].map((v) => v / (n - 1))).map((v) => v.toFixed(6)).join(' '));
  return `${lines.join('\n')}\n`;
};

/** In the graph's own writing, 10 bits. */
export const inRoom = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p10le,setparams=colorspace=bt709';
/** An HDR file (its `-i` report) brought into the room. */
export const hdrIn = (report = '') => {
  const said = /Video:[^\n]*/.exec(report)?.[0] ?? '';
  const pq = /\bsmpte2084\b/.test(said);
  const read = `zscale=pin=bt2020:min=bt2020nc:rin=${/\(pc[,)]/.test(said) ? 'pc' : 'tv'}`;
  // HLG is the room's own curve: only the writing changes.
  return pq ? `${read}:tin=smpte2084:t=arib-std-b67:npl=${SCREEN}:m=gbr:r=pc,format=gbrp12le,${inRoom}` : `${read}:m=gbr:r=pc,format=gbrp12le,${inRoom}`;
};
/** The filters that bring an ordinary picture in, by the table written at `cube`. `on`: when, as a timeline condition. */
export const ordinaryIn = (cube, { clear = false, on = '' } = {}) => [`format=${clear ? 'gbrap12le' : 'gbrp12le'}`, `lut3d=file=${cube}:interp=tetrahedral${on ? `:enable='${on}'` : ''}`, ...(clear ? [] : [inRoom])];

/** The end of an HDR film: out of the room in `pix`, saying what it is. `told`: ffmpeg before 7 (colourMatrix.js). */
export const leavesRoom = (kind, pix) => {
  const curve = kind === 'pq' ? 'smpte2084' : 'arib-std-b67';
  return [
    'scale=in_color_matrix=bt709:in_range=tv,format=gbrp12le',
    `zscale=min=gbr:rin=pc:pin=bt2020:tin=arib-std-b67:t=${curve}:npl=${SCREEN}:p=bt2020:m=bt2020nc:r=tv`,
    `format=${pix === 'p010le' ? 'yuv420p10le' : pix}`,
    ...(pix === 'p010le' ? ['format=p010le'] : []),
    `setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=${curve}:range=tv`,
  ].join(',');
};
/** What the file says of itself beside that. */
export const hdrTags = (kind) => ['-colorspace', 'bt2020nc', '-color_primaries', 'bt2020', '-color_trc', kind === 'pq' ? 'smpte2084' : 'arib-std-b67', '-color_range', 'tv'];
/** For libx265, which writes them into the picture itself: HDR10 with a 1,000-nit screen's own numbers. */
export const hdrX265 = (kind) =>
  `log-level=error:repeat-headers=1:colorprim=bt2020:colormatrix=bt2020nc:transfer=${kind === 'pq' ? 'smpte2084:hdr10=1:master-display=G(8500,39850)B(6550,2300)R(35400,14600)WP(15635,16450)L(10000000,50):max-cll=1000,400' : 'arib-std-b67'}`;
