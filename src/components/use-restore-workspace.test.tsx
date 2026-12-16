// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USER_MESSAGES } from "@/lib/restoration-jobs/user-messages";
import type { RestorationView } from "@/lib/validation/restoration-view";
import { NO_OPTIONS_MESSAGE } from "@/lib/validation/restoration-options";
import { POLL_INTERVAL_MS } from "./use-restoration-job";
import { useRestoreWorkspace } from "./use-restore-workspace";

const PHOTO_ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";

const view = (
  id: string,
  status: RestorationView["status"],
  error: string | null = null,
  steps: RestorationView["steps"] = null,
): RestorationView => ({
  id,
  status,
  error,
  resultImageUrl:
    status === "succeeded" ? `/api/restorations/${id}/image` : null,
  steps,
});
const ok = (restoration: RestorationView, status = 200) =>
  Response.json({ restoration }, { status });

/** Scripted server: POST and GET answers are taken in order. */
function server(script: { post?: Response[]; get?: Response[] }) {
  const posts: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "POST") posts.push(JSON.parse(String(init?.body)));
      const next = (method === "POST" ? script.post : script.get)?.shift();
      if (!next) throw new Error(`Unexpected ${method} ${String(input)}`);
      return next;
    }),
  );
  return { posts };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const setOnline = (online: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);

