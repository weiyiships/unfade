import { defineConfig, devices } from "@playwright/test";

// End-to-end tests (#4, CLAUDE.md testing strategy): mobile-first at 375px,
// against the dev server, with the fake restoration provider and image store
// so no test calls a real AI provider or real storage.
//
// Its own port, so a `npm run dev` you already have open (with real env vars
// from .env.local) is never reused by mistake.
const PORT = 3100;
// localhost, not 127.0.0.1: Next.js dev treats 127.0.0.1 as a cross-origin
// request to its /_next/* assets and warns it will block that.
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile-375",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 375, height: 812 },
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      RESTORATION_PROVIDER: "fake",
      IMAGE_STORE: "fake",
      // Test-only; signs visitor cookies in the e2e server process.
      SESSION_SECRET: "e2e-only-session-secret-not-used-anywhere-else",
    },
  },
});
