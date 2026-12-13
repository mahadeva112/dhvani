/**
 * The join settings of the length presets (Short, Natural, Long, Very long)
 * and what is on screen: Natural, and what each preset changes on it. Plain
 * JavaScript, as lengthBands.js is, so the app (services/syncPresets.ts) and
 * the server (an AI app's dub, agentFit.js) read one table.
 */

export const NATURAL_JOIN = Object.freeze({
    chunkSync: true,
    gateOpenDb: -40,
    gateHysteresisDb: -15,
    minSliceLength: 0.1,
    minSilenceLength: 0.15,
    leadPad: 0.01,
    trailPad: 0.02,
    chunkGapShare: 0.5,
    wordGap: 0.12,
    commaGap: 0.18,
    stopGap: 0.25,
    maxChunkGap: 1,
    punctuationPriority: true,
    joinSpokenChunks: true,
    speedFit: 'off',
    maxVoiceSpeed: 1.15,
    bestTakes: 'off',
    maxRevoice: 20,
    minGap: 0.18,
    speakerGap: 0.25,
    gapShare: 0.3,
    breathClear: true,
    removeBreaths: true,
    breathReduction: 1,
    dropEndBursts: true,
    shortenPauses: true,
    minInnerPause: 0.25,
    maxPauseTake: 0.4,
    matchSourcePauses: true,
    unmatchedPause: 0.15,
    cutAtSourcePauses: true,
    sourceCutMinPause: 0.3,
    sourceCutMaxInsert: 0.4,
    tightenSilences: true,
    tightMinPause: 0.15,
    tightMargin: 0.08,
    checkCutWords: true,
    spliceCrossfade: 0,
    tailFloorDb: -70,
    tailHold: 0.04,
    edgeFade: 0,
    maxLateStart: 0.25,
    anchorWeight: 3,
    endByVideo: false,
    endSlack: 0.5,
    unitGap: 0.4,
    maxUnit: 12,
    flagJoin: 0.15,
    preserveLongPauses: false,
    protectedPause: 1.2,
});
export const LENGTH_CHANGES = Object.freeze({
  // Shorter than the original: pauses keep all they have and may grow, nothing is read faster.
  short: { chunkGapShare: 1, wordGap: 0.15, commaGap: 0.25, stopGap: 0.4, maxChunkGap: 2, speedFit: 'off', bestTakes: 'off', minGap: 0.25, gapShare: 0.5 },
  natural: {},
  // 5-15% longer: pauses shrink further, and the dub must end with the original.
  long: {
    chunkGapShare: 0.35,
    wordGap: 0.09,
    commaGap: 0.14,
    stopGap: 0.2,
    maxChunkGap: 0.7,
    minSilenceLength: 0.12,
    trailPad: 0.015,
    endByVideo: true,
    minGap: 0.12,
    speakerGap: 0.22,
    gapShare: 0.35,
    minInnerPause: 0.2,
    maxPauseTake: 0.6,
    tightMinPause: 0.12,
    tailHold: 0.025,
    unitGap: 0.3,
    flagJoin: 0.11,
  },
  // Over 15% longer: the tightest pauses, and a long line may be read up to 1.2x.
  vlong: {
    chunkGapShare: 0.25,
    wordGap: 0.07,
    commaGap: 0.11,
    stopGap: 0.16,
    maxChunkGap: 0.5,
    minSilenceLength: 0.1,
    trailPad: 0.015,
    maxVoiceSpeed: 1.2,
    endByVideo: true,
    minGap: 0.09,
    speakerGap: 0.18,
    minInnerPause: 0.18,
    maxPauseTake: 0.7,
    unmatchedPause: 0.12,
    tightMinPause: 0.1,
    tailHold: 0.015,
    unitGap: 0.25,
    flagJoin: 0.09,
  },
});
export const SCREEN_CHANGES = Object.freeze({
  any: {},
  // A voice-over: every paragraph starts on time after a long pause, the lines between take the slack.
  narration: { preserveLongPauses: true, anchorWeight: 6 },
  // Faces on screen: lines start close to the original's, and joins are tight.
  camera: { anchorWeight: 6, maxLateStart: 0.2, flagJoin: 0.1 },
});

/** The join settings of a length preset with what is on screen. */
export const syncJoinPreset = (preset, screen = 'any') => ({ ...NATURAL_JOIN, ...LENGTH_CHANGES[preset], ...SCREEN_CHANGES[screen] });
