// End-to-end tests (task 17). They drive the built pages in the installed Google
// Chrome (channel "chrome"), so no browser is downloaded. Run with: npm run e2e.
//
// Two servers start on fixed local ports:
//   3201  no environment variables at all: this is what a judge gets by default
//   3200  a fictional setup number and a fixture owner key, for the setup and owner pages
//   3202  voice webhooks on with fixture values, so a signed test call can wait on hold (no Twilio, no phone)
//   3208 and 3209  no environment variables, used only by the call screen spec (each has its own simulator rate limit)
//   3203  no environment variables, used only by the page-and-state walk for contrast and target-size checks
// Simulated data only. No real calls, texts, lookups, emails or pushes.

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

export const BARE_PORT = 3201;
export const CONFIGURED_PORT = 3200;
export const VOICE_PORT = 3202;
// A bare server only for the page-and-state walk (e2e/states.ts), which plays several simulator calls per run.
// Its own process keeps it off the simulator rate limit (30 a minute per client) the other specs share.
export const STATES_PORT = 3203;
// The pitch page makes 7 simulator requests per play-through (limit 30 a minute per client). Each pitch spec width and the
// pitch page states get their own bare server, so that budget is never shared with another spec.
export const PITCH_WIDE_PORT = 3204;
export const PITCH_NARROW_PORT = 3205;
export const PITCH_STATES_PORT = 3206;
// The fixed control bar check (task 30) loads the long scene 6 on its own server, so it does not use the narrow spec's request budget.
export const PITCH_CONTROLS_PORT = 3207;
// The call screen specs (task 46 to 48) play several simulator calls per run. Two bare servers keep each one under the simulator rate limit (30 a minute per client).
export const CALL_PHONE_PORT = 3208;
export const CALL_WIDE_PORT = 3209;
// The link guard, practice and email check specs (tasks 52 to 54) each have their own bare server, so the simulator rate limit is never shared.
export const LINK_PORT = 3210;
export const PRACTICE_PORT = 3211;
export const EMAIL_PORT = 3212;
// The owner desk views spec (Requirement 37) has its own bare server, so the demo desk's request limit is never shared.
export const DESK_PORT = 3213;
// The compact real desk spec (Requirement 38.14) has its own voice-enabled server, so no other spec's call is ever on its desk.
export const COMPACT_PORT = 3214;
// Its own owner data file, removed when the server starts, so the calls other specs stored in data/owner.json are not on this desk.
const COMPACT_OWNER_FILE = join(tmpdir(), 'ghost-operator-e2e-compact-owner.json');
export const E2E_TWILIO_TOKEN = 'e2e-twilio-token-fixture';
export const E2E_OWNER_KEY = 'e2e-owner-key-fixture';
export const E2E_LINK_SECRET = 'e2e-link-secret-fixture-not-real-0001';
export const E2E_GHOST_NUMBER = '+14045550199';
// The Your voice test records into this folder, never into the repo.
export const E2E_VOICE_DIR = join(tmpdir(), 'ghost-operator-e2e-voice');

// Most specs were written for the full view with the Decision log first. A new owner gets the simple view (Requirement 37.1), so
// these specs start with the device already set to the full view and the Decision log tab, the way a returning helper's
// browser would be. e2e/desk-views.spec.ts clears this to test what a new owner sees.
const ALL_PORTS = [BARE_PORT, CONFIGURED_PORT, VOICE_PORT, STATES_PORT, CALL_PHONE_PORT, CALL_WIDE_PORT, LINK_PORT, EMAIL_PORT];
export const FULL_VIEW_STATE = {
  cookies: [],
  origins: ALL_PORTS.map((port) => ({
    origin: `http://localhost:${port}`,
    localStorage: [
      { name: 'ghost-desk-view', value: 'full' },
      { name: 'ghost-desk-tab', value: 'log' },
    ],
  })),
};

const serverCommand = 'node node_modules/tsx/dist/cli.mjs src/server/index.ts';

