# Playwright MCP server (`playwright`)

This repo connects Claude Code to a **real headless browser** through the [Model Context Protocol](https://modelcontextprotocol.io). With it, Claude can open the running dev server at 375px and check the page itself. It reads the accessibility tree, measures layout, computed styles and contrast, switches between light and dark mode, reads console and network logs, and saves screenshots, instead of guessing from the JSX. The server is Microsoft's [`@playwright/mcp`](https://github.com/microsoft/playwright-mcp), pinned to `0.0.86`.

- **Configured in:** [`.mcp.json`](../../.mcp.json) (project scope, shared through git)
- **Runs against:** `npm run dev` on `http://localhost:3000`
- **Demo evidence:** [`mcp-playwright-runs/`](mcp-playwright-runs/)

## Why Playwright

The Postgres server (PR #28) gives Claude the database. This one covers the part of the app that only a browser can check:

- **Rules that can't be unit tested.** CLAUDE.md requires mobile-first at 375px, light and dark mode through theme tokens, and no stock styling. #3 has the criterion "Home page renders at 375px without horizontal scroll". The PRD (§8) says the app must be usable at 375px. Vitest and React Testing Library run in jsdom, which has no layout engine, so none of these can be measured there.
- **Sprint 1 is UI work.** The dropzone (#8), the before-and-after slider (#13) and download (#14) all need someone to look at the result. The server lets a Claude session do that loop itself: build, open, measure, fix.
- **It explores; it doesn't replace e2e tests.** The `@playwright/test` suite (#4, #20) stays the permanent regression check in CI. The MCP server is for exploring and verifying while building. Its findings should become e2e tests once #4 adds the runner.

PR #28's doc said Playwright wasn't useful until the UI existed. Run 2 below shows the server already finds real problems on today's starter page, and the setup problems are cheaper to fix now than in the middle of Sprint 1.

## What it enables

The server exposes 25 tools as `mcp__playwright__<tool>`. These are the ones this project uses:

| Tool                                                                                        | Use in this project                                                                                                        |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `browser_navigate`, `browser_snapshot`                                                      | Open a page and read its accessibility tree: title, landmarks, headings, link and image names                              |
| `browser_emulate_media`                                                                     | Switch `prefers-color-scheme` to check light and dark theme tokens                                                         |
| `browser_evaluate`                                                                          | Measure in the page: `scrollWidth` vs. `clientWidth`, element boxes, computed fonts and colors, `document.fonts`           |
| `browser_take_screenshot`                                                                   | Full-page PNGs for PRs and docs                                                                                            |
| `browser_console_messages`, `browser_network_requests`                                      | Runtime errors, React and `next/image` warnings, failed requests                                                           |
| `browser_click`, `browser_type`, `browser_fill_form`, `browser_file_upload`, `browser_drag` | Drive the Sprint 1 flows: upload a fixture from `tests/fixtures/`, restore with `FakeProvider`, drag the comparison slider |

`browser_run_code_unsafe` runs arbitrary Playwright code in the server process, so it was left out of every run's `--allowedTools`. None of the tools are pre-approved in [`.claude/settings.json`](../../.claude/settings.json). Claude Code asks before each one is first used.

## Configuration choices

```bash
claude mcp add --scope project playwright -- \
  npx -y @playwright/mcp@0.0.86 \
    --headless --isolated --browser chromium \
    --viewport-size 375x812 \
    --allowed-origins "http://localhost:3000;http://127.0.0.1:3000" \
    --output-dir .playwright-mcp
```

| Flag                           | Why                                                                                                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@0.0.86`                      | A pinned version, so everyone runs the same server and the same browser build. `npx -y` fetches it on demand; nothing is added to `package.json`.                                                                                                 |
| `--headless`                   | No window opens while Claude works, and it also runs in headless `claude -p`.                                                                                                                                                                     |
| `--isolated`                   | The browser profile lives in memory. No cookies or storage carry over between sessions, which matters once the visitor cookie (#9) and the auth JWT (#15) exist.                                                                                  |
| `--viewport-size 375x812`      | The CLAUDE.md mobile-first width is the default, so every check starts at 375px. Use `browser_resize` for desktop checks.                                                                                                                         |
| `--allowed-origins`            | The browser may only request the local dev server, so a session can't wander to external sites. The upstream docs say this **isn't a security boundary** (it doesn't cover redirects). It keeps sessions on task; it doesn't sandbox them.        |
| `--output-dir .playwright-mcp` | The server's console logs and page snapshots go to one folder, which is **git-ignored**. That's required, not tidiness: see the rebuild loop under Limits. Screenshots with an explicit `filename` are written relative to the repo root instead. |

## Setup

**Prerequisites:** the Node.js you use for the app (`npx` must work) and Claude Code 2.x.

1. **Install the browser build the server expects.** This is a one-time ~100 MB download into `~/Library/Caches/ms-playwright` (macOS) or `~/.cache/ms-playwright` (Linux). Nothing goes into the repo.

   ```bash
   npx -y @playwright/mcp@0.0.86 install-browser chrome-for-testing
   ```

   Do this even if you already have Playwright browsers. 0.0.86 needs build `1255`, and run 1 failed on a machine that only had `1254`: `Browser "chrome-for-testing" is not installed`.

2. **Register the server.** This was done once and committed as `.mcp.json`, so teammates skip this step. The command is the one under Configuration choices.
   - `--scope project` writes `.mcp.json` in the repo root instead of your private `~/.claude.json`.
   - Everything after `--` is the server command. `claude mcp add` keeps it as written, including the quoted `;` in `--allowed-origins`.

3. **Start the app:** `npm run dev`, and wait for `Ready` on port 3000.

4. **Approve it.** Run `claude` in the repo, accept the workspace trust dialog, and approve `playwright`. Until then, `claude mcp get playwright` shows `⏸ Pending approval`. A session that was already open when the server was added won't see it, so restart Claude Code.

5. **Check it works.**

   ```bash
   claude mcp list    # playwright: npx -y @playwright/mcp@0.0.86 ... - ✔ Connected
   ```

   Inside a session, `/mcp` lists the server and its 25 tools. Try asking: _"Using playwright, open localhost:3000 and tell me the page title and whether anything overflows 375px."_

For a headless run, such as the evidence in `mcp-playwright-runs/`, pass the config explicitly. This needs no approval prompt:

```bash
claude -p "<task>" --mcp-config .mcp.json --strict-mcp-config \
  --allowedTools mcp__playwright__browser_navigate mcp__playwright__browser_snapshot \
    mcp__playwright__browser_evaluate mcp__playwright__browser_emulate_media \
    mcp__playwright__browser_take_screenshot mcp__playwright__browser_console_messages \
    mcp__playwright__browser_network_requests Read Grep Glob
```

**Teardown:** the browser closes when the Claude session ends, or after an hour idle. To remove the server for yourself, decline it at the approval prompt. `claude mcp remove playwright -s project` removes it for everyone. `rm -r .playwright-mcp` clears its logs.

## Demo: auditing the home page at 375px, fixing it, and verifying the fix

The task: check the browser-only parts of #3 and the CLAUDE.md UI rules on the real page, fix what fails, and prove the fix in the browser. Each run was a fresh headless session with only the Playwright tools plus `Read`, `Grep` and `Glob`, and was told not to edit files.

**1. First attempt** ([run 1](mcp-playwright-runs/run-01-audit-no-browser.md): 11 turns, 23 s, $0.47). The server connected, but every browser call failed because build 1255 wasn't installed. The session didn't work around it: its two install attempts were denied, so it reported the exact command to run. That command is now setup step 1.

**2. Audit** ([run 2](mcp-playwright-runs/run-02-audit.md): 26 turns, 85 s, $0.61, 2 denials from chained shell commands). Light and dark mode at 375px, with [light](mcp-playwright-runs/home-375-light.png) and [dark](mcp-playwright-runs/home-375-dark.png) screenshots:

| Check                             | Result   | Measured                                                                                                |
| --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------- |
| #3: no horizontal scroll at 375px | **PASS** | `scrollWidth` 375 = `clientWidth` 375 in both modes; no element past the right edge                     |
| Theme contrast                    | PASS     | 17.93:1 light, 16.91:1 dark. But there are only 2 tokens, not the shadcn/ui set #3 asks for             |
| Fonts                             | **FAIL** | `body` computed `Arial, Helvetica, sans-serif` although Geist loads (200): `globals.css:25` overrode it |
| Console and network               | PASS     | 0 errors; 2 `next/image` warnings from the starter SVGs; 13/13 page requests 200                        |
| Accessibility snapshot            | **FAIL** | Title "Create Next App" fails WCAG 2.4.2; 0 headings; all content is create-next-app starter            |
| Tap targets ≥ 24×24 (WCAG 2.5.8)  | PASS     | Footer links are exactly 24 px tall                                                                     |

It also caught a problem in **this setup**: about 184 Fast Refresh messages while the page was open. The dev-server log confirmed a rebuild loop: **975 compiles** in one run.

**3. Fix** (on this branch, TDD where a unit test can reach):

- `refactor(app)`: the metadata moved to `src/lib/site-metadata.ts`, so Vitest can import it. `layout.tsx` loads `next/font`, which Vitest can't import.
- 🔴 `site-metadata.test.ts`: the title must start with "Unfade" and nothing may say "create next app". It failed on both assertions.
- 🟢 Title "Unfade: restore old photos" plus a real description, and `body { font-family: var(--font-geist-sans), … }`. The font fix has no unit test: jsdom doesn't compute styles. Run 3 is its check until #4 adds an e2e runner.
- `.playwright-mcp/` was added to `.gitignore` (in the setup commit).
- Lint (0 errors), format, typecheck and 65/65 tests pass.

**4. Verify** ([run 3](mcp-playwright-runs/run-03-verify.md): 20 turns, 56 s, $0.53). Screenshots: [light](mcp-playwright-runs/home-375-light-after.png), [dark](mcp-playwright-runs/home-375-dark-after.png).

| Check                     | Before (run 2)                 | After (run 3), light and dark                           |
| ------------------------- | ------------------------------ | ------------------------------------------------------- |
| `document.title`          | "Create Next App"              | "Unfade: restore old photos"                            |
| `body` font-family        | `Arial, Helvetica, sans-serif` | `Geist, "Geist Fallback", Arial, Helvetica, sans-serif` |
| Geist in `document.fonts` | not checked                    | loaded; `fonts.check('16px "Geist"')` = true            |
| No overflow at 375px      | 375 = 375                      | 375 = 375                                               |
| Console errors            | 0                              | 0                                                       |
| Dev-server compiles       | **975**                        | **2**                                                   |

Still open for #3, and out of scope here: replacing the starter page content, and the shadcn/ui token set. That needs the shadcn/ui dependency, which CLAUDE.md says to ask about first.

## Limits and rules

- **Keep `.playwright-mcp/` git-ignored.** Tailwind 4 scans files that aren't ignored. With the output folder in the repo, each console log the server wrote made Tailwind rebuild, and the browser logged each rebuild, which the server wrote down again. Run 2 caused 975 compiles; run 3, with the folder ignored, caused 2. The two that remain are likely the screenshots written into `docs/`, which is tracked. That's unconfirmed, but harmless.
- **No real photos.** CLAUDE.md treats uploaded photos as personal family data, and snapshots, console logs and screenshots go into the model's context and `.playwright-mcp/`. For upload flows, use only the fixtures in `tests/fixtures/`, and only with `RESTORATION_PROVIDER=fake`. Never point the server at production or at a preview that holds real users' photos.
- **Localhost only.** `--allowed-origins` keeps the browser on the dev server. To test a Vercel preview, add its origin to a local, uncommitted copy of the config. Previews behind Vercel Deployment Protection also need a protection bypass.
- **Not a test suite.** Results come from one model session and aren't repeatable the way CI is. Turn each finding into an `@playwright/test` e2e test with axe checks once #4 adds the runner. The runs also aren't a full accessibility audit: they didn't run axe, focus order or hover states, and say so under "Not measured".
- **Dev server only.** Every run used `npm run dev`. Production build behavior (`next build && next start`) wasn't checked.
- As with the Postgres server, sessions sometimes ran simple read-only `Bash` (`cat`, `gh issue view`) without it being in `--allowedTools`, because Claude Code lets those run. Chained commands were denied (runs 1 and 2).

## Troubleshooting

| Symptom                                                         | Fix                                                                                           |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `Browser "chrome-for-testing" is not installed … chromium-1255` | Setup step 1                                                                                  |
| `claude mcp get playwright` shows `Pending approval`            | Run `claude` in the repo, accept the trust dialog and approve `playwright`                    |
| No `mcp__playwright__*` tools in a session                      | The session was open before the server was added or approved: restart it                      |
| `net::ERR_CONNECTION_REFUSED` on navigate                       | Start `npm run dev`. If port 3000 is taken, Next picks 3001, which `--allowed-origins` blocks |
| Dev server rebuilding over and over while the browser is open   | `.playwright-mcp/` isn't ignored: check `git check-ignore -v .playwright-mcp/x`               |
| Requests to another site fail                                   | Expected: `--allowed-origins` only allows localhost                                           |
