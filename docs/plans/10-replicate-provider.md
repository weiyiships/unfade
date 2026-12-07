# Plan: #10 Add a restoration provider adapter with fake and Replicate providers

## Context

#10 is the next unblocked P0 after the #29 and #30 bug fixes. It needs no new service or dependency, and #11 (restore as a background job) needs a real provider behind the adapter.

**#10 acceptance criteria**

1. `RestorationProvider` interface in `src/lib/restoration/` with `start(job)` and `getStatus(providerJobId)`
2. `FakeProvider` returns deterministic results for tests and e2e
3. Replicate provider implemented; the API key is read only in a `server-only` module
4. `RESTORATION_PROVIDER` env var selects the provider
5. Provider responses are validated with Zod
6. Adapter tests use HTTP fixtures; no test calls the real provider

**Explore findings**

- Criteria 1, 2, and 4 are **done** from PR #23: `types.ts`, `fake-provider.ts`, and `select-provider.ts` (which throws "not implemented" for `replicate`). Criterion 2 is made fully true by PR #33 (#29, stateless `FakeProvider`). Criteria 3, 5, and 6 are **not started**.
- Replicate HTTP API, checked against <https://replicate.com/docs/reference/http> on 2026-12-07:
  - `POST https://api.replicate.com/v1/predictions` with `Authorization: Bearer <token>` and body `{ version, input }`. `version` may be `owner/name:<64-char id>`.
  - `GET /v1/predictions/{id}`. `status` is `starting | processing | succeeded | failed | canceled`.
  - `output` depends on the model (a URL string, or an array of them). Output files expire after **1 hour** and are fetched with the `Authorization` header.
  - **No idempotency key** for creating predictions.
  - Input files: an HTTP URL or a data URL (docs say ≤ 256 KB to ≤ 1 MB for data URLs).
- **One model per prediction.** A combined job (restore → faces → colorize → upscale, decision 6) is a chain of predictions, each using the previous output as input.
- Models (latest versions read from each `/versions` page):
  - restore: `microsoft/bringing-old-photos-back-to-life:c75db81d…ba799`
  - faces: `tencentarc/gfpgan:0fbacf7a…1516c`. CodeFormer's Replicate page says it can't be used commercially, so I chose GFPGAN.
  - colorize: `piddnad/ddcolor:ca494ba1…8aa695`
  - upscale: `nightmareai/real-esrgan`. Its version page returned 403.
- **Not verified:** each model's input parameter names, and the Real-ESRGAN version id. The model pages render their schema client-side. These come from `GET /v1/models/{owner}/{name}`, which needs a token (see Follow-ups).
- No new dependency: plain `fetch` (Node 18+), injected so tests use fixtures. The `replicate` SDK isn't needed.

## Approach

