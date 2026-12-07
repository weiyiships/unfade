import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import LoginPage, { metadata as loginMetadata } from "./login/page";
import SignupPage, { metadata as signupMetadata } from "./signup/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

describe("/signup", () => {
  it("shows the signup form, says restoring needs no account, and links to login", () => {
    const html = renderToStaticMarkup(<SignupPage />);

    expect(html).toContain("<h1");
    expect(html).toContain("Create an account");
    expect(html).toContain('name="name"');
    expect(html).toContain("without an account");
    expect(html).toContain('href="/login"');
    expect(signupMetadata.title).toBe("Sign up · Unfade");
  });
});

describe("/login", () => {
  it("shows the login form and links to signup", () => {
    const html = renderToStaticMarkup(<LoginPage />);

    expect(html).toContain("Log in");
    expect(html).not.toContain('name="name"');
    expect(html).toContain('href="/signup"');
    expect(loginMetadata.title).toBe("Log in · Unfade");
  });
});
