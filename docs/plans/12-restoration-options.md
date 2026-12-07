# Plan: #12 Choose restoration options and apply them in a fixed order

## Context

You picked #12 as the next Sprint 1 feature that doesn't touch Vercel. Your teammate owns the Vercel work (#6 deploy, #8 Blob uploads, #18 cron). #11 (restore job) and #13 (comparison screen, "rerun with different options") both reuse the options this issue defines.

**#12 acceptance criteria (PRD US-3, FR-3)**

1. Options: general restoration, face enhancement, colorization, and upscaling (2x or 4x)
2. Options can be combined and always run in the order restore → faces → colorize → upscale
3. Each option has a one-line description non-experts can understand
4. Selected options are validated with a shared Zod schema and saved in `restoration.options_json`
5. Unit tests cover option ordering and invalid option combinations

**Explore findings**

| #   | Status        | Evidence                                                                                                                                                                                                                                 |
| --- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Done (domain) | `restorationOptionsSchema` in `src/lib/domain/restoration-options.ts`                                                                                                                                                                    |
| 2   | Done          | `PIPELINE_ORDER` and `orderOptions`. PR #34 (#30) fixes the default restore step in `orderOptions`                                                                                                                                       |
| 3   | Partly done   | `OPTION_DESCRIPTIONS` exists, but no UI shows it to users                                                                                                                                                                                |
| 4   | Partly done   | The schema exists but lives in `src/lib/domain`, not `src/lib/validation` (CLAUDE.md convention). `options_json` is typed `$type<RestorationOptions>()`, but nothing validates options before they're written or after they're read back |
| 5   | Partly done   | Ordering, an empty selection, an unknown key, and a bad upscale factor are covered. Wrong value types, `null`, and DB round trips aren't                                                                                                 |

