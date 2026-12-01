import { describe, expect, it } from 'vitest';
import { DAY_MS, pruneOwnerState } from '../../src/owner/retention.js';
import { addGuardLine, startGuard } from '../../src/owner/guard.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

// Requirement 22.10: guard transcript text lives only inside the call record, so retention removes it with the call.
describe('guard transcript retention', () => {
  const guard = addGuardLine(startGuard(NOW), 'Hello there, I need you to buy gift cards', NOW).record;

  it('is removed with the call when the call is older than RETENTION_DAYS', () => {
    const old = makeCall({ id: 'cold', receivedAt: NOW - 40 * DAY_MS, guard });
    const fresh = makeCall({ id: 'cnew', receivedAt: NOW - 2 * DAY_MS, guard });
    let state = addCall(emptyOwnerState, old);
    state = addCall(state, fresh);
    const r = pruneOwnerState(state, NOW, 30);
    expect(Object.keys(r.state.calls)).toEqual(['cnew']);
    expect(JSON.stringify(r.state)).toContain('buy gift cards');
    const gone = pruneOwnerState(addCall(emptyOwnerState, old), NOW, 30);
    expect(JSON.stringify(gone.state)).not.toContain('buy gift cards');
  });

  it('stores text only: the record has no audio field or link', () => {
    expect(JSON.stringify(guard)).not.toMatch(/audio|recording|\.wav|\.mp3|https?:/i);
  });
});
