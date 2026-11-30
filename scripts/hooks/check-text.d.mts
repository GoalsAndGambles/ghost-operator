export interface TextFinding {
  file: string;
  line: number;
  rule: "em-dash" | "calling-from";
  message: string;
}
export function checkText(relPath: string, text: string): TextFinding[];
export function pathsFromEvent(event: unknown): string[];
export function checkFiles(paths: string[], root: string): TextFinding[];
