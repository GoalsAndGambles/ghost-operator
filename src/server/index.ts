// Minimal HTTP server entry. Later tasks add Twilio webhooks, the owner API
// and the built pages. For now it only answers a health route so the smoke
// test can confirm the server boots and routes requests.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { argv } from "node:process";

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

export function requestHandler(req: IncomingMessage, res: ServerResponse): void {
  if (req.method === "GET" && req.url === HEALTH_PATH) {
    handleHealth(res);
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: false, error: "not found" }));
}

export interface StartedServer {
  readonly port: number;
  readonly close: () => Promise<void>;
}

export function startServer(port = 0): Promise<StartedServer> {
  const server = createServer(requestHandler);
  return new Promise<StartedServer>((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, () => {
      const address = server.address();
      const resolvedPort =
        typeof address === "object" && address !== null ? address.port : port;
      resolve({
        port: resolvedPort,
        close: () =>
          new Promise<void>((resolveClose, rejectClose) => {
            server.close((err) => (err ? rejectClose(err) : resolveClose()));
          }),
      });
    });
  });
}

const entry = argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  void startServer(Number(process.env.PORT ?? 3000)).then(({ port }) => {
    console.log(`ghost-operator listening on http://localhost:${port}`);
  });
}
