import { randomBytes, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test as base } from "@playwright/test";
import sharp from "sharp";

/**
 * Every test gets its own client IP. Visitors' restoration limits are keyed
 * by `x-vercel-forwarded-for` (src/lib/rate-limit/keys.ts), so without this
 * all tests would share one bucket of 10 an hour. IPv6 documentation range.
 */
export const test = base.extend({
  extraHTTPHeaders: async ({}, provide) => {
    await provide({
      "x-vercel-forwarded-for": `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`,
    });
  },
});

export { expect };

/**
 * axe in a real browser, WCAG 2.1 A and AA, color contrast included. Run it
 * on each new screen.
 */
export async function expectNoAxeViolations(page: Page): Promise<void> {
  // During a client-side navigation Next briefly leaves the title empty;
  // don't check a page that is still changing.
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    violations.map(
      (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
    ),
  ).toEqual([]);
}

/**
 * The app's error alert. Scoped to <main> and the workspace's panel
 * (<aside>, #71): Next's route announcer is also a role="alert" element.
 */
export function appAlert(page: Page) {
  return page.locator("main, aside").getByRole("alert");
}

export const PHOTO_NAME = "grandma 1952.jpg";

/**
 * A small synthetic JPEG made in memory: no image files are committed and no
 * real people's photos are used (CLAUDE.md testing strategy).
 */
export async function samplePhoto() {
  const buffer = await sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: { r: 150, g: 120, b: 90 },
    },
  })
    .jpeg()
    .toBuffer();
  return { name: PHOTO_NAME, mimeType: "image/jpeg", buffer };
}

/** Picks a photo on the home page and waits for its photo page. */
export async function uploadPhoto(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByLabel("Choose a photo").setInputFiles(await samplePhoto());
  await page.waitForURL(/\/photos\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  await expect(
    page.getByRole("complementary", { name: "Adjustments" }),
  ).toBeVisible();
  return page.url().split("/").pop() ?? "";
}

/** The fake provider takes 3 seconds; the dev server may still be compiling. */
export const RESTORE_TIMEOUT = 30_000;

/** Waits until the restored photo is shown. */
export async function waitForRestored(page: Page): Promise<void> {
  await expect(page.getByText("Your restored photo is ready.")).toBeVisible({
    timeout: RESTORE_TIMEOUT,
  });
}

/** Restores with the default options and waits for the comparison. */
export async function restore(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Restore photo", exact: true })
    .click();
  await waitForRestored(page);
}

export type Account = { name: string; email: string; password: string };

export function newAccount(): Account {
  return {
    name: "E2E Tester",
    email: `e2e-${randomUUID()}@example.com`,
    password: "correct horse battery",
  };
}

/** Signs up through the form and waits for the logged-in header. */
export async function signUp(page: Page, account: Account): Promise<void> {
  await page.goto("/signup");
  await page.getByLabel("Name").fill(account.name);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("link", { name: "My photos" })).toBeVisible({
    timeout: 30_000,
  });
}

/** Paths of requests the page sends, for asserting what was (not) sent. */
export function recordRequests(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    paths.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  return paths;
}
