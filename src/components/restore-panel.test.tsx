// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RestorationView } from "@/lib/restoration-jobs/restoration-view";
import { NO_OPTIONS_MESSAGE } from "@/lib/validation/restoration-options";
import { expectNoAxeViolations } from "@/test/axe";
import { RestorePanel, STALE_PREVIEW_MESSAGE } from "./restore-panel";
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
  steps: null,
  ...extra,
});

type Reply = Response | Error;

const HISTORY_URL = `/api/photos/${PHOTO_ID}/restorations`;

/**
 * Scripted server: POST and GET answers are taken in order. The history
 * list (#75) loads once on mount; it answers `history` (empty by default)
 * and isn't counted in `calls`.
 */
function server(script: {
  post?: Reply[];
  get?: Reply[];
  history?: unknown[];
}) {
  const calls: Array<{ method: string; url: string; body: unknown }> = [];
  const historyCalls: string[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && String(input) === HISTORY_URL) {
        historyCalls.push(String(input));
        return Response.json({ restorations: script.history ?? [] });
      }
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
  return { calls, historyCalls };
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

const ORIGINAL_URL = `/api/photos/${PHOTO_ID}/image`;
const ORIGINAL_SIZE = { width: 640, height: 480 };
const SIZE_RULES = { maxInputSide: null, exact: true };

function setup() {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const utils = render(
    <RestorePanel
      photoId={PHOTO_ID}
      originalImageUrl={ORIGINAL_URL}
      original={ORIGINAL_SIZE}
      sizeRules={SIZE_RULES}
    />,
  );
  return { user, ...utils };
}

/** The one primary button; its label follows the workspace state (#69). */
const primaryButton = () =>
  screen.getByRole("button", {
    name: /^(restore photo|apply changes|processing…|retry)$/i,
  });
const restoreButton = primaryButton;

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

    await user.click(screen.getByRole("switch", { name: "Face enhancement" }));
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

  it("labels the primary button by state and disables it while a job runs (#69)", async () => {
    server({
      post: [ok(view("r1", "processing"), 201)],
      get: [ok(view("r1", "succeeded"))],
    });
    const { user } = setup();

    expect(primaryButton()).toHaveAccessibleName("Restore photo");
    await user.click(primaryButton());
    expect(primaryButton()).toHaveAccessibleName("Processing…");
    expect(primaryButton()).toBeDisabled();
    await tick();
    await screen.findByRole("img", { name: "Restored photo" });

    // Nothing to apply until an option changes.
    expect(primaryButton()).toHaveAccessibleName("Apply changes");
    expect(primaryButton()).toBeDisabled();
    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    expect(primaryButton()).toHaveAccessibleName("Apply changes");
    expect(primaryButton()).toBeEnabled();
  });

  it("sends one request for a fast double click (#69)", async () => {
    const { calls } = server({ post: [ok(view("r1", "processing"), 201)] });
    const { user } = setup();

    await user.dblClick(primaryButton());

    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("shows no validation error until the user tries to apply an empty selection (#69)", async () => {
    const { calls } = server({});
    const { user } = setup();

    await user.click(screen.getByRole("switch", { name: "Restoration" }));
    expect(screen.queryByText(NO_OPTIONS_MESSAGE)).not.toBeInTheDocument();
    expect(primaryButton()).toBeEnabled();

    await user.click(primaryButton());

    expect(screen.getByRole("alert")).toHaveTextContent(NO_OPTIONS_MESSAGE);
    expect(calls).toHaveLength(0);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    await user.click(screen.getByRole("radio", { name: "2×" }));
    expect(screen.queryByText(NO_OPTIONS_MESSAGE)).not.toBeInTheDocument();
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

    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    await user.click(restoreButton());
    await tick();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The restoration took too long.",
    );
    expect(primaryButton()).toHaveAccessibleName("Retry");
    await user.click(primaryButton());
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
    expect(primaryButton()).toHaveAccessibleName("Retry");
    expect(primaryButton()).toBeEnabled();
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
      "a network error while online",
      new TypeError("Failed to fetch"),
      "We couldn't reach the Unfade server. Please try again.",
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

describe("RestorePanel comparison (#13)", () => {
  const slider = () =>
    screen.queryByRole("slider", { name: "Compare before and after" });
  const restoredImage = () =>
    screen.getByRole("img", { name: "Restored photo" });

  /** Restores once with the default options and waits for the comparison. */
  async function restoredOnce(extra: { post?: Reply[]; get?: Reply[] } = {}) {
    const script = {
      post: [ok(view("r1", "processing"), 201), ...(extra.post ?? [])],
      get: [ok(view("r1", "succeeded")), ...(extra.get ?? [])],
    };
    const { calls } = server(script);
    const utils = setup();
    await utils.user.click(restoreButton());
    await tick();
    await screen.findByRole("slider", { name: "Compare before and after" });
    return { calls, ...utils };
  }

  it("shows the original on its own before there's a result", () => {
    server({});
    setup();

    expect(screen.getByRole("img", { name: "Original photo" })).toHaveAttribute(
      "src",
      ORIGINAL_URL,
    );
    expect(
      screen.queryByRole("img", { name: "Restored photo" }),
    ).not.toBeInTheDocument();
    expect(slider()).not.toBeInTheDocument();
  });

  it("compares the original with the result once it's ready", async () => {
    await restoredOnce();

    expect(slider()).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Original photo" })).toHaveAttribute(
      "src",
      ORIGINAL_URL,
    );
    expect(restoredImage()).toHaveAttribute(
      "src",
      "/api/restorations/r1/image",
    );
  });

  it("reruns with new options from the comparison and keeps the old result until the new one is ready", async () => {
    const { calls, user } = await restoredOnce({
      post: [ok(view("r2", "processing"), 201)],
      get: [ok(view("r2", "processing")), ok(view("r2", "succeeded"))],
    });

    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    await user.click(restoreButton());

    const posts = calls.filter((call) => call.method === "POST");
    expect(posts[1].body).toEqual({
      photoId: PHOTO_ID,
      options: { restore: true, faces: false, colorize: true },
    });
    // Still comparing against the first result while the rerun runs.
    expect(screen.getByRole("status")).toHaveTextContent(
      /restoring with your new options/i,
    );
    expect(slider()).toBeInTheDocument();
    expect(restoredImage()).toHaveAttribute(
      "src",
      "/api/restorations/r1/image",
    );

    await tick();
    expect(restoredImage()).toHaveAttribute(
      "src",
      "/api/restorations/r1/image",
    );
    await tick();

    expect(restoredImage()).toHaveAttribute(
      "src",
      "/api/restorations/r2/image",
    );
    expect(screen.getByRole("status")).toHaveTextContent(/ready/i);
  });

  it("keeps the previous comparison when a rerun fails, with the error and Retry", async () => {
    const { user } = await restoredOnce({
      post: [ok(view("r2", "processing"), 201)],
      get: [ok(view("r2", "failed", { error: "The restoration failed." }))],
    });

    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    await user.click(restoreButton());
    await tick();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The restoration failed.",
    );
    expect(primaryButton()).toHaveAccessibleName("Retry");
    expect(primaryButton()).toBeEnabled();
    expect(slider()).toBeInTheDocument();
    expect(restoredImage()).toHaveAttribute(
      "src",
      "/api/restorations/r1/image",
    );
  });

  it("flags a result that doesn't reflect the selected options (#69)", async () => {
    const { user } = await restoredOnce();
    const stale = () =>
      screen.queryByText("Preview doesn't reflect the selected adjustments");

    expect(stale()).not.toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    expect(stale()).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    expect(stale()).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/ready/i);
  });

  it("has no axe violations with the comparison showing", async () => {
    const { container } = await restoredOnce();

    await expectNoAxeViolations(container);
  });

  describe("export (#14, #74)", () => {
    const exportButton = () => screen.getByRole("button", { name: "Export" });

    /** Opens Export, clicks Download PNG, and returns the URL it fetched. */
    async function pngHref(user: ReturnType<typeof userEvent.setup>) {
      await user.click(exportButton());
      const dialog = screen.getByRole("dialog", { name: "Export photo" });
      const scripted = globalThis.fetch;
      // The download is a fetch (#126); a 500 keeps the dialog open to close.
      const download = vi.fn(async (...args: unknown[]) => {
        void args;
        return new Response("", { status: 500 });
      });
      vi.stubGlobal("fetch", download);
      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );
      await within(dialog).findByRole("alert");
      vi.stubGlobal("fetch", scripted);
      await user.keyboard("{Escape}");
      return String(download.mock.calls[0]?.[0]);
    }

    it("disables Export before there's a result", () => {
      server({});
      setup();

      expect(exportButton()).toBeDisabled();
    });

    it("exports the result being compared", async () => {
      const { user } = await restoredOnce();

      expect(await pngHref(user)).toBe(
        "/api/restorations/r1/download?format=png",
      );
    });

    it("pauses Export during a rerun, then exports the new result", async () => {
      const { user } = await restoredOnce({
        post: [ok(view("r2", "processing"), 201)],
        get: [ok(view("r2", "processing")), ok(view("r2", "succeeded"))],
      });

      await user.click(screen.getByRole("switch", { name: "Colorization" }));
      await user.click(restoreButton());
      await tick();
      expect(exportButton()).toBeDisabled();
      expect(restoredImage()).toHaveAttribute(
        "src",
        "/api/restorations/r1/image",
      );

      await tick();
      expect(restoredImage()).toHaveAttribute(
        "src",
        "/api/restorations/r2/image",
      );
      expect(await pngHref(user)).toBe(
        "/api/restorations/r2/download?format=png",
      );
    });

    it("keeps exporting the shown result after a failed rerun", async () => {
      const { user } = await restoredOnce({
        post: [ok(view("r2", "processing"), 201)],
        get: [ok(view("r2", "failed", { error: "The restoration failed." }))],
      });

      await user.click(screen.getByRole("switch", { name: "Colorization" }));
      await user.click(restoreButton());
      await tick();

      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(await pngHref(user)).toBe(
        "/api/restorations/r1/download?format=png",
      );
    });
  });
});

