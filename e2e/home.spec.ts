import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Sample e2e test (#4): the upload page at 375px, in light and dark mode,
// with axe running in a real browser (color contrast included). The full
// upload → restore → compare → download flows are #20.

for (const colorScheme of ["light", "dark"] as const) {
  test(`home page works at 375px in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");

    await expect(
      page.getByRole("heading", { level: 1, name: "Bring an old photo back" }),
    ).toBeVisible();
    // The picker is a visually hidden input inside its label.
    await expect(page.getByLabel("Choose a photo")).toBeAttached();
    await expect(page.getByText("Choose a photo")).toBeVisible();

    const overflowsSideways = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowsSideways).toBe(false);

    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`,
      ),
    ).toEqual([]);
  });
}

// The showcase tiles (AutoCompare): a staggered CSS loop, and a still,
// hand-movable 50/50 split when the visitor prefers reduced motion.
const TILE = '[data-slot="auto-compare"]';

test("showcase tiles take turns and can be dragged", async ({ page }) => {
  await page.goto("/");
  const tiles = page.locator(TILE);
  await expect(tiles).toHaveCount(4);
  await page
    .getByRole("region", { name: "What Unfade can fix" })
    .scrollIntoViewIfNeeded();

  // The first tile plays one 6.8s reveal, and it alone.
  await expect(tiles.first()).toHaveAttribute("data-playing", "");
  const reveal = await tiles.first().evaluate((el) => {
    const anim = el.querySelector(".auto-compare-after")?.getAnimations()[0];
    return [anim?.effect?.getTiming().duration, anim?.playState];
  });
  expect(reveal).toEqual([6800, "running"]);
  const mostAtOnce = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let most = 0;
        const id = setInterval(() => {
          const n = document.querySelectorAll(
            '[data-slot="auto-compare"][data-playing]',
          ).length;
          most = Math.max(most, n);
        }, 50);
        setTimeout(() => {
          clearInterval(id);
          resolve(most);
        }, 1500);
      }),
  );
  expect(mostAtOnce).toBe(1);

  const first = tiles.first();
  const box = await first.boundingBox();
  if (!box) throw new Error("tile has no box");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.75, y, { steps: 4 });
  await page.mouse.up();
  await expect(first).toHaveAttribute("data-mode", "manual");
  await expect(
    page.getByRole("slider", {
      name: "Compare before and after: Repair damage",
    }),
  ).toHaveValue("75");
  // Grabbing the playing tile hands the turn to the next one.
  await expect(tiles.nth(1)).toHaveAttribute("data-playing", "");
  await expect(page.locator(`${TILE}[data-playing]`)).toHaveCount(1);

  await page.mouse.move(0, 0);
  await expect(first).toHaveAttribute("data-mode", "auto", { timeout: 5000 });
});

test("showcase tiles hold still under reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const tiles = page.locator(TILE);
  await expect(tiles).toHaveCount(4);
  const states = await tiles.evaluateAll((els) =>
    els.map((el) => {
      const after = el.querySelector(".auto-compare-after");
      return after
        ? [after.getAnimations().length, getComputedStyle(after).clipPath]
        : null;
    }),
  );
  expect(states).toEqual(Array(4).fill([0, "inset(0px 50% 0px 0px)"]));
});
