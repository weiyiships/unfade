import type { Page } from "@playwright/test";
import {
  expect,
  expectNoAxeViolations,
  restore,
  test,
  uploadPhoto,
} from "./support";

// #71: the photo page is a workspace that fills the viewport on a desktop:
// toolbar, canvas, and the Adjustments panel, with the primary action in
// view and no page scrolling.

/** Neither the page nor the canvas area scrolls. */
async function expectNoScrolling(page: Page) {
  const page_ = await page.evaluate(() => ({
    scroll: document.documentElement.scrollHeight,
    height: window.innerHeight,
  }));
  expect(page_.scroll).toBeLessThanOrEqual(page_.height);
  const canvas = page.locator('[data-slot="workspace-canvas"]');
  const overflow = await canvas.evaluate((el) => ({
    vertical: el.scrollHeight - el.clientHeight,
    horizontal: el.scrollWidth - el.clientWidth,
  }));
  expect(overflow).toEqual({ vertical: 0, horizontal: 0 });
}

/**
 * The workspace's content box lines up with the header's: its left edge with
 * the Unfade logo, its right edge with the header's last button.
 */
async function expectAlignedWithHeader(page: Page) {
  const header = page.getByRole("banner");
  const logo = await header.getByRole("link", { name: "Unfade" }).boundingBox();
  const lastButton = await header
    .getByRole("navigation", { name: "Account" })
    .locator(":scope > *")
    .last()
    .boundingBox();
  const toolbar = await page
    .getByRole("toolbar", { name: "Image tools" })
    .boundingBox();
  const panel = await page.getByRole("complementary").boundingBox();
  expect(logo && lastButton && toolbar && panel).toBeTruthy();
  if (!logo || !lastButton || !toolbar || !panel) return;
  expect(Math.abs(toolbar.x - logo.x)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(panel.x + panel.width - (lastButton.x + lastButton.width)),
  ).toBeLessThanOrEqual(1);
}

test.describe("at 1440×900", () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false });

  test("the workspace fills a 1440×900 viewport with the primary action in view", async ({
    page,
  }) => {
    await uploadPhoto(page);

    const toolbar = page.getByRole("toolbar", { name: "Image tools" });
    const panel = page.getByRole("complementary", { name: "Adjustments" });
    const action = page.getByRole("button", {
      name: "Restore photo",
      exact: true,
    });
    await expect(toolbar).toBeInViewport();
    await expect(action).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("contentinfo")).toBeHidden();

    // The panel sits beside the canvas, about 20rem wide.
    const canvasBox = await page
      .getByRole("region", { name: "Photo" })
      .boundingBox();
    const panelBox = await panel.boundingBox();
    expect(canvasBox && panelBox).toBeTruthy();
    if (!canvasBox || !panelBox) return;
    expect(panelBox.width).toBeGreaterThanOrEqual(288);
    expect(panelBox.width).toBeLessThanOrEqual(320);
    expect(canvasBox.x + canvasBox.width).toBeLessThanOrEqual(panelBox.x);
    expect(canvasBox.height).toBeGreaterThan(500);
    await expectAlignedWithHeader(page);
    await expectNoScrolling(page);
    await expectNoAxeViolations(page);

    await restore(page);
    await expect(
      toolbar.getByRole("radiogroup", { name: "Comparison view" }),
    ).toBeVisible();
    await expect(
      toolbar.getByRole("button", { name: "Export" }),
    ).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "Apply changes", exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("status")).toHaveText(
      "Your restored photo is ready.",
    );

    // Zooming moves the photo inside the canvas, never the layout.
    for (let i = 0; i < 3; i++) {
      await toolbar.getByRole("button", { name: "Zoom in" }).click();
    }
    await expectNoScrolling(page);
    await expectNoAxeViolations(page);
  });

  test("the read-only restoration view uses the same shell", async ({
    page,
  }) => {
    await uploadPhoto(page);
    await restore(page);
    const restored = page.getByRole("img", { name: "Restored photo" }).first();
    const src = (await restored.getAttribute("src")) ?? "";
    const restorationId = src.split("/")[3];
    expect(restorationId).toBeTruthy();

    await page.goto(`/restorations/${restorationId}`);

    await expect(
      page.getByRole("complementary", { name: "Details" }),
    ).toBeVisible();
    await expect(
      page.getByRole("toolbar", { name: "Image tools" }),
    ).toBeInViewport();
    await expect(
      page.getByRole("link", { name: "Restore again with different options" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(
      page
        .getByRole("toolbar", { name: "Image tools" })
        .getByRole("button", { name: "Export" }),
    ).toBeEnabled();
    await expect(
      page.getByRole("slider", { name: "Compare before and after" }),
    ).toBeAttached();
    await expectAlignedWithHeader(page);
    await expectNoScrolling(page);
    await expectNoAxeViolations(page);
  });
});

// Below lg the panel's footer stacks under a 60dvh canvas, and the page
// scrolls; the adjustments themselves open in a sheet (#77,
// responsive-a11y.spec.ts).
test("at 375px the panel stacks under the canvas and the action stays reachable", async ({
  page,
}) => {
  await uploadPhoto(page);

  const viewportHeight = page.viewportSize()?.height ?? 0;
  const canvasArea = page.locator('[data-slot="workspace-canvas"]');
  const canvasBox = await canvasArea.boundingBox();
  const panelBox = await page
    .getByRole("complementary", { name: "Adjustments" })
    .boundingBox();
  expect(canvasBox && panelBox).toBeTruthy();
  if (!canvasBox || !panelBox) return;
  expect(canvasBox.height).toBeCloseTo(viewportHeight * 0.6, -1);
  expect(panelBox.y).toBeGreaterThanOrEqual(canvasBox.y + canvasBox.height);

  // Scrolling the page (outside the canvas) brings the action into view.
  const action = page.getByRole("button", {
    name: "Restore photo",
    exact: true,
  });
  await action.scrollIntoViewIfNeeded();
  await expect(action).toBeInViewport({ ratio: 1 });
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(sideways).toBe(false);
  // The footer follows the workspace on small screens.
  await expect(page.getByRole("contentinfo")).toBeAttached();
  await expectNoAxeViolations(page);
});