**Stateless, like the fixed `FakeProvider` (#29).** Any request may poll, so nothing lives in memory. The provider job id carries the current prediction and the steps still to run: `replicate:<predictionId>:<remaining steps>`, for example `replicate:p1:faces,colorize,upscale-4`.

**Chaining needs one small interface change (CLAUDE.md decision 2).** When step _k_ succeeds and steps remain, `getStatus` starts step _k+1_ with step _k_'s output URL. It returns `{ status: "processing", providerJobId: "<new id>" }`, and the caller (#11) saves the new id. The `processing` variant gets an optional `providerJobId`. `FakeProvider` never sets it. I'll update decision 2 in this PR.

- Alternative rejected: run every step inside `start()` and wait for each one. That keeps a function open for up to several minutes, which breaks decision 4 (polling, no long requests).

**Mapping Replicate to our statuses:**

- `starting` and `processing` → `processing`
- `succeeded` with steps left → start the next step
- `succeeded` on the last step → `succeeded` with the output URL
- `failed` and `canceled` → `failed` with a generic message (Replicate's error text isn't shown to users)

**Errors:**

- `start()` throws `ProviderError` on a non-2xx response or a malformed body, so #11 can mark the row failed and allow a retry.
- `getStatus()` **throws** on network errors, 429, and 5xx, and does not return `failed`. A temporary error must not fail the job; the next poll tries again.
- A 404, a malformed response, or a malformed job id → `failed`.

**Zod at the boundary:**

- `predictionSchema` (`id`, `status`, `output` as string | string[] | null, `error`). The output becomes one URL: the string, or the last array item.
- The env schema checks `REPLICATE_API_TOKEN` (non-empty).

**Secrets:** `replicate-provider.ts` starts with `import "server-only"`. It parses `REPLICATE_API_TOKEN` from the env object that `selectProvider` passes in. `select-provider.ts` only passes env through; it reads no keys.

## Files

- New `src/lib/restoration/replicate-models.ts`: step kind → `{ version, buildInput(imageUrl, step) }`. This is the one place for model choices, so #7 can change them.
- New `src/lib/restoration/replicate-provider.ts`: `server-only`. Contains `ReplicateProvider`, `predictionSchema`, `parseReplicateEnv`, and the job-id encode/parse.
- New `src/lib/restoration/replicate-provider.test.ts`: fixture-based tests with an injected fake `fetch` that records requests.
- New `src/lib/restoration/fixtures/replicate/*.json`: hand-written prediction responses (starting, processing, succeeded string/array output, failed, canceled, malformed).
- New `src/lib/restoration/provider-error.ts`: `ProviderError`.
- Modified `src/lib/restoration/types.ts`: optional `providerJobId` on the `processing` status.
- Modified `src/lib/restoration/select-provider.ts` (+ test): wire up `replicate`.
- Modified `.env.example`: `REPLICATE_API_TOKEN=` and `RESTORATION_PROVIDER=`.
- Modified `CLAUDE.md`: decision 2 (chained steps and the updated job id).

## Interfaces

```ts
// types.ts
export type ProviderStatus =
  | { status: "processing"; providerJobId?: string } // set → caller must store it
  | { status: "succeeded"; outputUrl: string }
  | { status: "failed"; error: string };

// provider-error.ts
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {}
}

// replicate-provider.ts
export function parseReplicateEnv(env: Record<string, string | undefined>): {
  apiToken: string;
};
export class ReplicateProvider implements RestorationProvider {
  constructor(options: { apiToken: string; fetch?: typeof fetch });
}
export const predictionSchema: z.ZodType<{
  id: string;
  status: "starting" | "processing" | "succeeded" | "failed" | "canceled";
  output: string | string[] | null;
  error: unknown;
}>;

// replicate-models.ts
export const REPLICATE_MODELS: Record<
  StepKind,
  {
    version: string;
    buildInput(
      imageUrl: string,
      step: RestorationStep,
    ): Record<string, unknown>;
  }
>;
```

## Review focus

1. **Duplicate paid predictions:** two polls run at the same time, both see step _k_ succeed, and both start step _k+1_. Replicate has no idempotency key. The adapter can't prevent it alone. **Revised after review:** a compare-and-set on the old id is too late, because the paid POST has already happened inside `getStatus`. #11 must instead claim a short per-job lease before calling `getStatus`. I'll write that requirement on #11. Test here: `getStatus` starts the next step exactly once per call, and the returned id names the new prediction.
2. **Temporary errors vs. real failures:** 5xx, 429, and a fetch rejection throw `ProviderError` with `retryable: true` and don't return `failed`. 404 → `failed`.
3. **Output shape:** string output, array output (use the last item), and `null` output on `succeeded` (→ `failed`, never `succeeded` with no URL).
4. **Token never leaks:** a missing token gives a clear error, and no error message or `failed` text contains the token or an image URL (CLAUDE.md: don't log image URLs).
5. **Malformed job ids**, for example a different provider's id: → `failed` "Unknown job", with no fetch.

## Out of scope

- Model input names and the Real-ESRGAN version are **unverified** until checked with a token (see Follow-ups). The fixture tests check our code against our own fixtures, not Replicate's real behavior.
- Making the private Blob original reachable by Replicate (a signed URL), copying the output before it expires after 1 hour, and the per-job lease: all #11, with #8 and #9.
- Gemini adapter: #7.
- Cancelling the provider prediction on timeout: #11.

## Commit sequence

1. `docs(restoration): add plan for replicate provider (#10)`
2. 🔴 `test(restoration): add failing tests for replicate env and prediction schema (#10)`
3. 🟢 `feat(restoration): parse replicate token and validate predictions with zod (#10)`
4. 🔴 `test(restoration): add failing fixture tests for replicate start and status (#10)`
5. 🟢 `feat(restoration): add replicate provider for single-step jobs (#10)`
6. 🔴 `test(restoration): add failing tests for chaining replicate steps (#10)`
7. 🟢 `feat(restoration): chain replicate predictions through the pipeline order (#10)`, which also changes `types.ts` and CLAUDE.md decision 2
8. 🔴 `test(restoration): add failing test for selecting the replicate provider (#10)`
9. 🟢 `feat(restoration): select replicate with RESTORATION_PROVIDER (#10)`, which also changes `.env.example`
10. 🔵 `refactor(restoration): …` only if needed

## Follow-ups for the user

Run these by hand with your own token (I won't call Replicate). They confirm the input names before this is used for real:

```bash
curl -s -H "Authorization: Bearer $REPLICATE_API_TOKEN" https://api.replicate.com/v1/models/<owner>/<name> | jq '.latest_version.id, .latest_version.openapi_schema.components.schemas.Input.properties'
```

for each of the four models.
