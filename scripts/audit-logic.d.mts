export const MAX_TRIES: number;
export interface AuditResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}
export type AuditKind = 'clean' | 'vulnerable' | 'network_error' | 'other_failure';
export function classifyAudit(result: AuditResult): AuditKind;
export function decideNext(kinds: readonly AuditKind[]): { next: 'pass' | 'fail_vulnerable' | 'fail_network' | 'fail_other' | 'retry' };
export function runAuditWithRetries(
  runOnce: () => AuditResult | Promise<AuditResult>,
  wait: (ms: number) => Promise<void>,
  onResult?: (result: AuditResult) => void,
): Promise<{ code: 0 | 1; message: string; kinds: AuditKind[] }>;
