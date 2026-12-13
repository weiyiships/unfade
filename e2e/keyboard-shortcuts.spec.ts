import {
  expect,
  expectNoAxeViolations,
  restore,
  test,
  uploadPhoto,
} from "./support";

// #76: keyboard shortcuts in the image workspace, on a desktop with a
// keyboard and a mouse.

test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false });

test("zoom, fit, 100%, Space+drag pan, and the shortcut list", async ({
  page,
}) => {
  await uploadPhoto(page);
  await restore(page);
  const level = page.getByTestId("zoom-level");
  const fitted = await level.textContent();
  const slider = page.getByRole("slider", { name: "Compare before and after" });

  await page.keyboard.press("1");
  await expect(level).toHaveText("100%");
  await page.keyboard.press("+");
  await expect(level).not.toHaveText("100%");
  await page.keyboard.press("0");
  await expect(level).toHaveText(fitted ?? "");

  // Typing in the slider moves the slider, never the zoom.
  await page.keyboard.press("+");
  const zoomed = await level.textContent();
  await slider.focus();
  await page.keyboard.press("0");
  await expect(level).toHaveText(zoomed ?? "");
  await slider.blur();

  // Space + drag pans, even over the divider, and leaves the divider alone.
  const canvas = page.getByRole("region", { name: "Before and after" });
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  if (!box) return;
  const transform = page.getByTestId("canvas-transform").first();
  const before = await transform.getAttribute("style");
  const sliderBefore = await slider.inputValue();
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.keyboard.down("Space");
  await expect(page.getByTestId("pan-override")).toHaveCSS("cursor", "grab");
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x - 80, center.y - 40, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Space");
  await expect(page.getByTestId("pan-override")).toHaveCount(0);
  expect(await transform.getAttribute("style")).not.toBe(before);
  expect(await slider.inputValue()).toBe(sliderBefore);

  // The shortcut list opens from the toolbar and closes on Escape.
  const toolbar = page.getByRole("toolbar", { name: "Image tools" });
  const button = toolbar.getByRole("button", { name: "Keyboard shortcuts" });
  await button.click();
  const list = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(list).toBeVisible();
  await expect(list).toContainText("Fit to view");
  await expectNoAxeViolations(page);
  // Shortcuts wait while it is open.
  await page.keyboard.press("1");
  await expect(level).toHaveText(zoomed ?? "");
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(button).toBeFocused();
});
