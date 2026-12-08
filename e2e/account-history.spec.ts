import {
  expect,
  expectNoAxeViolations,
  newAccount,
  restore,
  signUp,
  test,
  uploadPhoto,
} from "./support";

// Criterion 2 of #20: signup and login → restoration history. Deleting from
// history is added when #17 (PR #52) is merged.

test("an account keeps its restorations across logging out and back in", async ({
  page,
}) => {
  const account = newAccount();
  await page.goto("/signup");
  await expect(page).toHaveTitle("Sign up · Unfade");
  await expectNoAxeViolations(page);
  await signUp(page, account);

  await uploadPhoto(page);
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
  await expect(page).toHaveTitle("Your restored photo · Unfade");
  await expect(
    page.getByRole("heading", { name: "Your restored photo" }),
  ).toBeVisible();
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
});

test("My photos is only for account users", async ({ page }) => {
  await page.goto("/my-photos");
  await expect(page).toHaveURL(/\/login$/);
});
