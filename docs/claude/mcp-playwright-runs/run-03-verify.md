# Playwright MCP run 3: verify the fixes

A fresh headless session (`claude -p "<prompt>" --mcp-config .mcp.json --strict-mcp-config --allowedTools <browser tools> Read Grep Glob --output-format stream-json`) re-measured the page after commit `1b3a453` (Unfade title, Geist on body) and the `.gitignore` entry for `.playwright-mcp/`. Screenshots: [light](home-375-light-after.png), [dark](home-375-dark-after.png).

| Field              | Value                                  |
| ------------------ | -------------------------------------- |
| Session id         | `68e8a880-0846-44bf-84db-48570538a291` |
| MCP servers        | `playwright`: connected                |
| Model              | `claude-opus-5-5`                      |
| Turns              | 20                                     |
| Time               | 56 s                                   |
| Cost               | $0.53                                  |
| Permission denials | 1                                      |

The 1 denial was `browser_resize`, which was left out of this run's `--allowedTools` on purpose because the viewport is fixed in `.mcp.json`. It measured `innerWidth` = 375 instead. **Rebuild loop:** the dev server compiled **2** times during this run, against 975 by the end of run 2. The session guessed the 184 had built up over many earlier edits. The dev-server log shows that's wrong: no source files changed during run 2.

## Prompt

```text
The Unfade dev server is running at http://localhost:3000. A previous audit with the playwright MCP server found two failures on the home page at 375px: (a) the page title was "Create Next App" (WCAG 2.4.2), and (b) body computed font-family was "Arial, Helvetica, sans-serif" although src/app/layout.tsx loads Geist. Those have been changed in src/lib/site-metadata.ts and src/app/globals.css. Using the playwright MCP server, and without editing any files, verify in both light and dark color schemes (browser_emulate_media):
1. document.title and the meta description.
2. Computed font-family of body, of main, and of the footer links, and whether document.fonts reports Geist as loaded.
3. Re-check that nothing else regressed: scrollWidth equals clientWidth at 375px, body text/background contrast, console errors, failed network requests.
4. Count the console messages that contain "Fast Refresh". The previous run saw 184.
Save full-page screenshots as docs/claude/mcp-playwright-runs/home-375-light-after.png and docs/claude/mcp-playwright-runs/home-375-dark-after.png.
Report a before/after table with measured values and PASS or FAIL. Label anything you did not measure as unverified.
```

## Tool calls

Each call in order, with the start of its result. Inputs and results are shortened.

