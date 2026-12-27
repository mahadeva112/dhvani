import { pictureFormat } from './arrangeVideo.js';

/*
 * Which numbers a picture's colours are written by. A video keeps them as
 * brightness and two colour differences, by one of a few sums (its matrix):
 * BT.709 for HD, BT.601 for old SD video and for JPEG and WebP pictures. Read
 * by another one than it was written by, red leans to orange and green goes
 * dark.
 *
 * ffmpeg converts on its own wherever a filter needs RGB (a clip laid with its
 * see-through, a look, a glitch), and versions before 7 write the way back in
 * BT.601 whatever the file says after. So a whole graph is held to BT.709
 * here: what comes in by another matrix is changed to it once, every
 * conversion inside is told of it, and what goes out says so.
 */

/** A file's matrix from its `-i` report: as it says, else as players take it (a large video is BT.709, a picture never). */
export const matrixOf = (report, height, picture = false) => {
  const { colour } = pictureFormat(report);
  const said = colour[colour.indexOf('-colorspace') + 1];
  const known = { bt709: 'bt709', bt470bg: 'bt601', smpte170m: 'bt601', bt2020nc: 'bt2020' };
  return (colour.includes('-colorspace') && known[said]) || (height >= 720 && !picture ? 'bt709' : 'bt601');
};

/** The filters that bring a picture from `matrix` into the graph; none when it is in BT.709 already. By way of RGB: ffmpeg 7 leaves the matrix as it is from one YUV to another. */
export const to709 = (matrix) => (matrix && matrix !== 'bt709' ? [`scale=in_color_matrix=${matrix}`, 'format=gbrp|gbrap'] : []);

const BOTH = 'in_color_matrix=bt709:out_color_matrix=bt709';
/** A filter graph with every conversion in it by BT.709: the ones written in it, and the ones ffmpeg puts in by itself (`sws_flags`, which it hands to each). */
export const graph709 = (graph) => `sws_flags=bicubic:${BOTH};${graph.replace(/(^|[,;\]])scale=([^,;[\]]*)/g, (all, before, args) => (/color_matrix/.test(args) ? all : `${before}scale=${args}:${BOTH}`))}`;

/** What a finished picture says of itself. */
export const SAYS_709 = 'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709';
