// Setup wizard route (task 7). It hands the page the setup guide built from the
// configured Ghost Operator number. The number is a public phone number that
// owners must dial, so it is not a secret, but it still comes only from
// configuration (GHOST_OPERATOR_NUMBER), never from code.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildSetupGuide } from '../owner/setup.js';
import { sendJson } from './http-util.js';

export function createSetupRoutes(ghostNumber: string | undefined, allow: (req: IncomingMessage, res: ServerResponse) => boolean = () => true) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (req.method === 'GET' && path === '/api/setup/guide') {
      // The per-address limit of Requirement 43.12. `allow` answers 429 itself.
      if (!allow(req, res)) return true;
      sendJson(res, 200, { ok: true, guide: buildSetupGuide(ghostNumber) });
      return true;
    }
    return false;
  };
}
