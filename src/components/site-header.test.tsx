import { randomUUID } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USER_COOKIE } from "@/lib/session/request-owner";
import { issueUserToken } from "@/lib/session/user-token";
import { SiteHeader } from "./site-header";

const SECRET = "header-test-secret-at-least-32-characters";
let cookies: Record<string, string> = {};

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      cookies[name] ? { name, value: cookies[name] } : undefined,
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", SECRET);
  cookies = {};
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SiteHeader", () => {
  it("offers log in and sign up to visitors", async () => {
    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain('href="/login"');
    expect(html).toContain('href="/signup"');
    expect(html).not.toContain("Log out");
    expect(html).not.toContain('href="/my-photos"');
  });

  it("links to the homepage's sections in a main navigation", async () => {
    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain('aria-label="Main"');
    expect(html).toContain('href="/#how-it-works"');
    expect(html).toContain('href="/#faq"');
  });

  it("offers log out to a logged-in user", async () => {
    cookies[USER_COOKIE] = await issueUserToken(
      randomUUID(),
      new TextEncoder().encode(SECRET),
    );

    const html = renderToStaticMarkup(await SiteHeader());

    expect(html).toContain("Log out");
    expect(html).toContain('href="/my-photos"');
    expect(html).toContain("My photos");
    expect(html).not.toContain('href="/login"');
  });
});