async function tick(ms = POLL_INTERVAL_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function setup() {
  return renderHook(() => useRestoreWorkspace(PHOTO_ID));
}

describe("useRestoreWorkspace", () => {
  it("starts idle with the default options and a Restore photo action", () => {
    server({});
    const { result } = setup();

    expect(result.current).toMatchObject({
      status: "idle",
      pendingOptions: {},
      appliedOptions: null,
      result: null,
      validationError: null,
      error: null,
      isStale: false,
      statusMessage: "",
      optionsDisabled: false,
    });
    expect(result.current.primaryAction).toMatchObject({
      label: "Restore photo",
      disabled: false,
    });
  });

  it("sends exactly one POST for two clicks in the same tick", async () => {
    const { posts } = server({
      post: [ok(view("r1", "processing"), 201)],
    });
    const { result } = setup();

    await act(async () => {
      const { onClick } = result.current.primaryAction;
      onClick();
      onClick();
    });

    expect(posts).toHaveLength(1);
    expect(result.current.status).toBe("processing");
    expect(result.current.primaryAction).toMatchObject({
      label: "Processing…",
      disabled: true,
    });
    expect(result.current.optionsDisabled).toBe(true);
  });

  it("ignores a click while a job is running", async () => {
    const { posts } = server({
      post: [ok(view("r1", "processing"), 201)],
      get: [ok(view("r1", "processing"))],
    });
    const { result } = setup();

    await act(async () => result.current.primaryAction.onClick());
    await tick();
    await act(async () => result.current.primaryAction.onClick());

    expect(posts).toHaveLength(1);
  });

  it("shows the result with the options that made it", async () => {
    server({
      post: [ok(view("r1", "processing"), 201)],
      get: [ok(view("r1", "succeeded"))],
    });
    const { result } = setup();

    act(() => result.current.setOptions({ upscale: 2 }));
    await act(async () => result.current.primaryAction.onClick());
    await tick();

    expect(result.current).toMatchObject({
      status: "completed",
      result: { id: "r1", imageUrl: "/api/restorations/r1/image" },
      appliedOptions: {
        restore: true,
        faces: false,
        colorize: false,
        upscale: 2,
      },
      statusMessage: "Your restored photo is ready.",
    });
    expect(result.current.primaryAction).toMatchObject({
      label: "Apply changes",
      disabled: true,
    });
  });

  it("marks the shown result stale after a change, then applies it", async () => {
    const { posts } = server({
      post: [
        ok(view("r1", "processing"), 201),
        ok(view("r2", "processing"), 201),
      ],
      get: [ok(view("r1", "succeeded")), ok(view("r2", "succeeded"))],
    });
    const { result } = setup();
    await act(async () => result.current.primaryAction.onClick());
    await tick();

    act(() => result.current.setOptions({ colorize: true }));
    expect(result.current).toMatchObject({ status: "dirty", isStale: true });
    expect(result.current.primaryAction).toMatchObject({
      label: "Apply changes",
      disabled: false,
    });

    await act(async () => result.current.primaryAction.onClick());
    expect(result.current.result?.id).toBe("r1");
    await tick();

    expect(posts[1]).toEqual({
      photoId: PHOTO_ID,
      options: { restore: true, faces: false, colorize: true },
    });
    expect(result.current).toMatchObject({
      status: "completed",
      isStale: false,
      result: { id: "r2" },
    });
  });

  it("keeps the last result after a failed rerun, and retries the same options", async () => {
    const { posts } = server({
      post: [
        ok(view("r1", "processing"), 201),
        ok(view("r2", "processing"), 201),
        ok(view("r3", "processing"), 201),
      ],
      get: [
        ok(view("r1", "succeeded")),
        ok(view("r2", "failed", "The restoration failed.")),
      ],
    });
    const { result } = setup();
    await act(async () => result.current.primaryAction.onClick());
    await tick();
    act(() => result.current.setOptions({ faces: true }));
    await act(async () => result.current.primaryAction.onClick());
    await tick();

    expect(result.current).toMatchObject({
      status: "failed",
      error: "The restoration failed.",
      result: { id: "r1" },
      statusMessage: "",
    });
    expect(result.current.primaryAction).toMatchObject({
      label: "Retry",
      disabled: false,
    });

    await act(async () => result.current.primaryAction.onClick());
    expect(posts).toHaveLength(3);
    expect(posts[2]).toEqual(posts[1]);
  });

  it("shows no validation error until an attempt with nothing chosen", async () => {
    const { posts } = server({});
    const { result } = setup();

    act(() => result.current.setOptions({ restore: false }));
    expect(result.current.validationError).toBeNull();

    await act(async () => result.current.primaryAction.onClick());

    expect(posts).toHaveLength(0);
    expect(result.current.validationError).toBe(NO_OPTIONS_MESSAGE);
    expect(result.current.status).toBe("idle");
  });

  it("can start again after a start that failed at once", async () => {
    const { posts } = server({
      post: [
        Response.json(
          { error: { code: "internal_error", message: "x" } },
          { status: 500 },
        ),
        ok(view("r2", "processing"), 201),
      ],
    });
    const { result } = setup();

    await act(async () => result.current.primaryAction.onClick());
    expect(result.current.status).toBe("failed");
    await act(async () => result.current.primaryAction.onClick());

    expect(posts).toHaveLength(2);
    expect(result.current.status).toBe("processing");
  });

  it("treats a success without an image as a failure", async () => {
    server({
      post: [ok({ ...view("r1", "succeeded"), resultImageUrl: null }, 201)],
    });
    const { result } = setup();

    await act(async () => result.current.primaryAction.onClick());

    expect(result.current).toMatchObject({
      status: "failed",
      result: null,
      error: "We couldn't load the restored photo. Please try again.",
    });
  });

  describe("processing feedback (#73)", () => {
    it("lists the selected steps, unknown until the server knows more", async () => {
      server({ post: [ok(view("r1", "processing"), 201)] });
      const { result } = setup();

      act(() => result.current.setOptions({ faces: true, upscale: 2 }));
      expect(result.current.steps).toEqual([]);
      expect(result.current.stage).toBe("");
      await act(async () => result.current.primaryAction.onClick());

      expect(result.current.steps).toEqual([
        { kind: "restore", label: "General restoration", status: null },
        { kind: "faces", label: "Face enhancement", status: null },
        { kind: "upscale", label: "Upscale 2×", status: null },
      ]);
      expect(result.current.stage).toBe("Processing 3 steps");
    });

    it("follows the server's per-step status as the job moves on", async () => {
      server({
        post: [
          ok(
            view("r1", "processing", null, [
              { kind: "restore", status: "processing" },
              { kind: "faces", status: "queued" },
            ]),
            201,
          ),
        ],
        get: [
          ok(
            view("r1", "processing", null, [
              { kind: "restore", status: "completed" },
              { kind: "faces", status: "processing" },
            ]),
          ),
          ok(
            view("r1", "succeeded", null, [
              { kind: "restore", status: "completed" },
              { kind: "faces", status: "completed" },
            ]),
          ),
        ],
      });
      const { result } = setup();
      act(() => result.current.setOptions({ faces: true }));

      await act(async () => result.current.primaryAction.onClick());
      expect(result.current.stage).toBe("Step 1 of 2: General restoration");

      await tick();
      expect(result.current.steps.map((step) => step.status)).toEqual([
        "completed",
        "processing",
      ]);
      expect(result.current.stage).toBe("Step 2 of 2: Face enhancement");

      await tick();
      expect(result.current.status).toBe("completed");
      expect(result.current.steps).toEqual([]);
      expect(result.current.stage).toBe("");
    });

    it("shows the step a run failed at, with a next step and the same retry", async () => {
      const { posts } = server({
        post: [
          ok(view("r1", "processing"), 201),
          ok(view("r2", "processing"), 201),
        ],
        get: [
          ok(
            view("r1", "failed", USER_MESSAGES.failed, [
              { kind: "restore", status: "completed" },
              { kind: "colorize", status: "failed" },
            ]),
          ),
        ],
      });
      const { result } = setup();
      act(() => result.current.setOptions({ colorize: true }));
      await act(async () => result.current.primaryAction.onClick());
      await tick();

      expect(result.current).toMatchObject({
        status: "failed",
        error: USER_MESSAGES.failed,
        stage: "Stopped at step 2 of 2: Colorization",
      });
      expect(result.current.errorNextStep).toMatch(/Retry/);
      expect(result.current.steps.map((step) => step.status)).toEqual([
        "completed",
        "failed",
      ]);

      await act(async () => result.current.primaryAction.onClick());
      expect(posts).toHaveLength(2);
      expect(posts[1]).toEqual(posts[0]);
      expect(posts[1]).toEqual({
        photoId: PHOTO_ID,
        options: { restore: true, faces: false, colorize: true },
      });
      expect(result.current.errorNextStep).toBeNull();
    });

    it("lists no steps after a failure it can't place", async () => {
      server({
        post: [ok(view("r1", "processing"), 201)],
        get: [ok(view("r1", "failed", USER_MESSAGES.timedOut))],
      });
      const { result } = setup();
      await act(async () => result.current.primaryAction.onClick());
      await tick();

      expect(result.current).toMatchObject({
        status: "failed",
        steps: [],
        stage: "",
      });
      expect(result.current.errorNextStep).toMatch(/Wait a minute/);
    });

    it("has no next step for a message it doesn't know", async () => {
      server({
        post: [
          Response.json(
            {
              error: { code: "rate_limited", message: "Too many. Try later." },
            },
            { status: 429 },
          ),
        ],
      });
      const { result } = setup();
      await act(async () => result.current.primaryAction.onClick());

      expect(result.current.error).toBe("Too many. Try later.");
      expect(result.current.errorNextStep).toBeNull();
    });

    it("disables conflicting actions while processing", async () => {
      server({
        post: [
          ok(view("r1", "processing"), 201),
          ok(view("r2", "processing"), 201),
        ],
        get: [ok(view("r1", "succeeded"))],
      });
      const { result } = setup();
      expect(result.current).toMatchObject({
        isProcessing: false,
        exportDisabled: false,
      });

      await act(async () => result.current.primaryAction.onClick());
      expect(result.current).toMatchObject({
        isProcessing: true,
        optionsDisabled: true,
        exportDisabled: true,
      });
      expect(result.current.primaryAction.disabled).toBe(true);

      await tick();
      expect(result.current).toMatchObject({
        isProcessing: false,
        optionsDisabled: false,
        exportDisabled: false,
      });

      act(() => result.current.setOptions({ faces: true }));
      await act(async () => result.current.primaryAction.onClick());
      // The earlier result stays on screen, but can't be exported mid-run.
      expect(result.current.result?.id).toBe("r1");
      expect(result.current.exportDisabled).toBe(true);
    });
  });

  it("shows a saved result without starting a job or changing pending options (#75)", async () => {
    server({});
    const { result } = setup();
    act(() => result.current.setOptions({ colorize: true }));

    act(() =>
      result.current.showResult(
        { id: "r9", imageUrl: "/api/restorations/r9/image" },
        { restore: true, faces: false, colorize: false },
      ),
    );

    expect(fetch).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      status: "dirty",
      result: { id: "r9", imageUrl: "/api/restorations/r9/image" },
      appliedOptions: { restore: true, faces: false, colorize: false },
      pendingOptions: { colorize: true },
    });
  });
});

