import { apiGet, apiGetAudio, apiPutBlob } from './apiClient';
import { agentProject, type AgentImportData } from './agentJobs';
import { exportProject } from './projectArchive';
import { batchStore, markOpened, refreshBatch } from './batchDub';
import type { BatchJob, DubStem } from '../types';

/**
 * A dub made by "Dub many" as a project here, for the user to open and work
 * on, and as the .dhvani file beside its other files.
 */

const at = (id: string, rest: string) => `/batch/dubs/${encodeURIComponent(id)}/${rest}`;

const read = async (dubId: string, id: string, { source }: { source: boolean }): Promise<BatchJob> => {
  const data = await apiGet<AgentImportData>(at(dubId, 'import'));
  const file = (kind: string) => apiGetAudio(at(dubId, `file/${kind}`));
  const type = data.plan.isVideo ? 'video/mp4' : 'audio/wav';
  let original: File;
  if (source) {
    const blob = await file('source');
    original = new File([blob], data.plan.fileName, { type: blob.type || type });
  } else {
    // The light project carries no original, only what to ask for when it is opened: its name and size.
    original = new File([], data.plan.fileName, { type });
    Object.defineProperty(original, 'size', { value: data.plan.size });
  }
  const mix = await file('mix');
  const bank = await file('bank');
  const stems: DubStem[] = [];
  for (const [n, stem] of data.sync.stems.entries()) stems.push({ speaker: stem.speaker, blob: await file(`stem-${n}`) });
  const job = agentProject(data, { source: original, mix, bank, stems }, id);
  return source ? job : { ...job, audioMetadata: { fileName: data.plan.fileName, fileType: type, duration: data.plan.duration } as BatchJob['audioMetadata'] };
};

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2, 11));

/** The finished dub as a whole project, its original with it. */
export const batchProject = (dubId: string) => read(dubId, newId(), { source: true });
export const batchProjectOpened = (dubId: string, projectId: string) => markOpened(dubId, projectId);

let making = false;
/** Ones that could not be made are not tried again until the page is opened anew. */
const failed = new Set<string>();

/** Writes the project files that are still missing, one at a time; called whenever the batch changes. */
export const makeProjectFiles = async () => {
  if (making) return;
  making = true;
  try {
    for (;;) {
      const next = batchStore().batch?.dubs.find((d) => d.needsProject && !d.busy && !failed.has(d.id));
      if (!next) return;
      try {
        const job = await read(next.id, newId(), { source: false });
        await apiPutBlob(at(next.id, 'project'), await exportProject(job, [], { light: true }));
      } catch (err) {
        failed.add(next.id);
        console.warn('Dub many: a project file could not be written:', err);
      }
      await refreshBatch();
    }
  } finally {
    making = false;
  }
};
