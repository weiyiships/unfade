import path from "node:path";
import { z } from "zod";
import type { DbClient } from "./types";

// The test-only database (#20): in-memory PGlite with every committed
// migration applied, the same setup as setupTestDb(). It lets the dev server
// run the e2e tests with no Neon database. Never used in production.

type Env = Record<string, string | undefined>;

const DRIVERS = ["neon", "pglite"] as const;
export type DatabaseDriver = (typeof DRIVERS)[number];

const envSchema = z.object({
  DATABASE_DRIVER: z.enum(DRIVERS).default("neon"),
});

const NOT_ALLOWED =
  "DATABASE_DRIVER=pglite is for local and CI tests only, never production or Vercel.";

/** Which database the app uses. Throws if DATABASE_DRIVER is unknown. */
export function databaseDriver(env: Env): DatabaseDriver {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`DATABASE_DRIVER must be one of ${DRIVERS.join(", ")}`);
  }
  return parsed.data.DATABASE_DRIVER;
}

/** Throws in a production build or on any Vercel deployment. */
export function assertTestDriverAllowed(env: Env): void {
  if (env.NODE_ENV === "production" || env.VERCEL) throw new Error(NOT_ALLOWED);
}

type Started = { db: DbClient; close: () => Promise<void> };

// Kept on globalThis: Next can load this module more than once in one dev
// server (instrumentation and each route bundle), and they must share it.
const KEY = Symbol.for("unfade.testDatabase");
type Holder = { [KEY]?: { started?: Started; starting: Promise<Started> } };
const holder = globalThis as Holder;

async function create(): Promise<Started> {
  // Imported here, not at the top, so nothing outside tests loads PGlite.
  const [{ PGlite }, { drizzle }, { migrate }, schema] = await Promise.all([
    import("@electric-sql/pglite"),
    import("drizzle-orm/pglite"),
    import("drizzle-orm/pglite/migrator"),
    import("./schema"),
  ]);
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, {
    migrationsFolder: path.join(process.cwd(), "drizzle"),
  });
  return { db, close: () => client.close() };
}

/** Starts the test database once per process; later calls get the same one. */
export async function startTestDatabase(
  env: Env = process.env,
): Promise<DbClient> {
  assertTestDriverAllowed(env);
  if (!holder[KEY]) {
    const entry: NonNullable<Holder[typeof KEY]> = { starting: create() };
    holder[KEY] = entry;
    entry.starting
      .then((started) => (entry.started = started))
      .catch(() => {
        if (holder[KEY] === entry) delete holder[KEY];
      });
  }
  return (await holder[KEY].starting).db;
}

/** The started test database. Throws if it isn't ready yet. */
export function testDatabase(): DbClient {
  const started = holder[KEY]?.started;
  if (!started) {
    throw new Error(
      "The test database isn't started. src/instrumentation.ts starts it when DATABASE_DRIVER=pglite.",
    );
  }
  return started.db;
}

/** Closes and forgets the test database (unit tests only). */
export async function stopTestDatabase(): Promise<void> {
  const entry = holder[KEY];
  if (!entry) return;
  delete holder[KEY];
  const started = await entry.starting.catch(() => undefined);
  await started?.close();
}
