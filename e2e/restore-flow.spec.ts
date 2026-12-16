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

/**
 * Downloads the restored photo through the Export dialog (#74), in the
 * toolbar (#71).
 */
async function download(page: Page, format: "PNG" | "JPEG") {
  await page
    .getByRole("toolbar", { name: "Image tools" })
    .getByRole("button", { name: "Export" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Export photo" });
  await expect(dialog).toBeVisible();
  if (format === "JPEG")
    await dialog.getByRole("radio", { name: "JPEG" }).click();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: `Download ${format}` }).click(),
  ]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const path = await file.path();
  return { name: file.suggestedFilename(), bytes: await readFile(path) };
}

test("upload, restore, compare, and download a photo", async ({ page }) => {
  await page.goto("/");
  await expectNoAxeViolations(page);

  await uploadPhoto(page);
  // On the canvas (#68, #71) the photo has a size once it has loaded.
  await expect(page.getByRole("img", { name: "Original photo" })).toBeVisible({
    timeout: 15_000,
  });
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

  const sideBySide = page.getByRole("radio", { name: "Side by side" });
  await sideBySide.click();
  await expect(sideBySide).toHaveAttribute("aria-checked", "true");
  // Fitted to view once the photos load; zooming in changes the readout.
  const zoomLevel = page.getByTestId("zoom-level");
  await expect(zoomLevel).toHaveText(/%$/);
  const fitted = (await zoomLevel.textContent()) ?? "";
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(zoomLevel).not.toHaveText(fitted);
  await expectNoAxeViolations(page);

  // Download, in both formats, named after the original.
  const png = await download(page, "PNG");
  expect(png.name).toBe("grandma 1952-restored.png");
  expect([...png.bytes.subarray(0, 4)]).toEqual(PNG_SIGNATURE);

  const jpeg = await download(page, "JPEG");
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

// #59, #68: the divider is moved by dragging its line (or the keyboard);
// dragging anywhere else on the canvas pans the photo.
test("move the comparison divider by its line, and pan elsewhere, with a mouse, a finger, and the keyboard", async ({
  page,
}) => {
  await uploadPhoto(page);
  await page
    .getByRole("button", { name: "Restore photo", exact: true })
    .click();
  await waitForRestored(page);

  const slider = page.getByRole("slider", { name: "Compare before and after" });
  const canvas = page.getByRole("region", { name: "Before and after" });
  const layer = page.getByTestId("canvas-transform").first();
  const transform = () => layer.evaluate((el) => el.style.transform);
  await expect(slider).toHaveValue("50");
  await expect(page.getByTestId("zoom-level")).toHaveText(/%$/);

  // The mouse and touch below use viewport coordinates, so the canvas must
  // be on screen, and clear of the sticky header, when it's measured.
  async function measure() {
    await canvas.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = await canvas.boundingBox();
    if (!box) throw new Error("the canvas has no layout");
    return {
      xAt: (percent: number) => box.x + (box.width * percent) / 100,
      nearTop: box.y + 15,
      midY: box.y + box.height / 2,
      box,
    };
  }
  const { xAt, nearTop } = await measure();

  // Mouse: hovering alone does nothing; dragging the line moves it.
  await page.mouse.move(xAt(30), nearTop, { steps: 4 });
  await expect(slider).toHaveValue("50");
  await page.mouse.move(xAt(50), nearTop, { steps: 2 });
  await page.mouse.down();
  await page.mouse.move(xAt(20), nearTop, { steps: 4 });
  await page.mouse.up();
  await expect(slider).toHaveValue("20");
  await page.mouse.move(xAt(60), nearTop, { steps: 4 });
  await expect(slider).toHaveValue("20");
  await page.mouse.move(1, 1);

  // Touch: a finger drags the line.
  await touchDrag(page, { x: xAt(20), y: nearTop }, { x: xAt(75), y: nearTop });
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

  // Zoomed in, a drag elsewhere pans the photo and leaves the divider alone.
  // The sample photo is tiny (64 × 48), so it fits at a high zoom already.
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: "Zoom in" }).click();
  }
  const zoomedView = await measure();
  const midY = zoomedView.midY;
  const box = zoomedView.box;
  const zoomed = await transform();
  await page.mouse.move(zoomedView.xAt(30), midY);
  await page.mouse.down();
  await page.mouse.move(zoomedView.xAt(10), midY - 20, { steps: 4 });
  await page.mouse.up();
  await expect.poll(transform).not.toBe(zoomed);
  await expect(slider).toHaveValue("75");

  // A vertical finger swipe on the canvas pans the photo, not the page.
  const panned = await transform();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await touchDrag(
    page,
    { x: zoomedView.xAt(15), y: box.y + box.height - 10 },
    { x: zoomedView.xAt(15), y: box.y + 10 },
  );
  await expect.poll(transform).not.toBe(panned);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  await expect(slider).toHaveValue("75");

  await expectNoAxeViolations(page);
});