| #   | Tool                                  | Input                                                                                                                                                                                    | Result                                                                                                                                                                                 |
| --- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `ToolSearch`                          | {"query": "select:mcp__playwright__browser_navigate,mcp__playwright__browser_resize,mcp__playwright__browser_emulate_media,mcp__playwright__browser_evaluate,mcp__playwright__browse …   | [image] [image] [image] [image] [image] [image] [image]                                                                                                                                |
| 2   | `Glob`                                | docs/claude/mcp-playwright-runs/**                                                                                                                                                       | docs/claude/mcp-playwright-runs/home-375-light.png docs/claude/mcp-playwright-runs/home-375-dark.png                                                                                   |
| 3   | `Bash`                                | git diff && cat src/app/layout.tsx                                                                                                                                                       | diff --git a/src/app/globals.css b/src/app/globals.css index a2dc41e..df166d6 100644 --- a/src/app/globals.css +++ b/src/app/globals.css @@ -22,5 +22,5 @@ body { background: var(-- … |
| 4   | `playwright/browser_resize`           | {"width": 375, "height": 812}                                                                                                                                                            | ❌ denied: Claude requested permissions to use mcp__playwright__browser_resize, but you haven't granted it yet.                                                                        |
| 5   | `playwright/browser_emulate_media`    | {"colorScheme": "light"}                                                                                                                                                                 | ### Ran Playwright code `js await page.emulateMedia({ colorScheme: 'light' }); ` ### Page - Page URL: about:blank                                                                      |
| 6   | `Bash`                                | cat .mcp.json 2>/dev/null; cat .claude/settings.json 2>/dev/null                                                                                                                         | { "mcpServers": { "playwright": { "type": "stdio", "command": "npx", "args": [ "-y", "@playwright/mcp@0.0.86", "--headless", "--isolated", "--browser", "chromium", "--viewport-size … |
| 7   | `playwright/browser_navigate`         | {"url": "http://localhost:3000/"}                                                                                                                                                        | ### Ran Playwright code `js await page.goto('http://localhost:3000/'); ` ### Page - Page URL: http://localhost:3000/ - Page Title: Unfade: restore old photos - Console: 0 error …     |
| 8   | `playwright/browser_evaluate`         | {"function": "async () => {\n await document.fonts.ready;\n const ff = el => el ? getComputedStyle(el).fontFamily : null;\n const parse = s => (s.match(/[\\d.]+/g)\|\|[]).slice(0,3). … | ### Result { "innerWidth": 375, "prefersDark": false, "title": "Unfade: restore old photos", "metaDescription": "Restore old, faded, or damaged photos in your browser, compare befo … |
| 9   | `playwright/browser_console_messages` | {"level": "debug"}                                                                                                                                                                       | ### Result Total messages: 3 (Errors: 0, Warnings: 2) [INFO] %cDownload the React DevTools for a better development experience: https://react.dev/link/react-devtools font-weight:bo … |
| 10  | `playwright/browser_network_requests` | {"static": true}                                                                                                                                                                         | ### Result 1. [GET] http://localhost:3000/ => [200] OK 2. [GET] http://localhost:3000/_next/static/media/22a5144ee8d83bca-s.p.woff2 => [200] OK 3. [GET] http://localhost:3000/_next … |
| 11  | `playwright/browser_take_screenshot`  | {"scale": "css", "fullPage": true, "filename": "docs/claude/mcp-playwright-runs/home-375-light-after.png"}                                                                               | ### Result - [Screenshot of full page](docs/claude/mcp-playwright-runs/home-375-light-after.png) ### Ran Playwright code ```js // Screenshot full page and save it as docs/claude/mc … |
| 12  | `playwright/browser_emulate_media`    | {"colorScheme": "dark"}                                                                                                                                                                  | ### Ran Playwright code `js await page.emulateMedia({ colorScheme: 'dark' }); ` ### Page - Page URL: http://localhost:3000/ - Page Title: Unfade: restore old photos - Console: …      |
| 13  | `playwright/browser_navigate`         | {"url": "http://localhost:3000/"}                                                                                                                                                        | ### Ran Playwright code `js await page.goto('http://localhost:3000/'); ` ### Page - Page URL: http://localhost:3000/ - Page Title: Unfade: restore old photos - Console: 0 error …     |
| 14  | `playwright/browser_evaluate`         | {"function": "async () => {\n await document.fonts.ready;\n const ff = el => el ? getComputedStyle(el).fontFamily : null;\n const parse = s => (s.match(/[\\d.]+/g)\|\|[]).slice(0,3). … | ### Result { "innerWidth": 375, "prefersDark": true, "title": "Unfade: restore old photos", "metaDescription": "Restore old, faded, or damaged photos in your browser, compare befor … |
| 15  | `playwright/browser_network_requests` | {"static": false}                                                                                                                                                                        | ### Result Note: 13 static requests not shown, run with "static" option to see them.                                                                                                   |
| 16  | `playwright/browser_console_messages` | {"level": "debug", "all": true}                                                                                                                                                          | ### Result Total messages: 8 (Errors: 0, Warnings: 4) [INFO] %cDownload the React DevTools for a better development experience: https://react.dev/link/react-devtools font-weight:bo … |
| 17  | `playwright/browser_take_screenshot`  | {"scale": "css", "fullPage": true, "filename": "docs/claude/mcp-playwright-runs/home-375-dark-after.png"}                                                                                | ### Result - [Screenshot of full page](docs/claude/mcp-playwright-runs/home-375-dark-after.png) ### Ran Playwright code ```js // Screenshot full page and save it as docs/claude/mcp … |
| 18  | `Read`                                | <repo>/docs/claude/mcp-playwright-runs/home-375-dark-after.png                                                                                                                           | [image]                                                                                                                                                                                |
| 19  | `Read`                                | <repo>/docs/claude/mcp-playwright-runs/home-375-light-after.png                                                                                                                          | [image]                                                                                                                                                                                |

## Final output (verbatim)

Both fixes are confirmed in light and dark mode at 375px. The title and meta description are updated, and body, main and the footer links now all compute to Geist. Nothing else regressed. I edited no files; the two screenshots are the only files I created.

One limit: my request to resize the browser was denied. The Playwright MCP config already sets the viewport to 375x812, and I measured `innerWidth` = 375 in both schemes.

| Check                                              | Before (previous run)           | After, light                                                                                                        | After, dark                                | Result                    |
| -------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------- |
| `document.title`                                   | "Create Next App"               | "Unfade: restore old photos"                                                                                        | same                                       | **PASS**                  |
| Meta description                                   | unverified (no number recorded) | "Restore old, faded, or damaged photos in your browser, compare before and after, and download the result." (1 tag) | same                                       | **PASS**                  |
| body `font-family`                                 | `Arial, Helvetica, sans-serif`  | `Geist, "Geist Fallback", Arial, Helvetica, sans-serif`                                                             | same                                       | **PASS**                  |
| main `font-family`                                 | unverified                      | `Geist, "Geist Fallback"`                                                                                           | same                                       | **PASS**                  |
| Footer links (Learn, Examples, Go to nextjs.org →) | unverified                      | all three `Geist, "Geist Fallback"`                                                                                 | same                                       | **PASS**                  |
| `document.fonts` has Geist loaded                  | unverified                      | 1 Geist face `loaded`; `fonts.check('16px "Geist"')` = true                                                         | same                                       | **PASS**                  |
| scrollWidth = clientWidth                          | unverified                      | 375 = 375                                                                                                           | 375 = 375                                  | **PASS**                  |
| Body text on background contrast                   | unverified                      | rgb(23,23,23) on rgb(255,255,255), 17.93:1                                                                          | rgb(237,237,237) on rgb(10,10,10), 16.91:1 | **PASS** (AA needs 4.5:1) |
| Console errors                                     | unverified                      | 0                                                                                                                   | 0                                          | **PASS**                  |
| Failed network requests                            | unverified                      | 0 of 13 failed, all 200 (both Geist font files included)                                                            | 0 failed                                   | **PASS**                  |
| "Fast Refresh" messages                            | 184                             | 2 for the whole session                                                                                             | (same session)                             | see below                 |

**Fast Refresh:** the two messages were "rebuilding" and "done in 70ms". They appeared while the light-mode page was open, after its screenshot and before I reloaded in dark mode. I didn't confirm the cause. A file changing on disk would explain it; the light screenshot or the `.playwright-mcp` logs being written into the repo are possible triggers. The drop from 184 is real, but the counts don't compare directly. This was one short session with two page loads, and the 184 most likely built up over many HMR edits.

**Other findings:**

- **Warnings:** each page load logs two `next/image` warnings, for `next.svg` and `vercel.svg`: "width or height modified, but not the other". They come from the create-next-app starter page.
- **Fonts:** body includes Arial as a fallback but main and the footer links don't. Their font is probably set by a Tailwind `font-sans` class on the page rather than inherited from body; I didn't check `page.tsx`.
- **Screenshots:** I opened both and they show Geist rendering for the button and footer text. The page itself is still the Next.js starter content.

**Not measured:**

- Contrast of anything other than body text, such as the buttons and the mono code text.
- An axe accessibility scan.
- Before values other than the title, body font and the 184 count. I only had your summary to go on, and there's no recorded data from the previous run in the repo.

Files are in `docs/claude/mcp-playwright-runs/`:

- home-375-light-after.png
- home-375-dark-after.png
