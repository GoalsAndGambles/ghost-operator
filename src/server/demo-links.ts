// The secret that signs guarded links in the judge simulator and the demo desk (Requirement 29). It is made once
// when the process starts and is not the owner's link secret, so a demo token never verifies on the real side and
// a real token never verifies in the demo sandbox.

import { randomBytes } from 'node:crypto';

export const DEMO_LINK_SECRET: string = randomBytes(24).toString('hex');
