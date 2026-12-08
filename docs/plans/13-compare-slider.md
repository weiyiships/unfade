# Plan: #13 Compare original and restored photos with a before and after slider

## Context

US-4 (PRD §6): "As a user, I want to compare the original and restored images, so I can see the improvements before saving." It comes from PRD FR-4:

- Results show a before and after slider over the original and restored images.
- Users can also switch to a side-by-side view.
- Users can zoom in to inspect details such as faces.
- Users can rerun the restoration with different options from the comparison screen.

**#13 acceptance criteria** (word for word)

1. Results show a before and after slider over the original and restored images
2. User can switch to a side-by-side view
3. User can zoom in to inspect details such as faces
4. User can rerun the restoration with different options from the comparison screen
5. Slider works with touch, mouse, and keyboard, and passes axe checks at 375px

**Explore findings** (`main` @ `763844c`)

- **Not started:** criteria 1–3 and 5. No merged PR mentions #13.
- **Criterion 4 is partly done:** after a restore succeeds, the options picker and Restore button on `/photos/[id]` are enabled again, so a second restore with new options already works. But starting it replaces the result with a progress message, so there's nothing to compare while it runs, and a failed rerun loses the previous result.
- **Everything this needs exists:**
  - `/api/photos/[id]/image` (original) and `/api/restorations/[id]/image` (restored), both owner-checked (#9)
  - `useRestorationJob` (#11), which returns `resultImageUrl`, always our own route (`restorationViewSchema`)
  - `RestorationOptionsPicker` (#12)
  - the photo page `src/app/photos/[id]/page.tsx`. Its comment already says "the compare slider (#13) replaces the plain result".
- **The page today:** it shows the original as its own `<img>` above `RestorePanel`, and `RestorePanel` shows the result as a second plain `<img>`.
- **axe:** `axe-core` 4.14.1 is installed only through `eslint-plugin-jsx-a11y`. Tests shouldn't import a package the project doesn't declare. Playwright isn't set up (#4, #20), so axe can run only in jsdom for now.
- **No new runtime dependency.** A native `<input type="range">` already gives mouse, touch, and keyboard (arrows, Home, End, Page Up/Down) with the right accessibility semantics.

## Approach

**`CompareImages`** (`src/components/compare-images.tsx`, `"use client"`), given `originalSrc` and `restoredSrc`:

- **Slider view (default):**
  - The original and restored images sit in one frame; the restored one is on top, clipped with `clip-path: inset(0 0 0 X%)`. The original shows left of the divider and the restored image right of it, and a thin divider line marks X.
  - X comes from a **native range input under the image**, labelled "Compare before and after", value 0–100, default 50.
  - `aria-valuetext` reads "40% original, 60% restored", so a screen reader says something meaningful instead of a bare number.
  - **Why the control sits under the image, not over it:** a range laid over the photo would take over touch drags. That would break vertical page scrolling at 375px and panning when zoomed. Under the photo it's full-width and thumb-sized, with `touch-action: pan-y` so vertical swipes still scroll the page.
- **Side-by-side view:** two `figure`s in a two-column grid, captioned "Before" and "After".
  - A toggle (two buttons with `aria-pressed` in a labelled `group`) switches views.
  - Switching keeps both the zoom level and the slider position.
- **Zoom:** "Zoom out" and "Zoom in" buttons step through 1×, 2×, 4×, and are disabled at the ends. The current level is shown.
  - Zooming makes the inner image wrapper `zoom × 100%` wide inside an `overflow: auto` frame. Panning is plain scrolling: drag on touch, trackpad or scroll wheel with a mouse, arrow keys with the keyboard.
  - The frame is a focusable `region` (`tabIndex=0`, labelled), so keyboard users can scroll it.
  - In side-by-side view both frames scroll together.
  - Browser pinch-zoom still works, and nothing blocks it.

**`RestorePanel`** (modified) takes `originalImageUrl`:

- **Before any result:** it shows the original alone (moved here from the page).
- **After a success:** it shows `CompareImages` with the original and the latest result, and the picker and Restore button stay right above it (criterion 4).
- **During a rerun:** the previous comparison stays visible, with the status "Restoring with your new options…". It's replaced only when the new result succeeds.
- **After a failed rerun:** the previous comparison stays, with the error and "Try again".

`useRestorationJob` is unchanged; `RestorePanel` keeps the last successful result in its own state.

**Page:** it passes `originalImageUrl` and drops its own `<img>`.

**axe:** `src/test/axe.ts` exports `expectNoAxeViolations(container)`. It runs `axe-core` in jsdom with the `color-contrast` rule turned off, because jsdom has no layout or computed colors, so that rule can't work there.

- Color contrast and real 375px rendering get a Playwright MCP check (light and dark, keyboard and touch-sized targets), recorded in the PR.
- An automated browser-level axe run belongs with the Playwright e2e suite (#20).

**Layer:** all UI (`src/components`). The view state (mode, position, zoom) isn't a business rule, so nothing goes in `src/lib/domain`. No routes or database changes.

## Files

- New: `src/components/compare-images.tsx` + `.test.tsx`
- New: `src/test/axe.ts`: the jsdom axe helper
- Modified: `src/components/restore-panel.tsx` + `.test.tsx`: show the original, then the comparison, and keep the last result during a rerun
- Modified: `src/app/photos/[id]/page.tsx` + `page.test.tsx`: pass `originalImageUrl`, no standalone `<img>`
- Modified: `package.json` / lockfile: `axe-core` as a direct **devDependency**, the same 4.14.1 that's already installed (**needs your approval**)

## Interfaces

```tsx
// src/components/compare-images.tsx
export const ZOOM_LEVELS = [1, 2, 4] as const;
export type CompareMode = "slider" | "side-by-side";
export function CompareImages(props: {
  originalSrc: string; // /api/photos/<id>/image
  restoredSrc: string; // /api/restorations/<id>/image
}): JSX.Element;

// src/components/restore-panel.tsx
export function RestorePanel(props: {
  photoId: string;
  originalImageUrl: string;
}): JSX.Element;

// src/test/axe.ts
export async function expectNoAxeViolations(container: Element): Promise<void>;
```

Image alt text: "Original photo" and "Restored photo". In slider view the two images overlap, but both keep their alt text, and the range input says what the split means.

## Review focus

Most likely failure first. Each item gets a test in the task that owns the code.

1. **Rerun keeps the comparison:**
   - a rerun sends the _new_ options
   - the previous comparison stays visible while it runs and is replaced only on success
   - a failed rerun keeps the previous comparison and shows the error with "Try again"
2. **Slider input works, and the clip follows it:**
   - Arrow keys, Home, and End move the divider
   - `aria-valuetext` reads "N% original, M% restored"
   - at 0 only the restored image shows, and at 100 only the original
   - a mouse or touch change (a range `change`/`input` event) moves it the same way
3. **Zoom:**
   - steps through 1×, 2×, 4×, with "Zoom out" disabled at 1× and "Zoom in" at 4×
   - applies to both images in both views
   - switching views keeps the zoom and the divider position
4. **Touch at 375px:**
   - the range sits outside the image frame, with `touch-action: pan-y`, so it doesn't steal vertical scrolling or panning
   - buttons and the range are at least 44px tall (`min-h-11`), like the rest of the app
5. **axe:** no violations in slider view, side-by-side view, or zoomed, and in `RestorePanel` once a result shows. That excludes color contrast, which jsdom can't measure (see Approach).

## Out of scope

- **Download:** #14, which adds its buttons to this screen.
- **History:** #16, which reuses `CompareImages`.
- **Browser-level axe and e2e at 375px:** #20 (Playwright). Here: jsdom axe plus a recorded Playwright MCP check.
- **Custom pinch-to-zoom gestures:** the zoom buttons plus native browser pinch-zoom cover "inspect details such as faces" without gesture code.
- **Saving the slider position or zoom between visits.**

## Commit sequence

0. `docs(compare): add plan for the before and after comparison (#13)`
1. `chore(deps): add axe-core as a direct dev dependency (#13)`
2. 🔴 `test(ui): add failing tests for the before and after slider (#13)` → 🟢 `feat(ui): add a before and after slider over the original and restored photo (#13)`
3. 🔴 `test(ui): add failing tests for side-by-side view and zoom (#13)` → 🟢 `feat(ui): add side-by-side view and zoom to the comparison (#13)`
4. 🔴 `test(ui): add failing axe checks for the comparison (#13)` → 🟢 `fix(ui): …` for any violations found. If axe passes on first run, that's stated in the commit and the test stays as a guard.
5. 🔴 `test(ui): add failing tests for comparing and rerunning in the restore panel (#13)` → 🟢 `feat(ui): show the comparison on the photo page and keep it during a rerun (#13)`
6. 🔵 `refactor(...)` only if worthwhile

Each red commit fails for the stated reason before it's committed. Each green commit passes `npm run lint && npm run format:check && npm run typecheck && npm test`, plus `npm run build` (`src/app` changes in step 5).

## Then

- A Playwright MCP check at 375px in light and dark, with screenshots: slider, side-by-side, zoomed, keyboard focus.
- `/review`, then push `feat/13-compare-slider` and open a PR with `Closes #13`, the criteria checklist, the axe scope note, and the review-focus tests.
