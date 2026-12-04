// HTTP server entry. It serves the health route, the owner API, the judge
// simulator API, the Twilio voice and text webhooks and the built pages from dist/.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { argv } from "node:process";
import { randomBytes } from "node:crypto";
import { handleOwnerRoute, type OwnerDeps } from "./owner-routes.js";
import { createRateLimiter } from "./rate-limit.js";
import { createOwnerStore, type OwnerStore } from "./store.js";
import { clientKey, envValue, sendJson, setClientKey, trustProxyFromEnv } from "./http-util.js";
import { createRetentionJob } from "./retention-job.js";
import { retentionDaysFromEnv } from "../owner/retention.js";
import { securityHeaders } from "./security-headers.js";
import { createSimRoutes } from "./simulator.js";
import { createSetupRoutes } from "./setup-route.js";
import { createDemoRoutes, type DemoDeskLimits } from "./demo-desk.js";
import { createLinkRoutes } from "./link-routes.js";
import { createPracticeRoutes } from "./practice.js";
import { createSmsRoutes } from "./sms-route.js";
import { createLookupsFromEnv, type LookupSet } from "../lookup/index.js";
import { loadBadDomains } from "../lookup/domain-list.js";
import { NO_REPLIES, smsReplyConfigFromEnv, type SmsReplyConfig, type SmsSender } from "../owner/sms-reply.js";
import { callerTextConfigFromEnv, callerTextGap, type CallerTextDeps } from "../owner/caller-text-check.js";
import { getSettings } from "../owner/settings.js";
import { notifyOwnerBySms, ownerSmsConfigFromEnv, ownerSmsGap, type OwnerSmsConfig, type OwnerSmsSender } from "../owner/owner-sms.js";
import type { Alerter } from "../owner/alerts.js";
import { createCapTracker, limitsFromEnv, type CapTracker } from "./caps.js";
import { abuseLimitsFromEnv, createSafetyMeters, DEFAULT_ABUSE_LIMITS, safetyRows, type AbuseLimits, type SafetyMeters } from "./abuse-limits.js";
import { createVoiceRoutes } from "./voice-route.js";
import { createCallFlow } from "../telephony/flow.js";
import { mimicOnFromEnv, telephonyConfigFromEnv, type TelephonyConfig } from "../telephony/config.js";
import type { SpoofConfig } from "../telephony/lookups.js";
import { createTwilioRest, type TwilioRest } from "../telephony/rest.js";
import { loadCarrierTags, loadNanpaTable, loadSpoofWatchList } from "../lookup/spoof-config.js";
import { normalizeNumber } from "../owner/lists.js";
import { createCommandRunner, MAX_COMMANDS_PER_HOUR, COMMAND_WINDOW_MS, type OwnerMailer } from "../owner/command-runner.js";
import { loadStallBank } from "../decoy/stall-load.js";
import type { StallBank } from "../decoy/stall.js";
import type { NetworkSource } from "../lookup/network.js";
import { alertChannelsFromEnv, buildAlerterFromEnv, createMailSender, type MailSender } from "./alert-providers.js";
import { createTrustedRoutes, createTrustedService } from "./trusted-routes.js";
import { createShortLinker } from "../owner/short-links.js";
import { createShortLinkRoute, SHORT_LINK_LIMIT_PER_MINUTE } from "./short-link-routes.js";
import { createUsageAlertRoute, USAGE_ALERT_PATH } from "./usage-alert-route.js";
import { createMemoryVoiceStore, createFileVoiceStore, type VoiceStore } from "./voice-store.js";
import { createClipRoute, createMimicClipUrl, CLIP_PREFIX } from "./clip-url.js";
import { createExchange, createExchangeStore, parseInstallKeys, seedSimulated, type Exchange, type ExchangeStore } from "./exchange.js";

export interface HealthResponse {
  readonly ok: true;
  readonly service: string;
  readonly time: string;
}

const HEALTH_PATH = "/health";
const SERVICE_NAME = "ghost-operator";

