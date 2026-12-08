import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// Sample e2e test (#4): the upload page at 375px, in light and dark mode,
// with axe running in a real browser (color contrast included). The full
// upload → restore → compare → download flows are #20.

for (const colorScheme of ["light", "dark"] as const) {
  test(`home page works at 375px in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto("/");

    await expect(
      page.getByRole("heading", { level: 1, name: "Bring an old photo back" }),
    ).toBeVisible();
    // The picker is a visually hidden input inside its label.
    await expect(page.getByLabel("Choose a photo")).toBeAttached();
    await expect(page.getByText("Choose a photo")).toBeVisible();

    const overflowsSideways = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowsSideways).toBe(false);

    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map(
        (v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`,
      ),
    ).toEqual([]);
  });
}
