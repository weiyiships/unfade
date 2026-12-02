# Playwright MCP run 1: home page audit (browser missing)

A fresh headless session (`claude -p "<prompt>" --mcp-config .mcp.json --strict-mcp-config --allowedTools <browser tools> Read Grep Glob --output-format stream-json`) was asked to audit the home page at 375px. The server connected, but the browser build it needs wasn't installed, so it measured nothing. The fix is setup step 1 in [`mcp-playwright.md`](../mcp-playwright.md).

| Field              | Value                                  |
| ------------------ | -------------------------------------- |
| Session id         | `3fd1028b-b2df-485e-a853-e35e1a8fb498` |
| MCP servers        | `playwright`: connected                |
| Model              | `claude-opus-5-5`                      |
| Turns              | 11                                     |
| Time               | 23 s                                   |
| Cost               | $0.47                                  |
| Permission denials | 2                                      |

The 2 denials were its attempts to install the browser itself with `npx … install-browser`, which isn't in `--allowedTools`. It stopped and asked instead of working around them. The `gh issue view` / `cat` Bash calls ran without a prompt because Claude Code allows simple read-only commands.

## Prompt

```text
The Unfade dev server is running at http://localhost:3000. Use the playwright MCP server (a headless Chromium at a 375x812 viewport) to check the home page against the parts of issue #3 and CLAUDE.md that only a real browser can verify. Read CLAUDE.md, docs/PRD.md and src/app for context. Do not edit any files.

Check, in both light and dark color schemes (use browser_emulate_media):
1. #3 criterion "Home page renders at 375px without horizontal scroll": compare document.documentElement.scrollWidth with clientWidth, and name any element whose right edge passes 375px.
2. Theme tokens: the computed background and text colors of body, and their WCAG contrast ratio.
3. Fonts: the computed font-family of body and of the main content, compared with what src/app/layout.tsx loads.
4. Console errors and warnings, and failed network requests.
5. The accessibility snapshot: page title, landmarks, headings, link and image names. Note anything that fails WCAG 2.2 AA or that is still create-next-app starter content rather than Unfade (PRD §1, CLAUDE.md "don't ship stock shadcn/ui styling").
6. Tap targets: any link or button smaller than 24x24 CSS px (WCAG 2.5.8).

Save full-page screenshots as docs/claude/mcp-playwright-runs/home-375-light.png and docs/claude/mcp-playwright-runs/home-375-dark.png.

Report each check as PASS or FAIL with the measured values as evidence, then a short list of what should be fixed, citing file:line in src/app. Label anything you did not measure as unverified.
```

## Tool calls

Each call in order, with the start of its result. Inputs and results are shortened.

