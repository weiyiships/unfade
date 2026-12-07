// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RestorationView } from "@/lib/restoration-jobs/restoration-view";
import { RestorePanel } from "./restore-panel";
import { POLL_INTERVAL_MS } from "./use-restoration-job";

const PHOTO_ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";

const view = (
  id: string,
  status: RestorationView["status"],
  extra: Partial<RestorationView> = {},
): RestorationView => ({
  id,
  status,
  error: null,
  resultImageUrl:
    status === "succeeded" ? `/api/restorations/${id}/image` : null,
  ...extra,
});

type Reply = Response | Error;

/** Scripted server: POST and GET answers are taken in order. */
function server(script: { post?: Reply[]; get?: Reply[] }) {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url: String(input), body });
      const queue = method === "POST" ? script.post : script.get;
      const next = queue?.shift();
      if (!next) throw new Error(`Unexpected ${method} ${String(input)}`);
      if (next instanceof Error) throw next;
      return next;
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  return { calls };
}

const ok = (restoration: RestorationView, status = 200) =>
  Response.json({ restoration }, { status });
const error = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const utils = render(<RestorePanel photoId={PHOTO_ID} />);
  return { user, ...utils };
}

const restoreButton = () => screen.getByRole("button", { name: /^restore/i });

async function tick(ms = POLL_INTERVAL_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("RestorePanel", () => {
  it("polls every 2 to 3 seconds", () => {
    expect(POLL_INTERVAL_MS).toBeGreaterThanOrEqual(2_000);
    expect(POLL_INTERVAL_MS).toBeLessThanOrEqual(3_000);
  });

  it("starts a restoration with the chosen options, general restoration on by default", async () => {
    const { calls } = server({ post: [ok(view("r1", "processing"), 201)] });
    const { user } = setup();

    await user.click(
      screen.getByRole("checkbox", { name: "Face enhancement" }),
    );
    await user.click(restoreButton());

    expect(calls[0]).toEqual({
      method: "POST",
      url: "/api/restorations",
      body: {
        photoId: PHOTO_ID,
        options: { restore: true, faces: true, colorize: false },
      },
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      /restoring your photo/i,
    );
  });

  it("polls until the job succeeds, shows the result, then stops polling", async () => {
    const { calls } = server({
      post: [ok(view("r1", "processing"), 201)],
      get: [ok(view("r1", "processing")), ok(view("r1", "succeeded"))],
    });
    const { user } = setup();

    await user.click(restoreButton());
    await tick();
    expect(calls.at(-1)).toMatchObject({
      method: "GET",
      url: "/api/restorations/r1",
    });
    await tick();

    expect(
      await screen.findByRole("img", { name: "Restored photo" }),
    ).toHaveAttribute("src", "/api/restorations/r1/image");
    expect(screen.getByRole("status")).toHaveTextContent(/ready/i);

    const count = calls.length;
    await tick(POLL_INTERVAL_MS * 3);
    expect(calls).toHaveLength(count);
  });

  it("disables Restore while a job runs and enables it again after", async () => {
    server({
      post: [ok(view("r1", "processing"), 201)],
      get: [ok(view("r1", "succeeded"))],
    });
    const { user } = setup();

    await user.click(restoreButton());
    expect(restoreButton()).toBeDisabled();
    await tick();
    await screen.findByRole("img", { name: "Restored photo" });
    expect(restoreButton()).toBeEnabled();
  });

  it("shows the job's error and retries the same photo with the same options", async () => {
    const { calls } = server({
      post: [
        ok(view("r1", "processing"), 201),
        ok(view("r2", "processing"), 201),
      ],
      get: [
        ok(view("r1", "failed", { error: "The restoration took too long." })),
        ok(view("r2", "succeeded")),
      ],
    });
    const { user } = setup();

    await user.click(screen.getByRole("checkbox", { name: "Colorization" }));
    await user.click(restoreButton());
    await tick();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The restoration took too long.",
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await tick();

    const posts = calls.filter((call) => call.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[1].body).toEqual(posts[0].body);
    expect(
      await screen.findByRole("img", { name: "Restored photo" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a failed start from the server as a retryable error", async () => {
    server({
      post: [
        ok(
          view("r1", "failed", {
            error: "We couldn't start the restoration. Please try again.",
          }),
          201,
        ),
      ],
    });
    const { user } = setup();

    await user.click(restoreButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't start the restoration.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });

  it("keeps polling through a network error or a 500", async () => {
    server({
      post: [ok(view("r1", "processing"), 201)],
      get: [
        new TypeError("Failed to fetch"),
        error(500, "internal_error", "Something went wrong"),
        ok(view("r1", "succeeded")),
      ],
    });
    const { user } = setup();

    await user.click(restoreButton());
    await tick();
    await tick();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await tick();

    expect(
      await screen.findByRole("img", { name: "Restored photo" }),
    ).toBeInTheDocument();
  });

  it("stops polling with an error when the restoration is gone", async () => {
    const { calls } = server({
      post: [ok(view("r1", "processing"), 201)],
      get: [error(404, "not_found", "Restoration not found")],
    });
    const { user } = setup();

    await user.click(restoreButton());
    await tick();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /no longer available/i,
    );
    const count = calls.length;
    await tick(POLL_INTERVAL_MS * 2);
    expect(calls).toHaveLength(count);
  });

  it.each([
    [
      "a rejected request",
      error(400, "invalid_request", "Choose at least one option"),
      "Choose at least one option",
    ],
    [
      "the rate limit",
      error(
        429,
        "rate_limited",
        "You've reached the limit of 10 restorations an hour. Try again in 12 minutes.",
      ),
      "You've reached the limit of 10 restorations an hour. Try again in 12 minutes.",
    ],
    [
      "a server error",
      error(500, "internal_error", "Something went wrong"),
      "We couldn't start the restoration. Please try again.",
    ],
    [
      "a network error",
      new TypeError("Failed to fetch"),
      "We couldn't start the restoration. Please try again.",
    ],
  ])("shows %s when starting fails", async (_, reply, message) => {
    server({ post: [reply] });
    const { user } = setup();

    await user.click(restoreButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

  it("stops polling when it unmounts", async () => {
    const { calls } = server({ post: [ok(view("r1", "processing"), 201)] });
    const { user, unmount } = setup();

    await user.click(restoreButton());
    unmount();
    await tick(POLL_INTERVAL_MS * 3);

    expect(calls).toHaveLength(1);
  });
});
