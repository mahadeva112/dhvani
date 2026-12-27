import { execFile } from 'node:child_process';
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
 * here: what comes in by another matrix is changed to it once, what is in it
 * already says so, and so does what goes out.
 *
 * Inside, the versions part ways, and the app has both: 6.1 on Windows, 7.0 on
 * Linux, 8.0 on an Intel Mac. Before 7 no conversion knows the matrix, so each
 * is told. From 7 on they go by what the picture says of itself, and telling
 * them breaks that: colours come out in BT.601, or no way is found at all.
 */

const asked = new Map();
/** Whether this ffmpeg is older than 7 (libavfilter 10), whose conversions must be told the matrix. */
export const tellsMatrix = (binary) => {
  if (!asked.has(binary)) {
    asked.set(binary, new Promise((resolve) => {
      execFile(binary, ['-hide_banner', '-version'], { windowsHide: true }, (error, stdout) => {
        const major = Number(/libavfilter\s+(\d+)\./.exec(stdout ?? '')?.[1]);
        if (error) asked.delete(binary);
        resolve(major > 0 && major < 10);
      });
    }));
  }
  return asked.get(binary);
};

/** A file's matrix from its `-i` report: as it says, else as players take it (a large video is BT.709, a picture never). */
export const matrixOf = (report, height, picture = false) => {
  const { colour } = pictureFormat(report);
  const said = colour[colour.indexOf('-colorspace') + 1];
  const known = { bt709: 'bt709', bt470bg: 'bt601', smpte170m: 'bt601', bt2020nc: 'bt2020' };
  return (colour.includes('-colorspace') && known[said]) || (height >= 720 && !picture ? 'bt709' : 'bt601');
};

const BOTH = 'in_color_matrix=bt709:out_color_matrix=bt709';

/**
 * The filters that bring a picture from `matrix` into the graph. One in BT.709
 * already only says so, as its file may not, and in two ways: ffmpeg 7.0 marks
 * the frames by `setparams` alone, and a conversion 7.1 and 8 put in after it
 * hears `scale` alone. Others go by way of RGB: ffmpeg 7 leaves the matrix as
 * it is from one YUV to another.
 */
export const to709 = (matrix) => (!matrix ? [] : matrix === 'bt709' ? [`scale=${BOTH}`, 'setparams=colorspace=bt709'] : [`scale=in_color_matrix=${matrix}`, 'format=gbrp|gbrap']);

/** For ffmpeg before 7 (`tellsMatrix`): a filter graph with every conversion in it by BT.709: the ones written in it, and the ones ffmpeg puts in by itself (`sws_flags`, which it hands to each). */
export const graph709 = (graph) => `sws_flags=bicubic:${BOTH};${graph.replace(/(^|[,;\]])scale=([^,;[\]]*)/g, (all, before, args) => (/color_matrix/.test(args) ? all : `${before}scale=${args}:${BOTH}`))}`;

/** What a finished picture says of itself. */
export const SAYS_709 = 'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709';

/** The end of a graph: BT.709 in `pix`, and never the full range RGB has. ffmpeg from 7 on takes that over from a filter that works in RGB, and players show it washed out or crushed. */
export const leaves709 = (pix, told) => `scale=${told ? BOTH : 'out_color_matrix=bt709'}:out_range=tv,format=${pix},${SAYS_709}:range=tv`;
