import {
  appAlert,
  expect,
  expectNoAxeViolations,
  RESTORE_TIMEOUT,
  recordRequests,
  test,
  uploadPhoto,
  waitForRestored,
} from "./support";

// Criterion 3 of #20, the provider-failure path (FR-2). Runs only against
// the server whose fake provider fails each photo's first restoration
// (FAKE_PROVIDER_FAIL_EVERY_FIRST=1, playwright.config.ts), so the first
// attempt really fails on the server and the retry really succeeds.

test("a failed restoration shows an error, and Retry reuses the photo", async ({
  page,
}) => {
  const photoId = await uploadPhoto(page);
  const sent = recordRequests(page);
  const startBodies: unknown[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/restorations"
    ) {
      startBodies.push(request.postDataJSON());
    }
  });

  await page
    .getByRole("button", { name: "Restore photo", exact: true })
    .click();

  const alert = appAlert(page);
  await expect(alert).toContainText(
    "The restoration didn't work this time. Please try again.",
    { timeout: RESTORE_TIMEOUT },
  );
  // What to do next (#73), under the error.
  await expect(alert).toContainText(
    "Select Retry to run the same options on the same photo.",
  );
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await waitForRestored(page);
  await expect(appAlert(page)).toHaveCount(0);

  // Retry reused the uploaded photo: nothing was uploaded again, and both
  // attempts were for the same photo.
  expect(
    sent.filter((r) => /\/api\/(uploads|photos)$|\/api\/test\/blob/.test(r)),
  ).toEqual([]);
  expect(startBodies).toEqual([
    expect.objectContaining({ photoId }),
    expect.objectContaining({ photoId }),
  ]);
});