- **Prerequisites.** The `restorations` table exists (#5, merged). No upload (#8) or restore route (#11) exists yet, so there's no screen to mount the picker on. The picker is built and tested as a standalone component, and #11 or #8 mounts it.
- **Dependencies (need your approval).** Component tests need React Testing Library, which CLAUDE.md lists in the stack but isn't installed. The dev dependencies are `@testing-library/react@16`, `@testing-library/user-event@14`, `@testing-library/jest-dom@6`, and `jsdom@27`. No runtime dependencies. shadcn/ui and lucide-react aren't needed: the picker uses native `<input type="checkbox">` and `<input type="radio">` styled with Tailwind theme tokens.
- **No paid API and no external service.**

## Approach

1. **Move the schema to `src/lib/validation/restoration-options.ts`** (CLAUDE.md: "Share schemas between client and server from `src/lib/validation`"). It's plain Zod, so the client picker and the server routes can both import it. `src/lib/domain/restoration-options.ts` keeps the step types, `PIPELINE_ORDER`, `orderOptions`, and `OPTION_DESCRIPTIONS`, and gets `RestorationOptions` through `import type`. The type stays re-exported from the domain module, so `schema.ts` and other existing imports keep working.
   - Trade-off: PR #34 edits `restoration-options.test.ts`. Moving the schema tests out of that file can conflict on the import line. Whichever PR merges second fixes one import, which is trivial.
2. **Tighten "invalid combinations" in the schema:**
   - Reject non-boolean flags (`"true"`, `1`) and `upscale: null` or `"2"`. Nothing is coerced: the client sends JSON numbers and booleans, and "no upscale" means the key is omitted.
   - Keep `.strict()` (unknown keys are rejected) and the "choose at least one" refine.
   - The message on the refine has a `path` so the picker can show it.
3. **DB layer: `src/lib/db/restorations.ts`** (new, no `server-only`, because it takes a db instance and reads no secrets):
   - `insertQueuedRestoration(db, { photoId, options })` writes the canonical parsed options, with defaults applied, so a stored row never depends on schema defaults.
   - `parseStoredOptions(json: unknown)` re-validates `options_json` on read. It throws `InvalidStoredOptionsError` instead of trusting a `$type` cast.
   - `#11` calls both functions from its route. This issue doesn't add a route, because creating a restoration is #11's acceptance criterion.
4. **UI: `src/components/restoration-options-picker.tsx`** (`"use client"`):
   - A controlled `<fieldset>` with three checkboxes plus an upscale radio group (Off, 2x, 4x), each with its `OPTION_DESCRIPTIONS` line linked through `aria-describedby`.
   - Restore starts checked.
   - Every change calls `onChange(next, parsed)`. When every option is off, it shows the schema's error inline with `role="alert"` and `parsed` is `null`, so the parent can disable its Restore button. A selection that passes the schema gives `parsed` as the canonical options.
   - Mobile first: full-width rows and touch targets of at least 44px at 375px. Light and dark mode use `--background` and `--foreground` tokens.
5. **Vitest environments.** The default stays `node` (PGlite needs it). Component tests opt in with a `// @vitest-environment jsdom` docblock. A `src/test/setup-dom.ts` file registers jest-dom matchers and RTL `cleanup`.

## Files

- `src/lib/validation/restoration-options.ts` (new): `restorationOptionsSchema`, `RestorationOptions`
- `src/lib/validation/restoration-options.test.ts` (new): the schema tests moved from domain, plus the type and `null` cases
- `src/lib/domain/restoration-options.ts` (modified): schema removed, type re-exported
- `src/lib/domain/restoration-options.test.ts` (modified): schema tests moved out, ordering tests stay
- `src/lib/db/restorations.ts` (new): `insertQueuedRestoration` and `parseStoredOptions`
- `src/lib/db/restorations-repo.test.ts` (new): PGlite round-trip tests
- `src/components/restoration-options-picker.tsx` (new): the picker
- `src/components/restoration-options-picker.test.tsx` (new): RTL tests
- `src/test/setup-dom.ts` (new), `vitest.config.ts` (modified: `setupFiles`, coverage includes `src/components/**`)
- `package.json` and `package-lock.json` (modified): the 4 dev dependencies

## Interfaces

```ts
// src/lib/validation/restoration-options.ts
export const restorationOptionsSchema: z.ZodType<
  RestorationOptions,
  RestorationOptionsInput
>;
// = z.object({
//     restore: z.boolean().default(true),
//     faces: z.boolean().default(false),
//     colorize: z.boolean().default(false),
//     upscale: z.union([z.literal(2), z.literal(4)]).optional(),
//   }).strict().refine(atLeastOne, { message: "Choose at least one option", path: [] })
export type RestorationOptions = z.output<typeof restorationOptionsSchema>;
export type RestorationOptionsInput = z.input<typeof restorationOptionsSchema>;
export const NO_OPTIONS_MESSAGE = "Choose at least one option";

// src/lib/db/restorations.ts
export type DbClient = PgDatabase<PgQueryResultHKT, typeof schema>; // neon-http and PGlite both fit
// Parses options with restorationOptionsSchema (throws ZodError) so only
// canonical, defaults-applied JSON is written. Changed from `options: RestorationOptions`
// during implementation so the db boundary validates too.
export function insertQueuedRestoration(
  db: DbClient,
  input: { photoId: string; options: RestorationOptionsInput },
): Promise<typeof restorations.$inferSelect>;
export function parseStoredOptions(json: unknown): RestorationOptions; // throws InvalidStoredOptionsError
export class InvalidStoredOptionsError extends Error {}

// src/components/restoration-options-picker.tsx
export function RestorationOptionsPicker(props: {
  value: RestorationOptionsInput;
  onChange: (
    next: RestorationOptionsInput,
    parsed: RestorationOptions | null,
  ) => void;
  disabled?: boolean;
}): JSX.Element;
```

## Review focus

1. **The picker can never send an empty selection.** Turning everything off shows the alert and reports `parsed === null`. Turning one option back on clears the alert. _Test: picker "shows an error and reports null when every option is off"._
2. **Form-shaped junk is rejected, not coerced:** `{ faces: "true" }`, `{ upscale: "2" }`, `{ upscale: null }`, `{ restore: 1 }`. _Test: validation "rejects non-boolean flags and non-numeric upscale"._
3. **Stored JSON is canonical and is re-checked on read.** `{}` is saved as `{ restore: true, faces: false, colorize: false }`. A row whose `options_json` was tampered with (inserted with raw SQL) makes `parseStoredOptions` throw instead of being passed on to the provider. _Tests: repo "stores defaults explicitly", "rejects a stored row with invalid options"._
4. **The upscale radio maps "Off" to an omitted key, not to `0` or `null`, so its output passes the schema.** _Test: picker "every reachable state parses or is the empty-selection error"._
5. **Accessibility:** every control has a label, descriptions are linked with `aria-describedby`, and the controls work from the keyboard (Space toggles checkboxes and arrow keys move between radios). _Test: picker "is operable by keyboard". A full axe check at 375px is part of the #20 Playwright work._

## Out of scope

- Mounting the picker on a page and the `POST /api/restorations` route: #11 (and #8 for the upload screen).
- "Rerun with different options" on the comparison screen: #13. It reuses this picker.
- Detecting whether a photo is already in color to hide colorization: not in FR-3, and it would need image analysis.
- The `orderOptions` default-restore fix: PR #34 (#30).

## Commit sequence

1. `docs(options): add plan for restoration options (#12)`
2. `refactor(options): move restoration options schema to src/lib/validation (#12)` 🔵 (tests move with the schema and stay green)
3. `test(options): cover non-boolean, null, and non-object option values (#12)`: _changed during implementation._ The existing schema already rejects these values (Zod doesn't coerce without `z.coerce`), so the tests passed on the first run and there's no `feat` step. Their value was checked by temporarily switching `faces` and `upscale` to `z.coerce`: 2 tests failed, then the schema was restored.
4. `test(db): add failing tests for saving and reading restoration options (#12)` 🔴
5. `feat(db): add insertQueuedRestoration and parseStoredOptions (#12)` 🟢
6. `chore(test): add React Testing Library and jsdom for component tests (#12)`
7. `test(options): add failing tests for the restoration options picker (#12)` 🔴
8. `feat(options): add restoration options picker (#12)` 🟢
9. `refactor(options): …` 🔵 if anything is worth cleaning up
