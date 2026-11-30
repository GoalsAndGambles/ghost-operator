// Guard for any lookup (Requirement 2.3 and 11.1): it returns within a time
// limit, never throws, and respects the daily lookup cap. When a lookup is
// skipped, fails or times out, the caller gets a "missing" marker and the
// engine runs on the signals it has. Pure apart from the function it wraps and
// the timer; it imports nothing from the server.

export type LookupOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly missing: string; readonly why: 'cap' | 'timeout' | 'error' };

export const LOOKUP_TIMEOUT_MS = 3000;

const TIMED_OUT: unique symbol = Symbol('timed out');

export async function guardedLookup<T>(
  name: string,
  fn: () => Promise<T>,
  options: { timeoutMs?: number; allow?: () => boolean } = {},
): Promise<LookupOutcome<T>> {
  if (options.allow !== undefined && !options.allow()) {
    return { ok: false, missing: name, why: 'cap' };
  }
  const timeoutMs = options.timeoutMs ?? LOOKUP_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
  });
  try {
    const raced = await Promise.race([fn(), timeout]);
    if (raced === TIMED_OUT) return { ok: false, missing: name, why: 'timeout' };
    return { ok: true, value: raced };
  } catch {
    return { ok: false, missing: name, why: 'error' };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