export function handleHealth(res: ServerResponse): void {
  const body: HealthResponse = {
    ok: true,
    service: SERVICE_NAME,
    time: new Date().toISOString(),
  };
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

const SECURITY_HEADERS: Readonly<Record<string, string>> = securityHeaders();


// Serve a built file from staticDir. The path is resolved and checked so it
// cannot leave the directory.
export function serveStatic(staticDir: string, urlPath: string, res: ServerResponse): boolean {
  const rel = urlPath === "/" ? "/index.html" : urlPath;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    return false;
  }
  const root = resolve(staticDir);
  const full = resolve(join(root, normalize(decoded)));
  if (full !== root && !full.startsWith(root + sep)) return false;
  if (!existsSync(full) || !statSync(full).isFile()) return false;
  const type = CONTENT_TYPES[extname(full)];
  if (type === undefined) return false;
  res.writeHead(200, { "content-type": type, ...SECURITY_HEADERS });
  res.end(readFileSync(full));
  return true;
}

// A browser that asks for a page (Accept: text/html) gets the friendly 404 page.
// Everything else, such as a script or an API client, keeps the JSON 404.
export function serveNotFoundPage(staticDir: string, accept: string | undefined, res: ServerResponse): boolean {
  if (accept === undefined || !accept.includes("text/html")) return false;
  const file = join(resolve(staticDir), "404.html");
  if (!existsSync(file)) return false;
  res.writeHead(404, { "content-type": CONTENT_TYPES[".html"] as string, ...SECURITY_HEADERS });
  res.end(readFileSync(file));
  return true;
}

export interface AppOptions {
  readonly store?: OwnerStore;
  readonly linkSecret?: string;
  readonly ownerKey?: string;
  readonly now?: () => number;
  // The Ghost Operator phone number shown in the setup wizard (GHOST_OPERATOR_NUMBER).
  readonly ghostNumber?: string;
  readonly staticDir?: string;
  // TRUST_PROXY=on: rate limit on the last X-Forwarded-For entry (the one the host proxy added). Off by default.
  readonly trustProxy?: boolean;
  // RETENTION_DAYS. When set, old calls, transcripts, decisions and texts are deleted at start and once a day.
  readonly retentionDays?: number;
  // Text screening (task 8). The SMS webhook is off until both of these are set.
  readonly twilioAuthToken?: string;
  readonly publicBaseUrl?: string;
  readonly smsConfig?: SmsReplyConfig;
  readonly smsSender?: SmsSender;
  // The owner text alert (Requirement 35.17). Off unless the config says on; with no sender nothing can leave.
  readonly ownerSms?: OwnerSmsConfig;
  readonly ownerSmsSender?: OwnerSmsSender;
  // The caller text check (Requirement 36.8). Off unless the config says on and a sender exists; no sender is built in.
  readonly callerText?: CallerTextDeps;
  // Which alert channels exist on this server, for the owner desk (Requirement 37.14). Without it the desk assumes push only when a VAPID key is set.
  readonly alertChannels?: { readonly push: boolean; readonly email: boolean };
  readonly lookups?: LookupSet;
  readonly allowLookup?: () => boolean;
  readonly alerter?: Alerter;
  // The VAPID public key the owner page uses to turn on call alerts. Not a secret.
  readonly vapidPublicKey?: string;
  readonly badDomains?: ReadonlySet<string>;
  // Scam Exchange (task 16). With none given, an in-memory Exchange with simulated demo data is used.
  readonly exchange?: Exchange;
  // Voice calls (task 5). The webhooks are off until TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL are set.
  // Settings other than those two (HOLD_KEYPRESS, DECOY_MODE, OWNER_PHONE_NUMBER, HOLD_MUSIC_URL).
  readonly telephony?: Partial<Pick<TelephonyConfig, 'holdKeypress' | 'decoyOn' | 'ownerNumber' | 'holdMusicUrl'>>;
  readonly rest?: TwilioRest;
  readonly caps?: CapTracker;
  // Abuse and spend caps (Requirement 43): the limits and the counters that hold the counts. With none, the defaults and new counters.
  readonly limits?: AbuseLimits;
  readonly meters?: SafetyMeters;
  readonly spoof?: SpoofConfig;
  readonly networkSource?: NetworkSource;
  readonly lookupTimeoutMs?: number;
  readonly schedule?: (ms: number, fn: () => void) => () => void;
  // The approved decoy lines (config/stall-bank.json). With none, decoy mode cannot start.
  readonly stallBank?: StallBank;
  // The owner's consent and voice clips (task 13). With none, an in-memory store is used.
  readonly voiceStore?: VoiceStore;
  // MIMIC_MODE=on. Off by default. Clips play only with this on, a consent record and the clip for the line.
  readonly mimicOn?: boolean;
  // OWNER_NAME: the owner's first name, so a caller who names the owner counts as grounded in the
  // voice bot check (Requirement 20.1). Optional. With none, the check works as before.
  readonly ownerName?: string;
  // LIVE_GUARD. The live call guard (task 21) can run only when this is exactly "true" and the owner setting is on.
  readonly liveGuardEnv?: string;
  // Sends the trusted contact's emails (task 22) over the alert email channel. Absent means none can be sent.
  readonly mailSender?: MailSender;
  // The mail channel for the spend alarm only (Requirement 43.10), outside the alert email count. Defaults to mailSender.
  readonly usageMail?: MailSender;
  // The owner's own email address (ALERT_EMAIL_TO). With the mail sender it carries the result of a text command (Requirement 41.9).
  readonly ownerEmail?: string;
  // Judge demo desk limits (sessions, lifetime, sizes, request rate). The defaults suit a public host.
  readonly demoDesk?: DemoDeskLimits;
  // Extra route handlers (the judge simulator registers here). Return true when handled.
  readonly extraRoutes?: readonly ((req: IncomingMessage, res: ServerResponse, path: string) => Promise<boolean>)[];
}

