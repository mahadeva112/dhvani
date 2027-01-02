import { isVideoFile } from './videoName.ts';
import type { BatchJob } from '../types';
import { aspectOfRatio } from './agentText';
import { pictureSize } from './followPicture';
import { getReviewVideo } from './storageService';

/** The shape of a project's picture, width ÷ height: the frame it was given, else its video's own (16:9 with none to read). */
export const aspectOfJob = async (job: Pick<BatchJob, 'id' | 'file' | 'videoFrame'>): Promise<number> => {
  const ratio = job.videoFrame?.ratio;
  if (/^\d+:\d+$/.test(ratio ?? '')) return aspectOfRatio(ratio);
  const video = (await getReviewVideo(job.id).catch(() => null)) ?? (job.file && isVideoFile(job.file) ? job.file : null);
  const size = video && (await pictureSize(video));
  return size ? size.width / size.height : aspectOfRatio(ratio);
};