describe("RestorePanel workspace layout (#71)", () => {
  const toolbar = () => screen.getByRole("toolbar", { name: "Image tools" });
  const panel = () =>
    screen.getByRole("complementary", { name: "Adjustments" });
  // Works with the picker's checkbox names and with #72's switches and "2×".
  const colorization = () =>
    screen.queryByRole("checkbox", { name: "Colorization" }) ??
    screen.getByRole("switch", { name: "Colorization" });
  const twoTimes = () => screen.getByRole("radio", { name: /^2[x×]$/ });

  it("lays out a toolbar and canvas in main, and the Adjustments panel beside it", () => {
    server({});
    const { container } = setup();

    const main = screen.getByRole("main");
    expect(main).toContainElement(toolbar());
    expect(
      within(main).getByRole("region", { name: "Photo" }),
    ).toBeInTheDocument();
    expect(
      within(toolbar()).getByRole("button", { name: "Zoom in" }),
    ).toBeInTheDocument();
    expect(
      within(toolbar()).getByRole("button", { name: "Fullscreen" }),
    ).toBeInTheDocument();
    // Nothing to compare yet.
    expect(
      screen.queryByRole("radiogroup", { name: "Comparison view" }),
    ).not.toBeInTheDocument();

    expect(colorization()).toBeInTheDocument();
    expect(panel()).toContainElement(primaryButton());
    expect(panel()).toContainElement(screen.getByRole("status"));
    const shell = container.querySelector('[data-slot="workspace-shell"]');
    expect(shell).toContainElement(primaryButton());
    expect(
      container.querySelector('[data-slot="adjustments-footer"]'),
    ).toContainElement(primaryButton());
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("puts the comparison view and Export in the toolbar once there's a result", async () => {
    server({
      post: [ok(view("r1", "processing"), 201)],
      get: [ok(view("r1", "succeeded"))],
    });
    const { user } = setup();
    await user.click(primaryButton());
    await tick();
    await screen.findByRole("img", { name: "Restored photo" });

    expect(
      within(toolbar()).getByRole("radiogroup", { name: "Comparison view" }),
    ).toBeInTheDocument();
    expect(
      within(toolbar()).getByRole("button", { name: "Export" }),
    ).toBeEnabled();

    await user.click(
      within(toolbar()).getByRole("radio", { name: "Side by side" }),
    );
    expect(screen.getByRole("figure", { name: "After" })).toBeInTheDocument();
  });

  it("shows a short state label in the toolbar while restoring", async () => {
    server({ post: [ok(view("r1", "processing"), 201)] });
    const { user } = setup();

    await user.click(primaryButton());

    expect(within(toolbar()).getByText("Restoring")).toBeInTheDocument();
  });

  it("shows the original's size and the expected output in the panel", async () => {
    server({});
    const { user } = setup();

    // Original, and the same size expected while upscaling is off.
    expect(within(panel()).getAllByText("640 × 480 px · 0.31 MP")).toHaveLength(
      2,
    );
    await user.click(twoTimes());

    expect(
      within(panel()).getByText("1280 × 960 px · 1.2 MP"),
    ).toBeInTheDocument();
  });

  it("keeps the error, Retry, and the stale notice in the panel footer", async () => {
    server({
      post: [
        ok(view("r1", "processing"), 201),
        ok(view("r2", "processing"), 201),
      ],
      get: [
        ok(view("r1", "succeeded")),
        ok(view("r2", "failed", { error: "The restoration failed." })),
      ],
    });
    const { user, container } = setup();
    await user.click(primaryButton());
    await tick();
    await screen.findByRole("img", { name: "Restored photo" });
    await user.click(colorization());
    await user.click(primaryButton());
    await tick();

    const footer = container.querySelector(
      '[data-slot="adjustments-footer"]',
    ) as HTMLElement;
    expect(await within(footer).findByRole("alert")).toHaveTextContent(
      "The restoration failed.",
    );
    expect(within(footer).getByText(STALE_PREVIEW_MESSAGE)).toBeInTheDocument();
    expect(within(footer).getByRole("button", { name: "Retry" })).toBeEnabled();
  });

  it("loads the photo's history into the panel, and shows an earlier result from it", async () => {
    const { historyCalls } = server({
      history: [
        {
          id: "r0",
          options: { restore: true, faces: false, colorize: false },
          createdAt: "2026-12-01T10:00:00.000Z",
          resultImageUrl: "/api/restorations/r0/image",
        },
      ],
    });
    const { user } = setup();

    const history = await within(panel()).findByRole("region", {
      name: "History",
    });
    expect(historyCalls).toEqual([HISTORY_URL]);
    await user.click(
      await within(history).findByRole("button", { name: /^Result 1:/ }),
    );
    expect(
      await screen.findByRole("img", { name: "Restored photo" }),
    ).toHaveAttribute("src", "/api/restorations/r0/image");

    await user.click(
      within(history).getByRole("button", { name: "Restore original" }),
    );
    expect(
      screen.queryByRole("img", { name: "Restored photo" }),
    ).not.toBeInTheDocument();
  });

  it("undoes and redoes the shown result with the keyboard (#76)", async () => {
    server({
      history: ["r0", "r1"].map((id, i) => ({
        id,
        options: { restore: true, faces: false, colorize: false },
        createdAt: `2026-12-0${i + 1}T10:00:00.000Z`,
        resultImageUrl: `/api/restorations/${id}/image`,
      })),
    });
    const { user } = setup();
    const history = await within(panel()).findByRole("region", {
      name: "History",
    });
    await user.click(
      await within(history).findByRole("button", { name: /^Result 2:/ }),
    );
    const shown = () => screen.getByRole("img", { name: "Restored photo" });
    expect(shown()).toHaveAttribute("src", "/api/restorations/r1/image");

    await user.keyboard("{Control>}z{/Control}");
    expect(shown()).toHaveAttribute("src", "/api/restorations/r0/image");

    await user.keyboard("{Control>}{Shift>}Z{/Shift}{/Control}");
    expect(shown()).toHaveAttribute("src", "/api/restorations/r1/image");
    expect(
      within(toolbar()).getByRole("button", { name: "Keyboard shortcuts" }),
    ).toBeInTheDocument();
  });

  it("shows the processing steps by the primary action, without a second live region (#73)", async () => {
    server({
      post: [
        ok(
          view("r1", "processing", {
            steps: [
              { kind: "restore", status: "completed" },
              { kind: "colorize", status: "processing" },
            ],
          }),
          201,
        ),
      ],
    });
    const { user, container } = setup();
    await user.click(colorization());
    await user.click(primaryButton());

    const footer = container.querySelector(
      '[data-slot="adjustments-footer"]',
    ) as HTMLElement;
    const steps = await within(footer).findByRole("list", {
      name: "Processing steps",
    });
    expect(steps).toHaveTextContent("Colorization");
    expect(within(footer).getByText(/^Step 2 of 2/)).not.toHaveAttribute(
      "aria-live",
    );
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("says what to do next under a failure (#73)", async () => {
    server({
      post: [ok(view("r1", "processing"), 201)],
      get: [
        ok(
          view("r1", "failed", {
            error: "The restoration didn't work this time. Please try again.",
          }),
        ),
      ],
    });
    const { user, container } = setup();
    await user.click(primaryButton());
    await tick();

    const footer = container.querySelector(
      '[data-slot="adjustments-footer"]',
    ) as HTMLElement;
    expect(await within(footer).findByRole("alert")).toHaveTextContent(
      "Select Retry to run the same options on the same photo.",
    );
  });

  it("disables Export while a rerun is processing (#73)", async () => {
    server({
      post: [
        ok(view("r1", "processing"), 201),
        ok(view("r2", "processing"), 201),
      ],
      get: [ok(view("r1", "succeeded"))],
    });
    const { user } = setup();
    await user.click(primaryButton());
    await tick();
    await screen.findByRole("img", { name: "Restored photo" });
    const exportButton = within(toolbar()).getByRole("button", {
      name: "Export",
    });
    expect(exportButton).toBeEnabled();

    await user.click(colorization());
    await user.click(primaryButton());

    expect(exportButton).toBeDisabled();
  });

  it("has no axe violations before a result", async () => {
    server({});
    const { container } = setup();

    await expectNoAxeViolations(container);
  });
});
