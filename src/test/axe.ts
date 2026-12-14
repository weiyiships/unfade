import axe from "axe-core";
import { expect } from "vitest";

/**
 * Runs axe-core on a rendered component in jsdom and fails with a readable
 * list of violations.
 *
 * `color-contrast` is off: jsdom has no layout or computed colors, so axe
 * can't measure it here. Contrast and real 375px rendering are checked in a
 * browser (Playwright, #20).
 */
export async function expectNoAxeViolations(container: Element): Promise<void> {
  const results = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  const found = results.violations.map(
    (v) =>
      `${v.id} (${v.impact ?? "?"}): ${v.help}\n  ${v.nodes
        .map((n) => n.html)
        .join("\n  ")}`,
  );
  expect(found, found.join("\n\n")).toEqual([]);
}
