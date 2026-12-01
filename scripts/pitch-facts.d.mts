import type { FactsInputs } from './pitch-facts-logic.mjs';

export const ROOT: string;
export const FACTS_FILE: string;
export function readRepoInputs(root?: string): FactsInputs;
