import type { BankQuestion, InterviewState, QuestionBank, Slot } from './types.js';
import { isVagueAnswer } from './text.js';

export const SLOT_PRIORITY: readonly Slot[] = ['name', 'target', 'reason', 'source', 'callback'];
export const MAX_FOLLOWUPS_PER_SLOT = 2;
export const MAX_QUESTIONS = 6;
export const MAX_INTERVIEW_MS = 90_000;

// Requirement 4.6: the bank never asks for passwords, card or bank numbers,
// SSNs or one-time codes, and never makes promises for the owner.
const SENSITIVE_PATTERNS: readonly RegExp[] = [
  /\bpassword\b/i,
  /\bcredit card\b|\bdebit card\b|\bcard number\b/i,
  /\bssn\b|\bsocial security number\b/i,
  /\bone-time code\b|\bverification code\b|\botp\b/i,
  /\bbank account number\b/i,
  /\bpin\b/i,
];

export function isSafeQuestion(text: string): boolean {
  return !SENSITIVE_PATTERNS.some((re) => re.test(text));
}

export interface NextQuestion {
  readonly slot: Slot;
  readonly questionId: string;
  readonly text: string;
}

function mainQuestionForSlot(bank: QuestionBank, slot: Slot): BankQuestion | undefined {
  return bank.questions.find((q) => q.slot === slot && !q.followup);
}

function followupsForSlot(bank: QuestionBank, slot: Slot): readonly BankQuestion[] {
  return bank.questions.filter((q) => q.slot === slot && q.followup === true);
}

// Pick the next question from the approved bank, or null when the interview is
// done. The engine fills slots in priority order; a vague answer gets at most
// MAX_FOLLOWUPS_PER_SLOT follow-ups. The interview ends after MAX_QUESTIONS
// questions or MAX_INTERVIEW_MS (Requirement 4.2).
export function pickNextQuestion(
  state: InterviewState,
  bank: QuestionBank,
  totalQuestionsAsked: number,
  elapsedMs: number,
): NextQuestion | null {
  if (totalQuestionsAsked >= MAX_QUESTIONS || elapsedMs >= MAX_INTERVIEW_MS) return null;

  for (const slot of SLOT_PRIORITY) {
    const answer = state[slot];
    const followups = followupsForSlot(bank, slot);

    if (answer === undefined || !answer.asked) {
      const main = mainQuestionForSlot(bank, slot);
      if (main === undefined) continue;
      return { slot, questionId: main.id, text: main.text };
    }

    if (
      isVagueAnswer(answer.text) &&
      answer.followupsAsked < MAX_FOLLOWUPS_PER_SLOT &&
      answer.followupsAsked < followups.length
    ) {
      const f = followups[answer.followupsAsked];
      if (f === undefined) continue;
      return { slot, questionId: f.id, text: f.text };
    }
  }
  return null;
}
