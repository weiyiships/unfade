import { defineConfig, devices } from "@playwright/test";

// End-to-end tests (#4, #20, CLAUDE.md testing strategy): mobile-first at
// 375px, against the dev server, fully offline. Each server runs on:
// - in-memory PGlite (DATABASE_DRIVER=pglite, src/lib/db/test-driver.ts),
// - the fake image store, with the browser's Blob uploads sent to the
//   test-only route /api/test/blob (src/lib/storage/fake-blob-api.ts),
// - the fake restoration provider.
// No test calls a real AI provider, real storage, or Neon.
//
// Own ports, so a `npm run dev` you already have open (with real env vars
// from .env.local) is never reused by mistake. localhost, not 127.0.0.1:
// Next.js dev treats 127.0.0.1 as a cross-origin request to its /_next/*
// assets and warns it will block that.
const PORT = 3100;
// A second server whose fake provider fails each photo's first restoration,
// for the provider-failure and retry spec only.
const FAILING_PORT = 3101;
const PROVIDER_FAILURE_SPEC = /provider-failure\.spec\.ts/;

const url = (port: number) => `http://localhost:${port}`;

function server(port: number, extraEnv: Record<string, string> = {}) {
  return {
    command: `npm run dev -- --port ${port}`,
    url: url(port),
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      DATABASE_DRIVER: "pglite",
      RESTORATION_PROVIDER: "fake",
      IMAGE_STORE: "fake",
      // Test-only values; they sign visitor cookies and fake upload tokens
      // in the e2e server processes and nowhere else.
      SESSION_SECRET: "e2e-only-session-secret-not-used-anywhere-else",
      BLOB_READ_WRITE_TOKEN:
        "vercel_blob_rw_e2estore_e2e-only-not-a-real-token",
      NEXT_PUBLIC_VERCEL_BLOB_API_URL: `${url(port)}/api/test/blob`,
      ...extraEnv,
    },
  };
}

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  // The dev server compiles each page on first visit, so the first tests
  // need more than the 30s default.
  timeout: 60_000,
  use: {
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 375, height: 812 },
    hasTouch: true,
  },
  projects: [
    {
      name: "mobile-375",
      testIgnore: PROVIDER_FAILURE_SPEC,
      use: { baseURL: url(PORT) },
    },
    {
      name: "mobile-375-provider-fails",
      testMatch: PROVIDER_FAILURE_SPEC,
      use: { baseURL: url(FAILING_PORT) },
    },
  ],
  webServer: [
    server(PORT),
    server(FAILING_PORT, {
      FAKE_PROVIDER_FAIL_EVERY_FIRST: "1",
      // Its own build folder: two dev servers can't share .next.
      NEXT_DIST_DIR: ".next-e2e-provider-fails",
    }),
  ],
});
