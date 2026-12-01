// The pitch scenes as data (Requirement 26.3, 26.6, 26.17). Pure: no DOM, no fetch.
// Scenes 3 to 7 name simulator scenario ids only. The calls, decisions, reasons and lines come from
// the simulator API at run time, never from this file.

export const CRITERIA = ['Potential Impact', 'Technological Implementation', 'Design', 'Innovation', 'Presentation'] as const;
export type Criterion = (typeof CRITERIA)[number];

export interface SceneDef {
  readonly number: number;
  readonly id: string;
  readonly title: string;
  readonly criteria: readonly Criterion[];
  readonly durationMs: number;
  // True when the scene shows a call, a text, the owner desk or simulated eval data. It must say "Simulated".
  readonly simulated: boolean;
  // Simulator scenario ids the scene plays through the real API.
  readonly simScenarios: readonly string[];
}

export const SCENES: readonly SceneDef[] = [
  { number: 1, id: 'problem', title: 'The problem', criteria: ['Potential Impact'], durationMs: 12_000, simulated: false, simScenarios: [] },
  { number: 2, id: 'idea', title: 'The idea in one line', criteria: ['Innovation'], durationMs: 9_000, simulated: false, simScenarios: [] },
  { number: 3, id: 'real-caller', title: 'A real caller gets through', criteria: ['Design', 'Potential Impact'], durationMs: 14_000, simulated: true, simScenarios: ['real-sounding'] },
  { number: 4, id: 'scam-call', title: 'A scam call', criteria: ['Potential Impact', 'Innovation'], durationMs: 17_000, simulated: true, simScenarios: ['hard-scam'] },
  { number: 5, id: 'voice-clone', title: 'A cloned family voice and a leaked code', criteria: ['Innovation'], durationMs: 19_000, simulated: true, simScenarios: ['voice-clone', 'valid-code', 'leaked-code'] },
  { number: 6, id: 'gift-cards', title: 'Friendly at first, then gift cards', criteria: ['Innovation', 'Potential Impact'], durationMs: 18_000, simulated: true, simScenarios: ['friendly-then-gift-cards'] },
  { number: 7, id: 'scam-text', title: 'A scam text, link never opened', criteria: ['Potential Impact'], durationMs: 10_000, simulated: true, simScenarios: ['text-scam'] },
  { number: 8, id: 'owner-desk', title: 'The owner desk and a trusted contact', criteria: ['Design'], durationMs: 11_000, simulated: true, simScenarios: [] },
  { number: 9, id: 'honest-numbers', title: 'Honest numbers', criteria: ['Technological Implementation'], durationMs: 13_000, simulated: true, simScenarios: [] },
  { number: 10, id: 'built-with-kiro', title: 'Built with Kiro', criteria: ['Technological Implementation'], durationMs: 14_000, simulated: false, simScenarios: [] },
  { number: 11, id: 'not-done', title: 'What is not done yet, and what is next', criteria: ['Presentation'], durationMs: 13_000, simulated: false, simScenarios: [] },
];

export const TOTAL_MS = SCENES.reduce((n, s) => n + s.durationMs, 0);
export const MAX_TOTAL_MS = 170_000;
export const MIN_TOTAL_MS = 130_000;

// One request for the scenario list plus one per simulator scenario a scene plays.
export function simulatorRequestBudget(): number {
  return 1 + SCENES.reduce((n, s) => n + s.simScenarios.length, 0);
}
