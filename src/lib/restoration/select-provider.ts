import { z } from "zod";
import { FakeProvider } from "./fake-provider";
import { PROVIDER_NAMES, type ProviderName } from "./provider-names";
import { parseReplicateEnv, ReplicateProvider } from "./replicate-provider";
import { parseSelfhostedEnv, SelfhostedProvider } from "./selfhosted-provider";
import type { RestorationProvider } from "./types";

const envSchema = z.object({
  RESTORATION_PROVIDER: z.enum(PROVIDER_NAMES).default("replicate"),
});

type Env = Record<string, string | undefined>;

/** Add a factory here when a provider adapter lands. */
const FACTORIES: Partial<
  Record<ProviderName, (env: Env) => RestorationProvider>
> = {
  // FAKE_PROVIDER_FAIL_EVERY_FIRST=1 is set only by the e2e provider-failure
  // server (playwright.config.ts, #20).
  fake: (env) =>
    new FakeProvider({
      failFirstAttempt: env.FAKE_PROVIDER_FAIL_EVERY_FIRST === "1",
    }),
  replicate: (env) => new ReplicateProvider(parseReplicateEnv(env)),
  selfhosted: (env) => new SelfhostedProvider(parseSelfhostedEnv(env)),
};

/** The adapter new jobs start with. Throws if RESTORATION_PROVIDER is unknown. */
export function configuredProviderName(env: Env): ProviderName {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `RESTORATION_PROVIDER must be one of ${PROVIDER_NAMES.join(", ")}`,
    );
  }
  return parsed.data.RESTORATION_PROVIDER;
}

/** The adapter a stored job was started with, so a provider switch can't strand it. */
export function selectProviderByName(
  name: ProviderName,
  env: Env,
): RestorationProvider {
  const factory = FACTORIES[name];
  if (!factory) throw new Error(`${name} provider is not implemented yet`);
  return factory(env);
}

export function selectProvider(env: Env): RestorationProvider {
  return selectProviderByName(configuredProviderName(env), env);
}
