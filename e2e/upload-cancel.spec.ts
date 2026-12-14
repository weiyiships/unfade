import {
  appAlert,
  expect,
  expectNoAxeViolations,
  recordRequests,
  samplePhoto,
  test,
} from "./support";

// Canceling an upload in progress is not a failure: no error is shown, the
// drop zone comes back, nothing is saved, and the same photo can be chosen
// again right away.
test("cancels an upload in progress and lets the same photo be chosen again", async ({
  page,
}) => {
  // Hold the Blob upload open, as on a slow connection.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/test/blob**", async (route) => {
    await held;
    await route.abort().catch(() => undefined);
  });

  await page.goto("/");
  const photo = await samplePhoto();
  const sent = recordRequests(page);
  await page.getByLabel("Choose a photo").setInputFiles(photo);

  await expect(page.getByAltText("Your photo")).toBeVisible();
  await expect(page.getByTestId("drop-zone")).toHaveCount(0);
  // Let the preview's fade-in finish: mid-fade text is partly transparent,
  // which axe reads as low contrast. (The spinner's spin never ends.)
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) =>
          a.playState === "finished" ||
          a.effect?.getTiming().iterations === Infinity,
      ),
  );
  await expectNoAxeViolations(page);
  await page.getByRole("button", { name: "Cancel upload" }).click();

  await expect(page.getByTestId("drop-zone")).toBeVisible();
  await expect(page.getByAltText("Your photo")).toHaveCount(0);
  await expect(appAlert(page)).toHaveCount(0);
  release();
  // A canceled attempt can't come back and show an error or navigate.
  await page.waitForTimeout(500);
  await expect(appAlert(page)).toHaveCount(0);
  expect(sent).not.toContain("POST /api/photos");

  await page.unroute("**/api/test/blob**");
  await page.getByLabel("Choose a photo").setInputFiles(photo);
  await page.waitForURL(/\/photos\/[0-9a-f-]{36}$/, { timeout: 30_000 });
});
