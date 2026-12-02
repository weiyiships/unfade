import { defineConfig } from "drizzle-kit";
import { resolveDrizzleDatabaseUrl } from "./src/lib/db/drizzle-env";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: resolveDrizzleDatabaseUrl({
      cwd: process.cwd(),
      env: process.env,
      argv: process.argv,
    }),
  },
  strict: true,
});
