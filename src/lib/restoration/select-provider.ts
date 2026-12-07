import { z } from "zod";
import { FakeProvider } from "./fake-provider";
import { parseReplicateEnv, ReplicateProvider } from "./replicate-provider";
import type { RestorationProvider } from "./types";

const PROVIDER_NAMES = ["fake", "replicate", "gemini"] as const;
type ProviderName = (typeof PROVIDER_NAMES)[number];

const envSchema = z.object({
  RESTORATION_PROVIDER: z.enum(PROVIDER_NAMES).default("replicate"),
});

type Env = Record<string, string | undefined>;

/** Add a factory here when a provider adapter lands. */
const FACTORIES: Partial<
  Record<ProviderName, (env: Env) => RestorationProvider>
> = {
  fake: () => new FakeProvider(),
  replicate: (env) => new ReplicateProvider(parseReplicateEnv(env)),
};

export function selectProvider(env: Env): RestorationProvider {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(
      `RESTORATION_PROVIDER must be one of ${PROVIDER_NAMES.join(", ")}`,
    );
  }
  const name = parsed.data.RESTORATION_PROVIDER;
  const factory = FACTORIES[name];
  if (!factory) throw new Error(`${name} provider is not implemented yet`);
  return factory(env);
}
