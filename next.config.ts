import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite (the e2e-only test database, #20) loads its WebAssembly and data
  // files from its own package folder, so Next must not bundle it.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
