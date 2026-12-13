// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RestorationView } from "@/lib/validation/restoration-view";
import { NO_OPTIONS_MESSAGE } from "@/lib/validation/restoration-options";
import { POLL_INTERVAL_MS } from "./use-restoration-job";
import { useRestoreWorkspace } from "./use-restore-workspace";

const PHOTO_ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";

const view = (
  id: string,
  status: RestorationView["status"],
  error: string | null = null,
): RestorationView => ({
  id,
  status,
  error,
  resultImageUrl:
    status === "succeeded" ? `/api/restorations/${id}/image` : null,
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
});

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
