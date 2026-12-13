// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PhotoRestoration } from "@/lib/validation/photo-restorations";
import type { RestorationView } from "@/lib/validation/restoration-view";
import { expectNoAxeViolations } from "@/test/axe";
import { HISTORY_COPY, RestorationHistory } from "./restoration-history";
import {
  HISTORY_MESSAGES,
  useRestorationHistory,
} from "./use-restoration-history";
import { POLL_INTERVAL_MS } from "./use-restoration-job";
import { useRestoreWorkspace } from "./use-restore-workspace";

const PHOTO_ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";
const LIST_URL = `/api/photos/${PHOTO_ID}/restorations`;

const saved = (
  id: string,
  options: PhotoRestoration["options"],
  minute: number,
): PhotoRestoration => ({
  id,
  options,
  createdAt: new Date(Date.UTC(2026, 11, 12, 10, minute)).toISOString(),
  resultImageUrl: `/api/restorations/${id}/image`,
});

const R1 = saved("r1", { restore: true, faces: false, colorize: false }, 1);
const R2 = saved(
  "r2",
  { restore: true, faces: true, colorize: false, upscale: 2 },
  2,
);

type Reply = Response | Error;

/**
 * Scripted server. The list answers `GET /api/photos/:id/restorations`;
 * other GETs and POSTs are taken in order. Every call is recorded.
 */
function server(script: { list: Reply; post?: Reply[]; get?: Reply[] }) {
  const calls: Array<{ method: string; url: string }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const url = String(input);
      calls.push({ method, url });
      const next =
        url === LIST_URL
          ? script.list
          : (method === "POST" ? script.post : script.get)?.shift();
      if (!next) throw new Error(`Unexpected ${method} ${url}`);
      if (next instanceof Error) throw next;
      return next;
    }),
  );
  return { calls, posts: () => calls.filter((c) => c.method === "POST") };
}

const list = (restorations: PhotoRestoration[]) =>
  Response.json({ restorations });

const view = (id: string, status: RestorationView["status"]) => ({
  restoration: {
    id,
    status,
    error: null,
    resultImageUrl:
      status === "succeeded" ? `/api/restorations/${id}/image` : null,

    steps: null,
  },
});

