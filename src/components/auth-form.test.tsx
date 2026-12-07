// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "./auth-form";
import { LogoutButton } from "./logout-button";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

type Reply = Response | Error | Promise<Response>;

function server(...replies: Reply[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      const next = replies.shift();
      if (!next) throw new Error("Unexpected fetch");
      if (next instanceof Error) throw next;
      return next;
    }),
  );
  return calls;
}

const error = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });
const ok = (status = 200) =>
  Response.json({ user: { id: "u1", name: "Ada" } }, { status });

beforeEach(() => {
  router.push.mockClear();
  router.refresh.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function fillSignup(
  user: ReturnType<typeof userEvent.setup>,
  password = "correct horse",
) {
  await user.type(screen.getByLabelText("Name"), "Ada");
  await user.type(screen.getByLabelText("Email"), "Ada@Example.com");
  await user.type(screen.getByLabelText("Password"), password);
}

describe("AuthForm (signup)", () => {
  it("asks for name, email, and password with the right autocomplete hints", () => {
    render(<AuthForm mode="signup" />);

    expect(screen.getByLabelText("Name")).toHaveAttribute(
      "autocomplete",
      "name",
    );
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByText("At least 8 characters.")).toBeInTheDocument();
  });

  it("posts JSON and goes home logged in", async () => {
    const calls = server(ok(201));
    const user = userEvent.setup();
    render(<AuthForm mode="signup" />);

    await fillSignup(user);
    await user.click(screen.getByRole("button", { name: "Sign up" }));

    expect(calls[0].url).toBe("/api/auth/signup");
    expect(new Headers(calls[0].init?.headers).get("content-type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      name: "Ada",
      email: "ada@example.com",
      password: "correct horse",
    });
    expect(router.push).toHaveBeenCalledWith("/");
    expect(router.refresh).toHaveBeenCalled();
  });

  it("checks the password length before sending anything", async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<AuthForm mode="signup" />);

    await fillSignup(user, "short");
    await user.click(screen.getByRole("button", { name: "Sign up" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Password must be at least 8 characters",
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(calls).toHaveLength(0);
  });

  it("shows the server's message for a taken email and stays put", async () => {
    server(
      error(409, "email_taken", "An account with this email already exists"),
    );
    const user = userEvent.setup();
    render(<AuthForm mode="signup" />);

    await fillSignup(user);
    await user.click(screen.getByRole("button", { name: "Sign up" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "An account with this email already exists",
    );
    expect(router.push).not.toHaveBeenCalled();
  });

  it("disables the button while sending", async () => {
    let finish: (response: Response) => void = () => {};
    server(new Promise<Response>((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    render(<AuthForm mode="signup" />);

    await fillSignup(user);
    await user.click(screen.getByRole("button", { name: "Sign up" }));

    expect(screen.getByRole("button", { name: "Sign up" })).toBeDisabled();
    finish(ok(201));
    await vi.waitFor(() => expect(router.push).toHaveBeenCalled());
  });

  it("shows a generic message when the server can't be reached", async () => {
    server(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    render(<AuthForm mode="signup" />);

    await fillSignup(user);
    await user.click(screen.getByRole("button", { name: "Sign up" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Something went wrong. Please try again.",
    );
  });
});

describe("AuthForm (login)", () => {
  it("asks only for email and password", () => {
    render(<AuthForm mode="login" />);

    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
  });

  it("shows the generic message for a failed login", async () => {
    server(error(401, "invalid_credentials", "Invalid email or password"));
    const user = userEvent.setup();
    render(<AuthForm mode="login" />);

    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid email or password",
    );
  });

  it("logs in and goes home", async () => {
    const calls = server(ok());
    const user = userEvent.setup();
    render(<AuthForm mode="login" />);

    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "correct horse");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(calls[0].url).toBe("/api/auth/login");
    expect(router.push).toHaveBeenCalledWith("/");
  });
});

describe("LogoutButton", () => {
  it("logs out, then goes home and refreshes", async () => {
    const calls = server(new Response(null, { status: 204 }));
    const user = userEvent.setup();
    render(<LogoutButton />);

    await user.click(screen.getByRole("button", { name: "Log out" }));

    expect(calls[0]).toMatchObject({
      url: "/api/auth/logout",
      init: { method: "POST" },
    });
    expect(router.push).toHaveBeenCalledWith("/");
    expect(router.refresh).toHaveBeenCalled();
  });
});
