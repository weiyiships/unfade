import type { Locator, Page } from "@playwright/test";
import {
  expect,
  expectNoAxeViolations,
  restore,
  test,
  uploadPhoto,
} from "./support";

// #77: the responsive workspace (the panel in a sheet below lg), touch
// gestures on the canvas, focus visibility, reduced motion, and axe at
// 375px and 1440px in light and dark.

const DESKTOP = { viewport: { width: 1440, height: 900 }, hasTouch: false };

function adjustmentsButton(page: Page) {
  return page
    .getByRole("toolbar", { name: "Image tools" })
    .getByRole("button", { name: "Adjustments" });
}

function restoreButton(page: Page) {
  return page.getByRole("button", { name: "Restore photo", exact: true });
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} mode`, () => {
    test.use({ colorScheme });

    test(`axe is clean at 375px, with the sheet open and closed (${colorScheme})`, async ({
      page,
    }) => {
      await uploadPhoto(page);
      await expect(
        page.getByRole("img", { name: "Original photo" }),
      ).toBeVisible({ timeout: 15_000 });
      await expectNoAxeViolations(page);

      await adjustmentsButton(page).click();
      const sheet = page.getByRole("dialog", { name: "Adjustments" });
      await expect(sheet).toBeVisible();
      // Measure contrast once the sheet has finished fading in.
      await sheet.evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
      );
      await expectNoAxeViolations(page);
      await page.keyboard.press("Escape");

      await restore(page);
      await expectNoAxeViolations(page);
    });

    test.describe("at 1440px", () => {
      test.use(DESKTOP);

      test(`axe is clean at 1440px (${colorScheme})`, async ({ page }) => {
        await uploadPhoto(page);
        await expect(
          page.getByRole("img", { name: "Original photo" }),
        ).toBeVisible({ timeout: 15_000 });
        await expectNoAxeViolations(page);

        await restore(page);
        await expectNoAxeViolations(page);
      });
    });
  });
}

test("at 375px the adjustments open in a sheet from the keyboard, and Restore stays on the page", async ({
  page,
}) => {
  await uploadPhoto(page);

  // The primary action is reachable without opening the sheet.
  const panel = page.getByRole("complementary", { name: "Adjustments" });
  await expect(panel.getByRole("switch")).toHaveCount(0);
  await restoreButton(page).scrollIntoViewIfNeeded();
  await expect(restoreButton(page)).toBeInViewport({ ratio: 1 });

  const trigger = adjustmentsButton(page);
  // While the modal sheet is open, the rest of the page is aria-hidden.
  const triggerElement = page.locator('[data-slot="sheet-trigger"]');
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.focus();
  await page.keyboard.press("Enter");

  const sheet = page.getByRole("dialog", { name: "Adjustments" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toBeFocused();
  await expect(triggerElement).toHaveAttribute("aria-expanded", "true");
  const faces = sheet.getByRole("switch", { name: /Face enhancement/ });
  await expect(faces).toBeVisible();

  // A change made in the sheet is kept after it closes.
  await faces.click();
  await expect(faces).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole("switch", { name: /Face enhancement/ }),
  ).toBeChecked();
  // The close button is named and has a tooltip.
  const close = sheet.getByRole("button", { name: "Close" });
  await close.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Close");
  await close.click();
  await expect(sheet).toBeHidden();

  // The sheet's options are what Restore sends.
  const started = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/restorations",
  );
  await restoreButton(page).click();
  expect((await started).postDataJSON()).toEqual(
    expect.objectContaining({
      options: expect.objectContaining({ faces: true }),
    }),
  );
});

test.describe("at 1440px", () => {
  test.use(DESKTOP);

  test("the panel stays beside the canvas, with no sheet button", async ({
    page,
  }) => {
    await uploadPhoto(page);

    await expect(
      page
        .getByRole("complementary", { name: "Adjustments" })
        .getByRole("switch", { name: /Face enhancement/ }),
    ).toBeVisible();
    await expect(adjustmentsButton(page)).toHaveCount(0);
  });

  test("every control in the workspace shows a focus ring, the canvas included", async ({
    page,
  }) => {
    await uploadPhoto(page);
    await expect(page.getByTestId("zoom-level")).toHaveText(/%$/);

    const seen: string[] = [];
    const missing: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement)) return null;
        if (!el.closest("main, aside")) return null;
        const style = getComputedStyle(el);
        const ring = style.boxShadow !== "none";
        const outline =
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
        return {
          name:
            el.getAttribute("aria-label") ??
            el.textContent?.trim().slice(0, 40) ??
            el.tagName,
          visible: el.matches(":focus-visible") && (ring || outline),
        };
      });
      if (!focused) continue;
      seen.push(focused.name);
      if (!focused.visible) missing.push(focused.name);
      if (focused.name === "Restore photo") break;
    }

    expect(seen).toEqual(
      expect.arrayContaining(["Fullscreen", "Photo", "Restore photo"]),
    );
    expect(missing).toEqual([]);
  });

  test("icon-only toolbar buttons have a tooltip with their name", async ({
    page,
  }) => {
    await uploadPhoto(page);
    await restore(page);
    const toolbar = page.getByRole("toolbar", { name: "Image tools" });

    for (const name of ["Zoom in", "Fullscreen"]) {
      const button = toolbar.getByRole("button", { name });
      await button.hover();
      await expect(page.getByRole("tooltip")).toHaveText(name);
      // Radix closes a tooltip on the pointer's next move outside it. Move
      // straight up into the header: a diagonal path can cross a neighboring
      // toolbar button and open that one's tooltip instead.
      const box = await button.boundingBox();
      if (!box) throw new Error(`${name} has no layout`);
      await page.mouse.move(box.x + box.width / 2, 0, { steps: 4 });
      await expect(page.getByRole("tooltip")).toHaveCount(0);
    }
    // At this width the comparison views show text, and keep their tooltips.
    await toolbar.getByRole("radio", { name: "Side by side" }).hover();
    await expect(page.getByRole("tooltip")).toHaveText("Side by side");
  });
});

/** Finger input as the browser gets it (Chromium DevTools protocol). */
async function touch(
  page: Page,
  moves: Array<Array<{ x: number; y: number }>>,
) {
  const cdp = await page.context().newCDPSession(page);
  const points = (frame: Array<{ x: number; y: number }>) =>
    frame.map((p, id) => ({ ...p, id }));
  const [first, ...rest] = moves;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: points(first ?? []),
  });
  for (const frame of rest) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: points(frame),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

async function centerOf(canvas: Locator) {
  await canvas.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await canvas.boundingBox();
  if (!box) throw new Error("the canvas has no layout");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const percent = async (zoomLevel: Locator) =>
  parseFloat((await zoomLevel.textContent()) ?? "0");

test("at 375px two fingers pinch to zoom, and one finger pans the photo", async ({
  page,
}) => {
  await uploadPhoto(page);
  const canvas = page.getByRole("region", { name: "Photo" });
  const zoomLevel = page.getByTestId("zoom-level");
  const layer = page.getByTestId("canvas-transform").first();
  await expect(zoomLevel).toHaveText(/%$/);
  const fitted = await percent(zoomLevel);

  // Pinch out: the fingers move apart around the center.
  const c = await centerOf(canvas);
  const frames = [];
  for (let i = 0; i <= 8; i++) {
    const half = 20 + i * 8;
    frames.push([
      { x: c.x - half, y: c.y },
      { x: c.x + half, y: c.y },
    ]);
  }
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await touch(page, frames);
  await expect.poll(() => percent(zoomLevel)).toBeGreaterThan(fitted * 2);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

  // One finger drags the zoomed photo.
  const zoomed = await layer.evaluate((el) => el.style.transform);
  const dragFrames = [];
  for (let i = 0; i <= 8; i++) {
    dragFrames.push([{ x: c.x + 60 - i * 15, y: c.y + 40 - i * 10 }]);
  }
  await touch(page, dragFrames);
  await expect
    .poll(() => layer.evaluate((el) => el.style.transform))
    .not.toBe(zoomed);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);

  // Pinch in: back towards fit.
  const pinchedIn = await percent(zoomLevel);
  await touch(page, [...frames].reverse());
  await expect.poll(() => percent(zoomLevel)).toBeLessThan(pinchedIn);
});

/** The element's animation duration in seconds. */
const animationSeconds = (locator: Locator) =>
  locator.evaluate((el) => parseFloat(getComputedStyle(el).animationDuration));

test("reduced motion turns off the sheet's slide and the spinner", async ({
  page,
}) => {
  await uploadPhoto(page);
  const sheet = page.getByRole("dialog", { name: "Adjustments" });

  // Normally the sheet slides in.
  await adjustmentsButton(page).click();
  await expect(sheet).toBeVisible();
  expect(await animationSeconds(sheet)).toBeGreaterThan(0.05);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await adjustmentsButton(page).click();
  await expect(sheet).toBeVisible();
  expect(await animationSeconds(sheet)).toBeLessThan(0.001);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // The spinner in the Restore button stands still; the status line says
  // what is happening.
  await restoreButton(page).click();
  const spinner = page.locator('[data-slot="spinner"]').first();
  await expect(spinner).toBeAttached();
  expect(
    await spinner.evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await expect(page.getByRole("status")).toContainText("Restoring");
});
