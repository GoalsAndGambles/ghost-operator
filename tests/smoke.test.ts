import { describe, expect, it } from "vitest";
import { startServer } from "../src/server/index";

describe("server health route", () => {
  it("responds ok on GET /health", async () => {
    const { port, close } = await startServer(0);
    try {
      const response = await fetch(`http://localhost:${port}/health`);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { ok: boolean; service: string };
      expect(body.ok).toBe(true);
      expect(body.service).toBe("ghost-operator");
    } finally {
      await close();
    }
  });
});
