import { packLut } from './colourTools.ts';
import { IN, type ColourGraph } from './colourGraph.ts';
import { cameraOf, gridOf, REC2020, TABLE, times3, toXyz, inverse3 } from './gradeBake.ts';
import type { ExportCodec } from './exportPresets.ts';
import type { LookGrade, VideoLook } from './videoLooks.ts';

/*
 * The page's part of an HDR film (server/lib/hdrRoom.js has the rest). A
 * camera's log holds far more light than an ordinary picture shows; the look
 * that makes it normal rolls that off. For an HDR film the camera is taken out
 * of the look and its light goes straight to HLG, and the rest of the look
 * works on that.
 */

export const isHdrCodec = (codec: ExportCodec | undefined): codec is 'hlg' | 'pq' => codec === 'hlg' || codec === 'pq';

/** White paper (light 1, mid-grey 0.18) at three quarters of HLG, 203 nits on a 1,000-nit screen (BT.2408). */
const PAPER = 0.2648;
const KNEE = 0.86;
/** Light as HLG records it; what is brighter than its top is rolled off, not cut. */
const recorded = (light: number) => {
  const e = Math.max(0, light) * PAPER;
  const y = e <= 1 / 12 ? Math.sqrt(3 * e) : 0.17883277 * Math.log(12 * e - 0.28466892) + 0.55991073;
  const over = (y - KNEE) / (1 - KNEE);
  return over <= 0 ? y : KNEE + (1 - KNEE) * (over / (1 + over));
};
/** Colours recorded in a camera's log, as the HDR film has them: HLG, BT.2020. */
export const runCameraHdr = (id: string, buf: Float32Array) => {
  const camera = cameraOf(id);
  if (!camera) return;
  const m = times3(inverse3(toXyz(REC2020)), toXyz(camera.gamut));
  for (let i = 0; i < buf.length; i += 3) {
    const [r, g, b] = [camera.light(buf[i]), camera.light(buf[i + 1]), camera.light(buf[i + 2])];
    for (let k = 0; k < 3; k++) buf[i + k] = recorded(m[k * 3] * r + m[k * 3 + 1] * g + m[k * 3 + 2] * b);
  }
};

const tables = new Map<string, { name: string; size: number; data: string; strength: number }>();
/** A camera's table as an export carries one: a look that is nothing else. */
export const cameraEnter = (id: string) => {
  let lut = tables.get(id);
  if (!lut) {
    const data = gridOf(TABLE);
    runCameraHdr(id, data);
    tables.set(id, (lut = { ...packLut({ name: 'Camera', size: TABLE, data }), strength: 1 }));
  }
  return { matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], slope: [1, 1, 1], intercept: [0, 0, 0], lut };
};

type Graded = Pick<VideoLook, 'look' | 'grade' | 'graph' | 'window' | 'only'>;
const without = (grade: LookGrade): LookGrade => {
  const { camera: _taken, ...rest } = grade;
  return rest as LookGrade;
};
/** A look and the camera it was filmed with, apart. Throws, in the user's words, where the camera is not the first thing done to the whole picture. */
export const takeCamera = <T extends Graded>(look: T): { look: T; camera: string | null } => {
  const cannot = () => new Error('For an HDR film, set the camera in the first node, on the whole picture: a part of the picture cannot be in another log.');
  const graph = look.graph as ColourGraph | undefined;
  if (graph?.nodes.length) {
    const filmed = graph.nodes.filter((n) => n.grade?.camera && !n.off);
    if (filmed.length === 0) return { look, camera: null };
    const [first] = filmed;
    const into = graph.links.filter((l) => l.to === first.id);
    const beside = graph.links.filter((l) => l.from === IN);
    if (filmed.length > 1 || look.only || look.window || into.length !== 1 || into[0].from !== IN || beside.length !== 1 || first.window || first.pick || first.strength < 1) throw cannot();
    return { look: { ...look, graph: { ...graph, nodes: graph.nodes.map((n) => (n === first ? { ...n, grade: without(n.grade!) } : n)) } }, camera: first.grade!.camera! };
  }
  if (look.look !== 'grade' || !look.grade?.camera) return { look, camera: null };
  if (look.only || look.window) throw cannot();
  return { look: { ...look, grade: without(look.grade) }, camera: look.grade.camera };
};

/** The stretches of a clip that the lane's looks say were filmed in a log, on the clip's own clock: a look may cover a part of it, and two cameras may meet over it. */
export const camerasOver = (clip: { start: number; end: number }, on: { camera: string; start: number; end: number }[]) =>
  on.filter((c) => c.end > clip.start && c.start < clip.end).map((c) => ({ camera: c.camera, start: Math.max(0, c.start - clip.start), end: c.end - clip.start }));
