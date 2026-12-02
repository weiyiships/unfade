import { describe, expect, it } from "vitest";
import { siteMetadata } from "./site-metadata";

describe("siteMetadata", () => {
  it("names the app in the page title (WCAG 2.4.2)", () => {
    expect(siteMetadata.title).toMatch(/^Unfade/);
  });

  it("describes photo restoration, not the create-next-app starter", () => {
    expect(siteMetadata.description).toMatch(/restore/i);
    expect(JSON.stringify(siteMetadata)).not.toMatch(/create next app/i);
  });
});