// Blank values stop anything set on this machine from leaking into the bare server.
const BLANK: Record<string, string> = {
  OWNER_KEY: '', OWNER_LINK_SECRET: '', OWNER_DATA_FILE: '', GHOST_OPERATOR_NUMBER: '',
  TWILIO_ACCOUNT_SID: '', TWILIO_AUTH_TOKEN: '', FTC_API_KEY: '', SCAM_WATCH_FEED_URL: '',
  SCAM_WATCH_FEED_FILE: '', PUBLIC_BASE_URL: '', EXCHANGE_DATA_FILE: '', EXCHANGE_INSTALL_KEYS: '',
  EXCHANGE_PUBLISH_KEY: '', SMS_REPLIES_ENABLED: 'false', VOICE_DATA_DIR: '', MIMIC_MODE: '',
};

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
    storageState: FULL_VIEW_STATE,
  },
  webServer: [
    {
      command: serverCommand,
      url: `http://localhost:${VOICE_PORT}/health`,
      env: {
        ...BLANK,
        PORT: String(VOICE_PORT),
        OWNER_KEY: E2E_OWNER_KEY,
        // A fixture secret, so the call screen spec can sign a review link like the one in an alert.
        OWNER_LINK_SECRET: E2E_LINK_SECRET,
        GHOST_OPERATOR_NUMBER: E2E_GHOST_NUMBER,
        TWILIO_AUTH_TOKEN: E2E_TWILIO_TOKEN,
        PUBLIC_BASE_URL: `http://localhost:${VOICE_PORT}`,
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `node -e "require('node:fs').rmSync(process.env.OWNER_DATA_FILE,{force:true})" && ${serverCommand}`,
      url: `http://localhost:${COMPACT_PORT}/health`,
      env: {
        ...BLANK,
        PORT: String(COMPACT_PORT),
        OWNER_DATA_FILE: COMPACT_OWNER_FILE,
        OWNER_KEY: E2E_OWNER_KEY,
        OWNER_LINK_SECRET: E2E_LINK_SECRET,
        GHOST_OPERATOR_NUMBER: E2E_GHOST_NUMBER,
        TWILIO_AUTH_TOKEN: E2E_TWILIO_TOKEN,
        PUBLIC_BASE_URL: `http://localhost:${COMPACT_PORT}`,
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${STATES_PORT}/health`,
      env: { ...BLANK, PORT: String(STATES_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${PITCH_WIDE_PORT}/health`,
      env: { ...BLANK, PORT: String(PITCH_WIDE_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${PITCH_NARROW_PORT}/health`,
      env: { ...BLANK, PORT: String(PITCH_NARROW_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${PITCH_CONTROLS_PORT}/health`,
      env: { ...BLANK, PORT: String(PITCH_CONTROLS_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${PITCH_STATES_PORT}/health`,
      env: { ...BLANK, PORT: String(PITCH_STATES_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${CALL_PHONE_PORT}/health`,
      env: { ...BLANK, PORT: String(CALL_PHONE_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${CALL_WIDE_PORT}/health`,
      env: { ...BLANK, PORT: String(CALL_WIDE_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },    {
      command: serverCommand,
      url: `http://localhost:${LINK_PORT}/health`,
      env: { ...BLANK, PORT: String(LINK_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${PRACTICE_PORT}/health`,
      env: { ...BLANK, PORT: String(PRACTICE_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${EMAIL_PORT}/health`,
      env: { ...BLANK, PORT: String(EMAIL_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },    {
      command: serverCommand,
      url: `http://localhost:${DESK_PORT}/health`,
      env: { ...BLANK, PORT: String(DESK_PORT), DEMO_REQUESTS_PER_MINUTE: '100000', DEMO_MAX_SESSIONS: '100000' },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${BARE_PORT}/health`,
      env: { ...BLANK, PORT: String(BARE_PORT) },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: serverCommand,
      url: `http://localhost:${CONFIGURED_PORT}/health`,
      env: { ...BLANK, PORT: String(CONFIGURED_PORT), OWNER_KEY: E2E_OWNER_KEY, GHOST_OPERATOR_NUMBER: E2E_GHOST_NUMBER, VOICE_DATA_DIR: E2E_VOICE_DIR },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