// The default Exchange lives in memory, holds only simulated demo data, has no
// install keys (so nothing can be written) and has no publish key.
function defaultExchange(now: () => number, ownerKey: string | undefined): Exchange {
  const store: ExchangeStore = createExchangeStore();
  seedSimulated(store, now());
  return createExchange({
    store,
    now,
    ownerKey,
    readLimiter: createRateLimiter(120, 60_000),
    writeLimiter: createRateLimiter(60, 60_000),
  });
}

const DEFAULT_STATIC_DIR = fileURLToPath(new URL("../../dist", import.meta.url));

export function createRequestHandler(options: AppOptions = {}) {
  const now = options.now ?? Date.now;
  const ownerStore = options.store ?? createOwnerStore();
  // With no secret set, links only work until the process restarts.
  const linkSecret = options.linkSecret ?? randomBytes(32).toString("hex");
  const exchange = options.exchange ?? defaultExchange(now, options.ownerKey);
  const caps = options.caps ?? createCapTracker();
  const limits = options.limits ?? DEFAULT_ABUSE_LIMITS;
  const meters = options.meters ?? createSafetyMeters(limits);
  const telephony: TelephonyConfig = {
    authToken: options.twilioAuthToken,
    publicBaseUrl: options.publicBaseUrl,
    ghostNumber: options.ghostNumber === undefined ? undefined : (normalizeNumber(options.ghostNumber) ?? undefined),
    holdKeypress: options.telephony?.holdKeypress ?? "during",
    decoyOn: options.telephony?.decoyOn ?? false,
    ownerNumber: options.telephony?.ownerNumber,
    holdMusicUrl: options.telephony?.holdMusicUrl,
  };
  const voiceStore = options.voiceStore ?? createMemoryVoiceStore();
  const mimicClipUrl = createMimicClipUrl({ on: options.mimicOn === true, store: voiceStore, secret: linkSecret, publicBaseUrl: options.publicBaseUrl, now });
  const clipRoute = createClipRoute({ store: voiceStore, secret: linkSecret, now });
  const clipLimiter = createRateLimiter(600, 60_000);
  const trusted = createTrustedService({ store: ownerStore, mail: options.mailSender, linkSecret, publicBaseUrl: options.publicBaseUrl, now });
  const trustedRoutes = createTrustedRoutes(trusted, createRateLimiter(30, 60_000), now);
  // Short links for the owner alerts (Requirement 39). The codes are saved in the owner file with the calls they open.
  const shortLinks = createShortLinker(ownerStore, now);
  const shortLinkRoute = createShortLinkRoute({ store: ownerStore, linkSecret, now, limiter: createRateLimiter(SHORT_LINK_LIMIT_PER_MINUTE, 60_000), publicBaseUrl: options.publicBaseUrl });
  const callFlow = createCallFlow({
    config: telephony,
    store: ownerStore,
    now,
    caps,
    limits,
    meters,
    linkSecret,
    lookups: options.lookups,
    // The Scam Exchange is asked in this process, so there is no network hop (Requirement 15.3).
    networkSource: options.networkSource ?? (async (number) => exchange.numberView(number)),
    allowLookup: options.allowLookup,
    lookupTimeoutMs: options.lookupTimeoutMs,
    spoof: options.spoof,
    schedule: options.schedule,
    stallBank: options.stallBank,
    mimicClipUrl,
    ownerName: options.ownerName,
    rest: options.rest,
    alerter: options.alerter,
    shortLinks,
    guardEnv: options.liveGuardEnv,
    callerText: options.callerText,
    onGuardHit: (call, hit) => void trusted.notifyGuard(call, hit).catch(() => undefined),
    onBlocked: (call) => void trusted.notifyBlock(call).catch(() => undefined),
    onScreened:
      options.ownerSms === undefined
        ? undefined
        : (call) =>
          !getSettings(ownerStore.get()).ownerSmsAlerts
            ? undefined
            : void notifyOwnerBySms(
              { config: options.ownerSms as OwnerSmsConfig, sender: options.ownerSmsSender, store: ownerStore, linkSecret, baseUrl: options.publicBaseUrl ?? "", now, shortLinks, textTo: telephony.ghostNumber },
              call,
            ).catch(() => undefined),
  });
  const deps: OwnerDeps = {
    store: ownerStore,
    linkSecret,
    // The owner's decision on the review card acts on the live call.
    onDecision: (callId, action) => callFlow.onOwnerDecision(callId, action),
    endCall: (callId) => callFlow.endCall(callId),
    liveGuardEnv: options.liveGuardEnv,
    trusted,
    ownerKey: options.ownerKey,
    now,
    limiter: createRateLimiter(60, 60_000),
    dashLimiter: createRateLimiter(60, 60_000),
    lookups: options.lookups,
    allowLookup: options.allowLookup,
    smsConfig: options.smsConfig ?? NO_REPLIES,
    badDomains: options.badDomains,
    vapidPublicKey: options.vapidPublicKey,
    voice: voiceStore,
    stallBank: options.stallBank,
    mimicOn: options.mimicOn === true,
    ghostNumber: telephony.ghostNumber,
    alertChannels: options.alertChannels ?? { push: options.vapidPublicKey !== undefined, email: false },
    ownerSmsMissing: options.ownerSms === undefined ? 'It needs OWNER_SMS_ALERTS=true.' : ownerSmsGap(options.ownerSms, options.ownerSmsSender !== undefined),
    callerTextMissing: options.callerText === undefined ? 'It needs CALLER_TEXT_CHECK=true.' : callerTextGap(options.callerText.config, options.callerText.sender !== undefined),
    ownerName: options.ownerName,
    safety: () => safetyRows(meters, caps, limits, now()),
  };
  const staticDir = options.staticDir ?? DEFAULT_STATIC_DIR;
  // The judge simulator is always on and needs no environment variable.
  // Owner text commands (Requirement 41). Inbound only: the result goes to the owner by email, behind the Email alerts switch.
  // With no owner number set, no text is a command.
  const ownerNumber = options.telephony?.ownerNumber === undefined ? undefined : (normalizeNumber(options.telephony.ownerNumber) ?? undefined);
  const ownerEmail = options.ownerEmail?.trim();
  const ownerMail: OwnerMailer | undefined =
    options.mailSender === undefined || ownerEmail === undefined || ownerEmail === ""
      ? undefined
      : {
        available: () => getSettings(ownerStore.get()).emailAlerts,
        async send(subject, text) {
          if (!getSettings(ownerStore.get()).emailAlerts) return false;
          await options.mailSender?.send(ownerEmail, { subject, text });
          return true;
        },
      };
  const commands =
    ownerNumber === undefined
      ? undefined
      : createCommandRunner({
        store: ownerStore,
        now,
        onDecision: (callId, action) => callFlow.onOwnerDecision(callId, action),
        mail: ownerMail,
        limiter: createRateLimiter(MAX_COMMANDS_PER_HOUR, COMMAND_WINDOW_MS),
        replyConfig: options.smsConfig ?? NO_REPLIES,
        sender: options.smsSender,
        ghostNumber: telephony.ghostNumber,
        ownerNumber,
      });
  const smsRoutes = createSmsRoutes({
    ownerNumber,
    commands,
    store: deps.store,
    now,
    limiter: createRateLimiter(120, 60_000),
    senderMeter: meters.textsHour,
    authToken: options.twilioAuthToken,
    publicBaseUrl: options.publicBaseUrl,
    replyConfig: options.smsConfig ?? NO_REPLIES,
    sender: options.smsSender,
    lookups: options.lookups,
    allowLookup: options.allowLookup,
    alerter: options.alerter,
    badDomains: options.badDomains,
  });
  const voiceRoutes = createVoiceRoutes({
    flow: callFlow,
    limiter: createRateLimiter(600, 60_000),
    now,
    authToken: options.twilioAuthToken,
    publicBaseUrl: options.publicBaseUrl,
  });
  // The demo desk is given no store, lookups, Twilio client or key: see demo-desk.ts.
  const demoRoutes = createDemoRoutes({ now, stallBank: options.stallBank, limits: options.demoDesk });
  const staticRoot = options.staticDir ?? DEFAULT_STATIC_DIR;
  // The link guard (Requirement 29): the check page gate, the JSON check and the share target.
  const linkRoutes = createLinkRoutes({
    real: { secret: linkSecret, store: ownerStore, now, badDomains: options.badDomains },
    ownerKey: options.ownerKey,
    demo: demoRoutes.linkContext,
    limiter: createRateLimiter(60, 60_000),
    serveCheckPage: (res) => serveStatic(staticRoot, "/check.html", res),
  });
  const usageRoute = createUsageAlertRoute({
    now,
    limiter: createRateLimiter(30, 60_000),
    authToken: options.twilioAuthToken,
    publicBaseUrl: options.publicBaseUrl,
    mail: options.usageMail ?? options.mailSender,
    ownerEmail: options.ownerEmail,
  });
  // Routes that had no limit of their own share one per-address limit (Requirement 43.12).
  const publicOk = (req: IncomingMessage, res: ServerResponse): boolean => {
    if (meters.publicMinute.take(clientKey(req), now())) return true;
    sendJson(res, 429, { ok: false, error: "too many requests" });
    return false;
  };
  const extra = [createSimRoutes(createRateLimiter(30, 60_000), now), createPracticeRoutes(createRateLimiter(30, 60_000), now), createSetupRoutes(options.ghostNumber, publicOk), demoRoutes, ...(options.extraRoutes ?? [])];

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      setClientKey(req, options.trustProxy === true);
      // Set first, so JSON, XML, static and error responses all carry them.
      for (const [name, value] of Object.entries(securityHeaders(options.publicBaseUrl))) res.setHeader(name, value);
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      if (req.method === "GET" && path === HEALTH_PATH) {
        if (!publicOk(req, res)) return;
        handleHealth(res);
        return;
      }
      if (path === USAGE_ALERT_PATH) {
        if (await usageRoute(req, res, path)) return;
      }
      if (path.startsWith("/exchange/")) {
        if (await exchange.handle(req, res, path)) return;
        sendJson(res, 404, { ok: false, error: "not found" });
        return;
      }
      if (path.startsWith(CLIP_PREFIX)) {
        if (!clipLimiter.take("clip:" + clientKey(req), now())) {
          sendJson(res, 429, { ok: false, error: "too many requests" });
          return;
        }
        clipRoute(req, res, path);
        return;
      }
      if (path.startsWith("/voice/")) {
        if (await voiceRoutes(req, res, path)) return;
        sendJson(res, 404, { ok: false, error: "not found" });
        return;
      }
      if (path.startsWith("/trusted/")) {
        if (await trustedRoutes(req, res, path)) return;
        sendJson(res, 404, { ok: false, error: "not found" });
        return;
      }
      if (path.startsWith("/sms/")) {
        if (await smsRoutes(req, res, path)) return;
        sendJson(res, 404, { ok: false, error: "not found" });
        return;
      }
      if (path === "/check.html" || path === "/share" || path === "/api/link/check") {
        if (await linkRoutes(req, res, path)) return;
      }
      if (shortLinkRoute(req, res, path)) return;
      if (path.startsWith("/api/")) {
        if (await handleOwnerRoute(deps, req, res, path)) return;
        for (const route of extra) {
          if (await route(req, res, path)) return;
        }
        if (!publicOk(req, res)) return;
        sendJson(res, 404, { ok: false, error: "not found" });
        return;
      }
      if (!publicOk(req, res)) return;
      if (req.method === "GET" && serveStatic(staticDir, path, res)) return;
      if (req.method === "GET" && serveNotFoundPage(staticDir, req.headers.accept, res)) return;
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "not found" }));
    } catch {
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: "server error" });
      else res.end();
    }
  };
}