/** The workspace, the history, and what the canvas would show. */
function Harness({ initialRestorationId }: { initialRestorationId?: string }) {
  const workspace = useRestoreWorkspace(PHOTO_ID);
  const history = useRestorationHistory({
    photoId: PHOTO_ID,
    workspace,
    initialRestorationId,
  });
  return (
    <div>
      <p data-testid="shown">{workspace.result?.id ?? "original"}</p>
      <p data-testid="status">{workspace.status}</p>
      <p data-testid="pending">{JSON.stringify(workspace.pendingOptions)}</p>
      <button
        type="button"
        onClick={() => workspace.setOptions({ colorize: true })}
      >
        Pick colorize
      </button>
      <button type="button" onClick={workspace.primaryAction.onClick}>
        {workspace.primaryAction.label}
      </button>
      <RestorationHistory history={history} />
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const shown = () => screen.getByTestId("shown").textContent;
const button = (name: RegExp) => screen.getByRole("button", { name });
const results = () => within(screen.getByRole("list", { name: "Results" }));

describe("RestorationHistory", () => {
  it("lists saved results with their options and starts on the original", async () => {
    server({ list: list([R1, R2]) });
    render(<Harness />);

    expect(
      await screen.findByText(/Result 2: General restoration/),
    ).toBeInTheDocument();
    expect(
      results().getByRole("button", { name: /Result 1: General restoration/i }),
    ).toBeInTheDocument();
    expect(
      results().getByRole("button", {
        name: /Result 2: .*Face enhancement.*Upscale 2×/i,
      }),
    ).toBeInTheDocument();
    expect(
      results().getByRole("button", { name: HISTORY_COPY.original }),
    ).toHaveAttribute("aria-current", "true");
    expect(shown()).toBe("original");
    expect(button(/^undo$/i)).toBeDisabled();
    expect(button(/^redo$/i)).toBeEnabled();
    expect(button(/^restore original$/i)).toBeDisabled();
  });

  it("selects, undoes, redoes, and restores the original without any POST", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { posts } = server({ list: list([R1, R2]) });
    render(<Harness />);
    await screen.findByText(/Result 2:/);
    await user.click(button(/pick colorize/i));

    await user.click(results().getByRole("button", { name: /Result 2:/ }));
    expect(shown()).toBe("r2");
    expect(
      results().getByRole("button", { name: /Result 2:/ }),
    ).toHaveAttribute("aria-current", "true");
    // Showing a result keeps the pending adjustments.
    expect(screen.getByTestId("pending").textContent).toBe(
      JSON.stringify({ colorize: true }),
    );
    expect(screen.getByTestId("status").textContent).toBe("dirty");

    await user.click(button(/^undo$/i));
    expect(shown()).toBe("r1");
    await user.click(button(/^undo$/i));
    expect(shown()).toBe("original");
    expect(button(/^undo$/i)).toBeDisabled();

    await user.click(button(/^redo$/i));
    expect(shown()).toBe("r1");
    await user.click(button(/^redo$/i));
    expect(shown()).toBe("r2");
    expect(button(/^redo$/i)).toBeDisabled();

    await user.click(button(/^restore original$/i));
    expect(shown()).toBe("original");

    expect(posts()).toEqual([]);
  });

  it("selects the result the page asked for", async () => {
    server({ list: list([R1, R2]) });
    render(<Harness initialRestorationId="r1" />);

    await screen.findByText(/Result 2:/);
    expect(shown()).toBe("r1");
    expect(
      results().getByRole("button", { name: /Result 1:/ }),
    ).toHaveAttribute("aria-current", "true");
  });

  it("appends a new result and makes it current, keeping later ones", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    server({
      list: list([R1, R2]),
      post: [Response.json(view("r3", "processing"), { status: 201 })],
      get: [Response.json(view("r3", "succeeded"))],
    });
    render(<Harness />);
    await screen.findByText(/Result 2:/);
    await user.click(results().getByRole("button", { name: /Result 1:/ }));
    await user.click(button(/pick colorize/i));

    await user.click(button(/apply changes/i));
    // History waits while the run is in flight.
    expect(button(/^undo$/i)).toBeDisabled();
    expect(results().getByRole("button", { name: /Result 2:/ })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
    });

    expect(shown()).toBe("r3");
    expect(
      results().getByRole("button", { name: /Result 3: .*Colorization/i }),
    ).toHaveAttribute("aria-current", "true");
    expect(results().getAllByRole("button")).toHaveLength(4);
    await user.click(button(/^undo$/i));
    expect(shown()).toBe("r2");
  });

  it("says when there are no results yet", async () => {
    server({ list: list([]) });
    render(<Harness />);

    expect(await screen.findByText(HISTORY_COPY.empty)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Results" })).toBeNull();
  });

  it.each([
    ["a server error", () => Response.json({}, { status: 500 })],
    ["a malformed list", () => Response.json({ restorations: [{}] })],
    ["a network error", () => new Error("offline")],
  ])("reports %s while loading", async (_label, reply) => {
    server({ list: reply() });
    render(<Harness />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      HISTORY_MESSAGES.loadFailed,
    );
  });

  it("labels a result whose options couldn't be read", async () => {
    server({ list: list([{ ...R1, options: null }]) });
    render(<Harness />);

    expect(
      await screen.findByText(/Result 1: Options unavailable/),
    ).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    server({ list: list([R1, R2]) });
    const { container } = render(<Harness initialRestorationId="r2" />);
    await screen.findByText(/Result 2:/);

    await expectNoAxeViolations(container);
  });
});
