import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import {
  expect,
  expectNoAxeViolations,
  test,
  uploadPhoto,
  waitForRestored,
} from "./support";

// Criterion 1 of #20: upload → restore → compare → download, as a visitor.

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

async function download(page: Page, linkName: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: linkName }).click(),
  ]);
  const path = await file.path();
  return { name: file.suggestedFilename(), bytes: await readFile(path) };
}

test("upload, restore, compare, and download a photo", async ({ page }) => {
  await page.goto("/");
  await expectNoAxeViolations(page);

  await uploadPhoto(page);
  await expect(page.getByRole("img", { name: "Original photo" })).toBeVisible();
  await expectNoAxeViolations(page);

  await page
    .getByRole("button", { name: "Restore photo", exact: true })
    .click();
  await expect(
    page.getByText("Restoring your photo… This usually takes under a minute."),
  ).toBeVisible();
  await waitForRestored(page);
  await expectNoAxeViolations(page);

  // Compare: slider, side by side, zoom.
  const slider = page.getByRole("slider", { name: "Compare before and after" });
  const before = await slider.getAttribute("aria-valuetext");
  await slider.fill("80");
  await expect(slider).not.toHaveAttribute("aria-valuetext", before ?? "");

  await page.getByRole("button", { name: "Side by side" }).click();
  await expect(
    page.getByRole("button", { name: "Side by side" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByTestId("zoom-level")).toHaveText("2×");
  await expectNoAxeViolations(page);

  // Download, in both formats, named after the original.
  const png = await download(page, "Download PNG");
  expect(png.name).toBe("grandma 1952-restored.png");
  expect([...png.bytes.subarray(0, 4)]).toEqual(PNG_SIGNATURE);

  const jpeg = await download(page, "Download JPEG");
  expect(jpeg.name).toBe("grandma 1952-restored.jpg");
  expect([...jpeg.bytes.subarray(0, 3)]).toEqual(JPEG_SIGNATURE);
});

/** Touch input as the browser gets it from a finger (Chromium DevTools protocol). */
async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  const cdp = await page.context().newCDPSession(page);
  const steps = 8;
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [from],
  });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: from.x + ((to.x - from.x) * i) / steps,
          y: from.y + ((to.y - from.y) * i) / steps,
        },
      ],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

// #59: the divider is moved on the photo itself, not with a bar under it.
test("move the comparison divider on the photo with a mouse, a finger, and the keyboard", async ({
  page,
}) => {
  await uploadPhoto(page);
  await page
    .getByRole("button", { name: "Restore photo", exact: true })
    .click();
  await waitForRestored(page);

  const slider = page.getByRole("slider", { name: "Compare before and after" });
  const frame = page.getByRole("region", { name: "Before and after" });
  await expect(slider).toHaveValue("50");

  // The mouse and touch below use viewport coordinates, so the photo must be
  // on screen, and clear of the sticky header, when it's measured. On CI's
  // runner, restoring leaves the photo scrolled above the viewport, and just
  // scrolling it into view leaves its top under the header.
  await frame.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await frame.boundingBox();
  if (!box) throw new Error("the photo frame has no layout");
  const xAt = (percent: number) => box.x + (box.width * percent) / 100;
  const nearTop = box.y + 15;

  // Mouse: hovering alone does nothing; click and drag moves the divider.
  await page.mouse.move(xAt(30), nearTop, { steps: 4 });
  await expect(slider).toHaveValue("50");
  await page.mouse.down();
  await expect(slider).toHaveValue("30");
  await page.mouse.move(xAt(20), nearTop, { steps: 4 });
  await page.mouse.up();
  await expect(slider).toHaveValue("20");
  await page.mouse.move(xAt(60), nearTop, { steps: 4 });
  await expect(slider).toHaveValue("20");
  await page.mouse.move(1, 1);

  // Touch: a sideways drag anywhere on the photo.
  await touchDrag(page, { x: xAt(40), y: nearTop }, { x: xAt(75), y: nearTop });
  await expect(slider).toHaveValue("75");

  // Keyboard: the range input still takes arrows, Home, and End.
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("76");
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("0");
  await page.keyboard.press("End");
  await expect(slider).toHaveValue("100");
  await slider.fill("75");
  await slider.blur();

  // A vertical swipe on the photo still scrolls the page and leaves the
  // divider alone.
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await touchDrag(
    page,
    { x: xAt(15), y: box.y + box.height - 10 },
    { x: xAt(15), y: box.y + 10 },
  );
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(scrollBefore);
  await expect(slider).toHaveValue("75");

  await expectNoAxeViolations(page);
});
