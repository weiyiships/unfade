import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite (the e2e-only test database, #20) loads its WebAssembly and data
  // files from its own package folder, so Next must not bundle it.
  serverExternalPackages: ["@electric-sql/pglite"],
  // ...and must not ship it either. Its dynamic import never runs in
  // production (test-driver.ts refuses there), but file tracing would still
  // copy about 16 MB of WebAssembly into every function that uses the database.
  outputFileTracingExcludes: {
    "*": ["node_modules/@electric-sql/pglite/**"],
  },
  // The second e2e dev server sets its own folder, since two dev servers
  // can't share .next (playwright.config.ts). Unset everywhere else.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