| #   | Tool                               | Input                                                                                                                                                                                  | Result                                                                                                                                                                                 |
| --- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `ToolSearch`                       | {"query": "select:mcp__playwright__browser_navigate,mcp__playwright__browser_emulate_media,mcp__playwright__browser_evaluate,mcp__playwright__browser_snapshot,mcp__playwright__brow … | [image] [image] [image] [image] [image] [image] [image]                                                                                                                                |
| 2   | `Glob`                             | src/app/**/*                                                                                                                                                                           | src/app/favicon.ico src/app/globals.css src/app/layout.tsx src/app/page.tsx                                                                                                            |
| 3   | `Bash`                             | gh issue view 3 2>&1 \| head -60; cat .mcp.json; ls docs/claude                                                                                                                        | title: Scaffold Next.js app with TypeScript, Tailwind CSS, and shadcn/ui state: OPEN author: weiyiships (Weiyi Sun) labels: chore, p0 comments: 0 assignees: projects: Unfade (Sprin … |
| 4   | `Read`                             | <repo>/src/app/layout.tsx                                                                                                                                                              | 1 import type { Metadata } from "next"; 2 import { Geist, Geist_Mono } from "next/font/google"; 3 import "./globals.css"; 4 5 const geistSans = Geist({ 6 variable: "--font-geist-sa … |
| 5   | `Read`                             | <repo>/src/app/page.tsx                                                                                                                                                                | 1 import Image from "next/image"; 2 3 export default function Home() { 4 return ( 5 <div className="grid min-h-screen grid-rows-[20px_1fr_20px] items-center justify-items-center ga … |
| 6   | `Read`                             | <repo>/src/app/globals.css                                                                                                                                                             | 1 @import "tailwindcss"; 2 3 :root { 4 --background: #ffffff; 5 --foreground: #171717; 6 } 7 8 @theme inline { 9 --color-background: var(--background); 10 --color-foreground: var(- … |
| 7   | `playwright/browser_emulate_media` | {"colorScheme": "light"}                                                                                                                                                               | ### Error Error: Browser "chrome-for-testing" is not installed; expected executable at ~/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for …               |
| 8   | `playwright/browser_navigate`      | {"url": "http://localhost:3000"}                                                                                                                                                       | ### Error Error: Browser "chrome-for-testing" is not installed; expected executable at ~/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for …               |
| 9   | `Bash`                             | cd /tmp && npx -y @playwright/mcp@0.0.86 install-browser chrome-for-testing 2>&1 \| tail -5                                                                                            | ❌ denied: This Bash command contains multiple operations. The following part requires approval: cd /tmp && npx -y @playwright/mcp@0.0.86 install-browser chrome-for-testing 2>&1      |
| 10  | `Bash`                             | npx -y @playwright/mcp@0.0.86 install-browser chrome-for-testing                                                                                                                       | ❌ denied: This command requires approval                                                                                                                                              |

## Final output (verbatim)

I couldn't run any of the six checks. The Playwright MCP server has no browser to drive yet, so nothing on the page was measured.

**What happened:**

- My first calls to the server (`browser_emulate_media` and `browser_navigate`) both failed with:
  `Browser "chrome-for-testing" is not installed; expected executable at ~/Library/Caches/ms-playwright/chromium-1255/...`
- The error says to run `npx @playwright/mcp install-browser chrome-for-testing`. I tried that twice and the permission check didn't approve it either time, so I stopped there. The install only writes to `~/Library/Caches/ms-playwright`, not the repo.

**To unblock, either:**

1. Approve the install command, or run it yourself:
   ```
   npx -y @playwright/mcp@0.0.86 install-browser chrome-for-testing
   ```
2. Or add `"--executable-path", "<path to an installed Chrome>"` to the args in `.mcp.json`. That's a file edit, so I'd need your go-ahead, and the server has to restart afterwards.

After that I'll rerun all six checks in light and dark mode and save the two screenshots.

**What reading the code suggests (not checked in a browser):**

- **Starter content:** `src/app/page.tsx:1-103` is still the create-next-app page: Next.js logo, "Get started by editing", and links to Vercel and nextjs.org. The page title is "Create Next App" (`src/app/layout.tsx:16-17`). Nothing about Unfade (PRD §1) is there yet.
- **Fonts:** `layout.tsx:5-13` loads Geist and Geist Mono. But `globals.css:25` sets `body { font-family: Arial, Helvetica, sans-serif }`, which overrides the Geist variable on body. The page wrapper uses `font-sans` (`page.tsx:5`), so I expect body to compute to Arial and the main content to Geist.
- **Theme tokens:** `globals.css:3-20` has only `--background` and `--foreground`. There are no shadcn/ui tokens and no `components.json` setup, which #3 asks for.
- **Tap targets:** the footer links (`page.tsx:55-99`) are text with 16px icons. Their height probably depends on line height, so WCAG 2.5.8 (24×24) needs measuring.
- **Contrast:** #171717 on #ffffff and #ededed on #0a0a0a should both pass 4.5:1 easily, but that comes from the CSS source, not computed styles.