export interface StartedServer {
  readonly port: number;
  readonly close: () => Promise<void>;
}

export function startServer(port = 0, options: AppOptions = {}): Promise<StartedServer> {
  const handler = createRequestHandler(options);
  const stopRetention =
    options.retentionDays !== undefined && options.store !== undefined
      ? createRetentionJob({ store: options.store, days: options.retentionDays, now: options.now ?? Date.now }).start()
      : undefined;
  const server = createServer((req, res) => {
    void handler(req, res);
  });
  return new Promise<StartedServer>((resolveStart, reject) => {
    server.on("error", reject);
    server.listen(port, () => {
      const address = server.address();
      const resolvedPort =
        typeof address === "object" && address !== null ? address.port : port;
      resolveStart({
        port: resolvedPort,
        close: () =>
          new Promise<void>((resolveClose, rejectClose) => {
            stopRetention?.();
            server.close((err) => (err ? rejectClose(err) : resolveClose()));
          }),
      });
    });
  });
}

// A variable left blank in a hosting dashboard counts as not set.
export { envValue };

// OWNER_NAME, trimmed. A blank or missing value means no owner name.
// A whole number above zero, or undefined.
function positiveInt(raw: string | undefined): number | undefined {
  const n = Number(raw);
  return raw !== undefined && Number.isInteger(n) && n > 0 ? n : undefined;
}

