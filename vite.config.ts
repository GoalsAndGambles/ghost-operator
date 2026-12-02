import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Vite builds the front end pages to dist/. Vitest reuses this config for the
// test runner (the `test` field below). Pages: landing, owner desk, simulator.
export default defineConfig({
  build: {
    outDir: "dist",
    rollupOptions: {
      input: {
        index: resolve(__dirname, "index.html"),
        owner: resolve(__dirname, "owner.html"),
        simulator: resolve(__dirname, "simulator.html"),
        pitch: resolve(__dirname, "pitch.html"),
        setup: resolve(__dirname, "setup.html"),
        check: resolve(__dirname, "check.html"),
        practice: resolve(__dirname, "practice.html"),
        privacy: resolve(__dirname, "privacy.html"),
        notfound: resolve(__dirname, "404.html"),
      },
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});

