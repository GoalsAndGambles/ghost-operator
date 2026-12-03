// Barrel for the pure decision engine. Re-exports the public surface. The
// engine modules import only from each other and from node:crypto, never from
// telephony, server, web or network code.
export type {
  AccessCodeGiven,
  FamilyPhraseSignal,
  Action,
  BankQuestion,
  CallAttemptState,
  CodeCheckOutcome,
  CodeCheckResult,
  CodeRecord,
  Decision,
  FtcComplaints,
  HashParams,
  InterviewState,
  LineType,
  ListMatch,
  NetworkFlag,
  NumberAttemptState,
  QuestionBank,
  ReviewCheckResult,
  Risk,
  Rules,
  Signals,
  Slot,
  SlotAnswer,
  StatedReason,
  StirVerstat,
  WatchListMatch,
  SpoofReason,
  SpoofResult,
  BotBand,
  BotChallengeState,
  BotResult,
} from './types.js';
export * from './family-phrase.js';
export { decide, defaultRules, isNetworkHighConfidence } from './rules.js';
export {
  GLOBAL_CODE_PAUSE_MS,
  GLOBAL_CODE_PAUSE_RESET_MS,
  GLOBAL_CODE_PAUSE_STEPS_MS,
  GLOBAL_WRONG_CODE_LIMIT,
  GLOBAL_WRONG_CODE_WINDOW_MS,
  codeEntryPaused,
  freshCodeGuard,
  recordWrongEntry,
} from './code-guard.js';
export type { CodeGuardState } from './code-guard.js';
export {
  checkCode,
  constantTimeHashEqual,
  createCode,
  freshCallState,
  freshNumberState,
  hashCode,
  markCodeUsed,
  revokeCode,
} from './codes.js';
export {
  MAX_FOLLOWUPS_PER_SLOT,
  MAX_INTERVIEW_MS,
  MAX_QUESTIONS,
  SLOT_PRIORITY,
  isSafeQuestion,
  pickNextQuestion,
} from './questions.js';
export type { NextQuestion } from './questions.js';
export { PRESSURE_PATTERNS, detectEvasive, detectPressure, detectScamTopic, detectSecrecyEmergency, detectSoftAsk } from './pressure.js';
export type { PressurePattern } from './pressure.js';
export { buildReviewText, checkReview } from './review.js';
export { defaultBank } from './default-bank.js';
export { isVagueAnswer, normalize, stripDashes } from './text.js';
export { assessScam, isHighConfidenceScam } from './scam.js';
export type { ScamAssessment, ScamBasis } from './scam.js';

export {
  SPOOF_HIGH_AT,
  SPOOF_VOICEMAIL_AT,
  SPOOF_WEIGHTS,
  findCarrierTag,
  findWatchEntry,
  formatSpoofReason,
  isSilentInterview,
  isTollFree,
  isUnassignedBlock,
  normalizeDigits,
  spoofSignals,
  splitNanp,
} from './spoof.js';
export type {
  BurstInfo,
  CarrierTag,
  CarrierTags,
  NanpaTable,
  SpoofInput,
  SpoofWatchList,
  WatchEntry,
} from './spoof.js';
