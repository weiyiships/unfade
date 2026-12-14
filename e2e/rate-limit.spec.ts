import {
  appAlert,
  expect,
  expectNoAxeViolations,
  test,
  uploadPhoto,
} from "./support";

// Criterion 3 of #20, the rate-limit path (FR-2: 10 restorations per IP an
// hour for visitors). This test's own client IP (support.ts) gives it a
// fresh bucket.

const LIMIT = 10;

test("the restoration after the hourly limit shows the limit message", async ({
  page,
}) => {
  const photoId = await uploadPhoto(page);

  // Use up the limit through the API, with the page's cookie and IP.
  for (let i = 0; i < LIMIT; i++) {
    const response = await page.request.post("/api/restorations", {
      data: { photoId, options: {} },
    });
    expect(response.status()).toBe(201);
  }

  await page
    .getByRole("button", { name: "Restore photo", exact: true })
    .click();

  await expect(appAlert(page)).toContainText(
    "You've reached the limit of 10 restorations an hour. Try again in",
  );
  await expectNoAxeViolations(page);
});
