// Vitest setup for component tests. Test files opt into the browser-like
// environment with a `// @vitest-environment jsdom` docblock; the rest stay on
// Node (PGlite needs it).
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";

afterEach(async () => {
  if (typeof document === "undefined") return;
  const { cleanup } = await import("@testing-library/react");
  cleanup();
});
