import {
  expect,
  expectNoAxeViolations,
  newAccount,
  restore,
  signUp,
  test,
  uploadPhoto,
} from "./support";

// Criterion 2 of #20: signup and login → restoration history → delete.

test("an account keeps its restorations across logging out and back in, then deletes one", async ({
  page,
}) => {
  const account = newAccount();
  await page.goto("/signup");
  await expect(page).toHaveTitle("Sign up · Unfade");
  await expectNoAxeViolations(page);
  await signUp(page, account);

  const photoId = await uploadPhoto(page);
  await restore(page);

  // History lists the restoration, which opens without restoring again.
  await page.getByRole("link", { name: "My photos" }).click();
  await expect(page).toHaveTitle("My photos · Unfade");
  await expect(page.getByRole("heading", { name: "My photos" })).toBeVisible();
  const entries = page.getByRole("listitem");
  await expect(entries).toHaveCount(1);
  await expect(entries.first()).toContainText("General restoration");
  await expectNoAxeViolations(page);

  await entries.first().getByRole("link").click();
  // The dev server may still be compiling the workspace on first visit.
  await expect(page).toHaveTitle("Your restored photo · Unfade", {
    timeout: 30_000,
  });
  // The read-only workspace (#71): its h1 is for screen readers, and the
  // Details panel holds the summary. At 375px it opens in a sheet from the
  // toolbar (#77).
  await expect(
    page.getByRole("heading", { level: 1, name: "Your restored photo" }),
  ).toBeAttached();
  await page
    .getByRole("toolbar", { name: "Image tools" })
    .getByRole("button", { name: "Details" })
    .click();
  const details = page.getByRole("dialog", { name: "Details" });
  await expect(details).toContainText("General restoration");
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(
    page.getByRole("slider", { name: "Compare before and after" }),
  ).toBeVisible();
  await expectNoAxeViolations(page);

  // Log out, then back in: the history is still there.
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("link", { name: "Log in" })).toBeVisible();

  await page.getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page).toHaveTitle("Log in · Unfade");
  await expectNoAxeViolations(page);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("link", { name: "My photos" })).toBeVisible();

  await page.getByRole("link", { name: "My photos" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(1);

  // Delete it (FR-6, #17): confirm first, then the entry and its images go.
  const entry = page.getByRole("listitem").first();
  const href = await entry.getByRole("link").getAttribute("href");
  const restorationId = href?.split("/").pop() ?? "";
  const images = [
    `/api/photos/${photoId}/image`,
    `/api/restorations/${restorationId}/image`,
  ];
  for (const image of images) {
    expect((await page.request.get(image)).status()).toBe(200);
  }

  await entry
    .getByRole("button", { name: /^Delete restored photo from / })
    .click();
  await expect(
    page.getByText("Delete this restored photo? This can't be undone."),
  ).toBeVisible();
  // Asking isn't deleting: the image is still there.
  expect((await page.request.get(images[1])).status()).toBe(200);
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Yes, delete" }).click();

  await expect(page.getByText("No restored photos yet.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "My photos" })).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Photo deleted.");
  await expectNoAxeViolations(page);

  // Its only restoration is gone, so the original went too.
  for (const image of images) {
    expect((await page.request.get(image)).status()).toBe(404);
  }
  await page.reload();
  await expect(page.getByText("No restored photos yet.")).toBeVisible();
});

test("My photos is only for account users", async ({ page }) => {
  await page.goto("/my-photos");
  await expect(page).toHaveURL(/\/login$/);
});
