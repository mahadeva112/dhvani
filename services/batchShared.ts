/**
 * What the batch queue (server/lib/batchDub.js) runs of the app's own code, so
 * a dub made by "Dub many" is cast, fixed and measured as one made on screen.
 *
 * The server runs plain JavaScript on Node 20 and up, so this file is bundled
 * into server/lib/batchShared.js: `node scripts/build-batch-shared.mjs`, and a
 * test fails when that copy is behind.
 */
export { dubCredits, dubMinutes, usualLimit } from './batchRules.ts';
export { autoDirect } from './autoDirector.ts';
export { notSameRead, planRetakes, takeSamples } from './autoRetake.ts';
export { hasEdits, measureEdits, renderPayload } from './syncEditModel.ts';
export { appendToBank, firstWordAt, readNeighbours, takeFit, takesOf } from './syncTakes.ts';
export { autoCastPlan, isSadhguruVoice, madeForOtherLanguage, sadhguruVoiceFor, speakerClipRanges, speakerIsSadhguru } from './speakerVoice.ts';
export { genderOfPitch, middlePitch } from './voicePitch.ts';