export function ownerNameFromEnv(env: Readonly<Record<string, string | undefined>>): string | undefined {
  return envValue(env, "OWNER_NAME")?.trim();
}

const entry = argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  const env = process.env;
  const caps = createCapTracker(limitsFromEnv(env));
  // Abuse and spend caps (Requirement 43): one set of limits and counters, shared by the call flow, the alerts, texts and the desk.
  const limits = abuseLimitsFromEnv(env);
  const meters = createSafetyMeters(limits);
  const badDomains = loadBadDomains();
  const exchangeFile = envValue(env, "EXCHANGE_DATA_FILE");
  const exchangeStore = createExchangeStore(exchangeFile);
  // Demo data is loaded when the Exchange is in memory only, or when asked for.
  if (exchangeFile === undefined || env["EXCHANGE_SEED_SIMULATED"] === "true") seedSimulated(exchangeStore, Date.now());
  const telephony = telephonyConfigFromEnv(env);
  const accountSid = envValue(env, "TWILIO_ACCOUNT_SID");
  const authToken = envValue(env, "TWILIO_AUTH_TOKEN");
  let rest: TwilioRest | undefined;
  try {
    rest = accountSid !== undefined && authToken !== undefined ? createTwilioRest({ accountSid, authToken }) : undefined;
  } catch {
    // A bad account id leaves the live Connect and redirect actions off. Calls still fall back to voicemail.
    rest = undefined;
  }
  const stallBankResult = loadStallBank();
  const watch = loadSpoofWatchList();
  const nanpa = loadNanpaTable();
  const carrierTags = loadCarrierTags();
  const exchange = createExchange({
    store: exchangeStore,
    now: Date.now,
    installKeys: parseInstallKeys(env["EXCHANGE_INSTALL_KEYS"]),
    publishKey: envValue(env, "EXCHANGE_PUBLISH_KEY"),
    ownerKey: envValue(env, "OWNER_KEY"),
    readLimiter: createRateLimiter(120, 60_000),
    writeLimiter: createRateLimiter(60, 60_000),
  });
  const ownerStore = createOwnerStore(envValue(env, "OWNER_DATA_FILE") ?? "data/owner.json");
  // Push first, then email. With no keys set there is no alerter and nothing is sent.
  const alerter = buildAlerterFromEnv(env, ownerStore, { budget: { meters } });
  void startServer(Number(env["PORT"] ?? 3000), {
    limits,
    meters,
    store: ownerStore,
    alerter,
    alertChannels: alertChannelsFromEnv(env),
    vapidPublicKey: envValue(env, "VAPID_PUBLIC_KEY") !== undefined && envValue(env, "VAPID_PRIVATE_KEY") !== undefined ? envValue(env, "VAPID_PUBLIC_KEY") : undefined,
    linkSecret: envValue(env, "OWNER_LINK_SECRET"),
    ownerKey: envValue(env, "OWNER_KEY"),
    exchange,
    ghostNumber: envValue(env, "GHOST_OPERATOR_NUMBER"),
    twilioAuthToken: envValue(env, "TWILIO_AUTH_TOKEN"),
    publicBaseUrl: envValue(env, "PUBLIC_BASE_URL"),
    // Replies stay off unless all three SMS variables are set. No sender exists in this build.
    smsConfig: smsReplyConfigFromEnv(env),
    // The owner text alert stays off unless OWNER_SMS_ALERTS=true and the rest of its settings are set. No sender exists in this build.
    ownerSms: ownerSmsConfigFromEnv(env),
  // Test servers only: a higher request limit for the demo desk, so a repeated end to end run is not cut off. Unset in real use.
  ...(positiveInt(env["DEMO_REQUESTS_PER_MINUTE"]) !== undefined || positiveInt(env["DEMO_MAX_SESSIONS"]) !== undefined
    ? { demoDesk: { ...(positiveInt(env["DEMO_REQUESTS_PER_MINUTE"]) === undefined ? {} : { requestsPerMinute: positiveInt(env["DEMO_REQUESTS_PER_MINUTE"]) }), ...(positiveInt(env["DEMO_MAX_SESSIONS"]) === undefined ? {} : { maxSessions: positiveInt(env["DEMO_MAX_SESSIONS"]) }) } }
    : {}),
  // The caller text check stays off unless CALLER_TEXT_CHECK=true and the rest of its settings are set. No sender exists in this build.
  callerText: { config: callerTextConfigFromEnv(env) },
    lookups: createLookupsFromEnv(env),
    allowLookup: () => caps.tryConsume("lookups", 1, Date.now()),
    caps,
    rest,
    // A stall bank that fails the checker leaves decoy mode off, and calls are screened as usual.
    stallBank: stallBankResult.ok ? stallBankResult.bank : undefined,
    // Clips and consent are plain files here. On a host with no persistent disk they are lost on restart.
    voiceStore: createFileVoiceStore(envValue(env, "VOICE_DATA_DIR") ?? "data/voice"),
    mimicOn: mimicOnFromEnv(env["MIMIC_MODE"]),
    ownerName: ownerNameFromEnv(env),
    liveGuardEnv: env["LIVE_GUARD"],
    mailSender: createMailSender(env, { budget: { meters } }),
    usageMail: createMailSender(env),
    ownerEmail: envValue(env, "ALERT_EMAIL_TO"),
    trustProxy: trustProxyFromEnv(env["TRUST_PROXY"]),
    retentionDays: retentionDaysFromEnv(env["RETENTION_DAYS"]),
    telephony: {
      holdKeypress: telephony.holdKeypress,
      decoyOn: telephony.decoyOn,
      ownerNumber: telephony.ownerNumber,
      holdMusicUrl: telephony.holdMusicUrl,
    },
    spoof: {
      watch: watch.ok ? watch.value : undefined,
      nanpa: nanpa.ok ? nanpa.value : undefined,
      carrierTags: carrierTags.ok ? carrierTags.value : undefined,
    },
    badDomains: badDomains.ok ? badDomains.value : undefined,
  }).then(({ port }) => {
    console.log(`ghost-operator listening on http://localhost:${port}`);
  });
}