describe("useRestoreWorkspace failure copy (#120)", () => {
  const RETRY_KEPT = "Your photo and options are kept.";

  async function startWith(script: { post?: Response[]; get?: Response[] }) {
    server(script);
    const { result } = setup();
    await act(async () => result.current.primaryAction.onClick());
    return result;
  }

  it("blames the connection when the start request throws offline", async () => {
    setOnline(false);
    const result = await startWith({});

    expect(result.current.error).toBe("You're offline. Please try again.");
    expect(result.current.errorNextStep).toBe(
      `Check your internet connection, then select Retry. ${RETRY_KEPT}`,
    );
  });

  it("blames the Unfade server when the start request throws online", async () => {
    setOnline(true);
    const result = await startWith({});

    expect(result.current.error).toBe(
      "We couldn't reach the Unfade server. Please try again.",
    );
    expect(result.current.errorNextStep).toBe(
      `The server isn't responding. Wait a minute, then select Retry. ${RETRY_KEPT}`,
    );
    expect(result.current.errorNextStep).not.toMatch(/internet/i);
  });

  const unknownStep = `Select Retry. ${RETRY_KEPT}`;
  const apiError = (status: number, message = "boom") =>
    Response.json({ error: { code: "x", message } }, { status });

  it("shows the unknown fallback, not an outage, on a 5xx", async () => {
    setOnline(true);
    const result = await startWith({ post: [apiError(500)] });

    expect(result.current.error).toBe(USER_MESSAGES.startUnknown);
    expect(result.current.errorNextStep).toBe(unknownStep);
    expect(result.current.errorNextStep).not.toMatch(/minute|responding/i);
  });

  it("shows the unknown fallback for an unparseable 5xx body", async () => {
    setOnline(true);
    const result = await startWith({
      post: [new Response("<html>bad gateway</html>", { status: 502 })],
    });

    expect(result.current.error).toBe(USER_MESSAGES.startUnknown);
    expect(result.current.errorNextStep).toBe(unknownStep);
  });

  it("says the photo is gone when the start request answers 404", async () => {
    setOnline(true);
    const result = await startWith({
      post: [apiError(404, "Photo not found")],
    });

    expect(result.current.error).toBe(
      "This restoration is no longer available. Please try again.",
    );
    expect(result.current.errorNextStep).toBe(
      "Reload the page. If the photo is gone, upload it again to start over.",
    );
  });

  it("keeps showing the API's message on a 400", async () => {
    const result = await startWith({
      post: [apiError(400, "Pick at least one option.")],
    });

    expect(result.current.error).toBe("Pick at least one option.");
  });

  it("keeps showing the API's message on a 429", async () => {
    const result = await startWith({
      post: [apiError(429, "Too many restorations. Try again in 20 minutes.")],
    });

    expect(result.current.error).toBe(
      "Too many restorations. Try again in 20 minutes.",
    );
    expect(result.current.errorNextStep).toBeNull();
  });

  it.each([
    [
      "startUnavailable",
      USER_MESSAGES.startUnavailable,
      `Wait a minute, then select Retry. ${RETRY_KEPT}`,
    ],
    [
      "startRefused",
      USER_MESSAGES.startRefused,
      "Select Retry to run the same options on the same photo. If it fails again, try fewer options.",
    ],
    ["startUnknown", USER_MESSAGES.startUnknown, unknownStep],
    [
      "legacy startFailed",
      USER_MESSAGES.startFailed,
      `Select Retry to run the same options on the same photo. ${RETRY_KEPT}`,
    ],
  ])(
    "shows the %s headline and its next step when the server stored it",
    async (_, message, step) => {
      setOnline(true);
      const result = await startWith({
        post: [ok(view("r1", "failed", message), 201)],
      });

      expect(result.current.error).toBe(message);
      expect(result.current.errorNextStep).toBe(step);
    },
  );

  it("shows the unknown fallback for a failed row with no error", async () => {
    const result = await startWith({
      post: [ok(view("r1", "failed", null), 201)],
    });

    expect(result.current.error).toBe(USER_MESSAGES.startUnknown);
    expect(result.current.errorNextStep).toBe(unknownStep);
  });

  it("shows the stored failure when a poll finds no provider job", async () => {
    setOnline(true);
    const result = await startWith({
      post: [ok(view("r1", "processing"), 201)],
      get: [ok(view("r1", "failed", USER_MESSAGES.startUnknown))],
    });
    await tick();

    expect(result.current.error).toBe(USER_MESSAGES.startUnknown);
    expect(result.current.errorNextStep).toBe(unknownStep);
  });

  it("gives up with the unknown fallback when polls keep answering 5xx", async () => {
    setOnline(true);
    const get = Array.from({ length: 400 }, () => apiError(503));
    server({ post: [ok(view("r1", "processing"), 201)], get });
    const { result } = setup();
    await act(async () => result.current.primaryAction.onClick());
    await tick(12 * 60 * 1000);

    expect(result.current.status).toBe("failed");
    expect(result.current.error).toBe(USER_MESSAGES.startUnknown);
    expect(result.current.errorNextStep).toBe(unknownStep);
  });

  it("blames the connection only if the last poll got no answer", async () => {
    setOnline(true);
    const get = Array.from({ length: 400 }, () => apiError(503));
    // After the 5xx answers the network drops: the final attempt has no answer.
    server({ post: [ok(view("r1", "processing"), 201)], get });
    const fetchMock = vi.mocked(fetch);
    const inner = fetchMock.getMockImplementation();
    if (!inner) throw new Error("fetch mock has no implementation");
    let calls = 0;
    fetchMock.mockImplementation(async (input, init) => {
      calls += 1;
      if (init?.method !== "POST" && calls > 10) throw new TypeError("net");
      return inner(input, init);
    });
    const { result } = setup();
    await act(async () => result.current.primaryAction.onClick());
    await tick(12 * 60 * 1000);

    expect(result.current.error).toBe(
      "We couldn't reach the Unfade server. Please try again.",
    );
  });

  it("clears the alert on a successful retry and keeps photo and options", async () => {
    setOnline(true);
    const { posts } = server({
      post: [apiError(500), ok(view("r2", "processing"), 201)],
      get: [ok(view("r2", "succeeded"))],
    });
    const { result } = setup();
    act(() => result.current.setOptions({ faces: true }));
    await act(async () => result.current.primaryAction.onClick());
    expect(result.current.error).toBe(USER_MESSAGES.startUnknown);
    expect(result.current.primaryAction.label).toBe("Retry");

    await act(async () => result.current.primaryAction.onClick());
    expect(result.current.error).toBeNull();
    expect(result.current.errorNextStep).toBeNull();
    await tick();

    expect(result.current.status).toBe("completed");
    expect(result.current.error).toBeNull();
    expect(result.current.errorNextStep).toBeNull();
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
    expect(posts[1]).toMatchObject({ photoId: PHOTO_ID });
    expect(posts[1]).toMatchObject({ options: { faces: true } });
  });

  it("keeps the stored start-failed headline unchanged", () => {
    expect(USER_MESSAGES.startFailed).toBe(
      "We couldn't start the restoration. Please try again.",
    );
  });

  it.each([
    [
      "offline",
      false,
      "You're offline. Please try again.",
      /Check your internet connection/,
    ],
    [
      "online",
      true,
      "We couldn't reach the Unfade server. Please try again.",
      /The server isn't responding/,
    ],
  ])(
    "gives up polling with the %s copy when no answer ever comes",
    async (_, online, message, nextStep) => {
      setOnline(online);
      server({ post: [ok(view("r1", "processing"), 201)] });
      const { result } = setup();
      await act(async () => result.current.primaryAction.onClick());
      await tick(12 * 60 * 1000);

      expect(result.current.status).toBe("failed");
      expect(result.current.error).toBe(message);
      expect(result.current.errorNextStep).toMatch(nextStep);
    },
  );
});
