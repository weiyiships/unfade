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
