import { defineConfig } from "vitest/config";

// Vite builds the front end pages to dist/. Vitest reuses this config for the
// test runner (the `test` field below). The real owner, setup and simulator
// pages arrive in later tasks.
export default defineConfig({
  build: {
    outDir: "dist",
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
