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

  await page.getByRole("button", { name: "Restore", exact: true }).click();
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

// #59: the handle drawn on the photo looked like the control but did nothing.
test("drag the comparison handle on the photo with a mouse and a finger", async ({
  page,
}) => {
  await uploadPhoto(page);
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await waitForRestored(page);

  const slider = page.getByRole("slider", { name: "Compare before and after" });
  const frame = page.getByRole("region", { name: "Before and after" });
  const handle = page.getByTestId("compare-divider").locator("> *").first();
  await expect(slider).toHaveValue("50");

  const box = await frame.boundingBox();
  if (!box) throw new Error("the photo frame has no layout");
  const xAt = (percent: number) => box.x + (box.width * percent) / 100;
  const centerOf = async () => {
    const h = await handle.boundingBox();
    if (!h) throw new Error("the handle has no layout");
    return { x: h.x + h.width / 2, y: h.y + h.height / 2 };
  };

  // Mouse.
  let start = await centerOf();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(xAt(25), start.y, { steps: 8 });
  await page.mouse.up();
  await expect(slider).toHaveValue("25");

  // Touch.
  start = await centerOf();
  await touchDrag(page, start, { x: xAt(75), y: start.y });
  await expect(slider).toHaveValue("75");

  // A vertical swipe on the photo, away from the handle, still scrolls the
  // page and leaves the divider alone.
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
