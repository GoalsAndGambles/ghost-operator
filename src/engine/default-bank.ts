import type { QuestionBank } from './types.js';
import bankJson from '../../config/questions.json';

// The starter approved question bank, loaded from config/questions.json. The
// pure picker takes any QuestionBank; this is the one shipped with the app.
export const defaultBank: QuestionBank = bankJson as unknown as QuestionBank;
