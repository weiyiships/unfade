import { describe, expect, it } from "vitest";
import { NO_OPTIONS_MESSAGE } from "@/lib/validation/restoration-options";
import {
  type WorkspaceEvent,
  type WorkspaceState,
  initialWorkspace,
  isStale,
  primaryAction,
  sameOptions,
  startableOptions,
  statusMessage,
  validationError,
  workspaceReducer,
} from "./workspace-state";

const R1 = { id: "r1", imageUrl: "/api/restorations/r1/image" };
const R2 = { id: "r2", imageUrl: "/api/restorations/r2/image" };

function run(...events: WorkspaceEvent[]): WorkspaceState {
  return events.reduce(workspaceReducer, initialWorkspace());
}

const start: WorkspaceEvent = { type: "start" };
const succeed = (result = R1): WorkspaceEvent => ({
  type: "succeeded",
  result,
});
const fail = (message = "The restoration failed."): WorkspaceEvent => ({
  type: "failed",
  message,
});
const edit = (options: WorkspaceState["pending"]): WorkspaceEvent => ({
  type: "edit",
  options,
});

describe("sameOptions", () => {
  it("applies the schema defaults before comparing", () => {
    expect(
      sameOptions({}, { restore: true, faces: false, colorize: false }),
    ).toBe(true);
    expect(sameOptions({ faces: true }, { restore: true, faces: true })).toBe(
      true,
    );
    expect(sameOptions({}, { faces: true })).toBe(false);
  });

  it("treats a missing upscale as off, and compares the factor", () => {
    expect(sameOptions({}, { upscale: undefined })).toBe(true);
    expect(sameOptions({}, { upscale: 2 })).toBe(false);
    expect(sameOptions({ upscale: 2 }, { upscale: 2 })).toBe(true);
    expect(sameOptions({ upscale: 2 }, { upscale: 4 })).toBe(false);
  });

  it("never matches an invalid selection or a missing one", () => {
    const none = { restore: false };
    expect(sameOptions(none, none)).toBe(false);
    expect(sameOptions({}, null)).toBe(false);
  });
});

describe("workspaceReducer transitions", () => {
  it("starts idle with the default options and nothing applied", () => {
    const state = initialWorkspace();
    expect(state).toMatchObject({
      status: "idle",
      pending: {},
      applied: null,
      requested: null,
      result: null,
      error: null,
      attempted: false,
    });
  });

  it("idle → edit stays idle (no result to differ from)", () => {
    expect(run(edit({ faces: true })).status).toBe("idle");
  });

  it("idle → start → processing with the parsed options requested", () => {
    const state = run(edit({ faces: true }), start);
    expect(state.status).toBe("processing");
    expect(state.requested).toEqual({
      restore: true,
      faces: true,
      colorize: false,
    });
  });

  it("processing → succeeded → completed with the result and applied options", () => {
    const state = run(edit({ colorize: true }), start, succeed());
    expect(state).toMatchObject({
      status: "completed",
      result: R1,
      applied: { restore: true, faces: false, colorize: true },
      error: null,
    });
  });

  it("processing → failed keeps the previous result and applied options", () => {
    const state = run(start, succeed(), edit({ faces: true }), start, fail());
    expect(state).toMatchObject({
      status: "failed",
      result: R1,
      applied: { restore: true, faces: false, colorize: false },
      error: "The restoration failed.",
    });
  });

  it("completed → edit to different options → dirty, back to the same → completed", () => {
    const dirty = run(start, succeed(), edit({ upscale: 2 }));
    expect(dirty.status).toBe("dirty");
    expect(workspaceReducer(dirty, edit({})).status).toBe("completed");
  });

  it("dirty → start → processing → succeeded replaces the result", () => {
    const state = run(
      start,
      succeed(R1),
      edit({ upscale: 4 }),
      start,
      succeed(R2),
    );
    expect(state).toMatchObject({
      status: "completed",
      result: R2,
      applied: { upscale: 4 },
    });
  });

  it("failed → start retries the same options", () => {
    const failed = run(edit({ colorize: true }), start, fail());
    const retried = workspaceReducer(failed, start);
    expect(retried.status).toBe("processing");
    expect(retried.requested).toEqual(failed.requested);
    expect(retried.error).toBeNull();
  });

  it("failed → edit settles back to idle, dirty or completed and drops the error", () => {
    expect(run(start, fail(), edit({ faces: true }))).toMatchObject({
      status: "idle",
      error: null,
    });
    expect(
      run(start, succeed(), edit({ faces: true }), start, fail(), edit({})),
    ).toMatchObject({ status: "completed", error: null });
    expect(
      run(
        start,
        succeed(),
        edit({ faces: true }),
        start,
        fail(),
        edit({ colorize: true }),
      ),
    ).toMatchObject({ status: "dirty", error: null });
  });

  describe("rejected transitions return the same state", () => {
    const cases: Array<[string, WorkspaceState, WorkspaceEvent]> = [
      ["start while processing", run(start), start],
      ["edit while processing", run(start), edit({ faces: true })],
      [
        "start when settings equal the applied ones",
        run(start, succeed()),
        start,
      ],
      ["succeeded while idle", run(), succeed()],
      ["failed while idle", run(), fail()],
      ["succeeded while completed", run(start, succeed()), succeed(R2)],
      ["failed while completed", run(start, succeed()), fail()],
      ["succeeded while failed", run(start, fail()), succeed()],
      [
        "failed while dirty",
        run(start, succeed(), edit({ faces: true })),
        fail(),
      ],
    ];
    it.each(cases)("%s", (_, state, event) => {
      expect(workspaceReducer(state, event)).toBe(state);
    });
  });

  it("starting with no option chosen only records the attempt", () => {
    const none = run(edit({ restore: false }));
    const attempted = workspaceReducer(none, start);
    expect(attempted.status).toBe("idle");
    expect(attempted.requested).toBeNull();
    expect(attempted.attempted).toBe(true);
    // A second attempt changes nothing more.
    expect(workspaceReducer(attempted, start)).toBe(attempted);
  });
});

describe("validationError", () => {
  it("is null before the user tries to apply, even with nothing chosen", () => {
    expect(validationError(run(edit({ restore: false })))).toBeNull();
  });

  it("shows the empty-selection message after an attempt", () => {
    expect(validationError(run(edit({ restore: false }), start))).toBe(
      NO_OPTIONS_MESSAGE,
    );
  });

  it("clears when the selection changes again", () => {
    const state = run(edit({ restore: false }), start, edit({ upscale: 2 }));
    expect(validationError(state)).toBeNull();
    expect(
      validationError(workspaceReducer(state, edit({ restore: false }))),
    ).toBeNull();
  });
});

describe("startableOptions", () => {
  it("is the parsed pending options when a start would be accepted", () => {
    expect(startableOptions(run(edit({ upscale: 2 })))).toEqual({
      restore: true,
      faces: false,
      colorize: false,
      upscale: 2,
    });
    expect(startableOptions(run(start, fail()))).toEqual({
      restore: true,
      faces: false,
      colorize: false,
    });
  });

  it("is null while processing, with nothing chosen, or with nothing changed", () => {
    expect(startableOptions(run(start))).toBeNull();
    expect(startableOptions(run(edit({ restore: false })))).toBeNull();
    expect(startableOptions(run(start, succeed()))).toBeNull();
  });
});

describe("primaryAction", () => {
  it.each<[string, WorkspaceState, { label: string; disabled: boolean }]>([
    ["idle", run(), { label: "Restore photo", disabled: false }],
    [
      "idle with nothing chosen (an attempt shows the error)",
      run(edit({ restore: false })),
      { label: "Restore photo", disabled: false },
    ],
    ["processing", run(start), { label: "Processing…", disabled: true }],
    [
      "completed",
      run(start, succeed()),
      { label: "Apply changes", disabled: true },
    ],
    [
      "dirty",
      run(start, succeed(), edit({ faces: true })),
      { label: "Apply changes", disabled: false },
    ],
    ["failed", run(start, fail()), { label: "Retry", disabled: false }],
    [
      "failed after a result",
      run(start, succeed(), edit({ faces: true }), start, fail()),
      { label: "Retry", disabled: false },
    ],
    [
      "edited after a failure with no result",
      run(start, fail(), edit({ faces: true })),
      { label: "Restore photo", disabled: false },
    ],
  ])("%s", (_, state, expected) => {
    expect(primaryAction(state)).toEqual(expected);
  });
});

describe("isStale", () => {
  it("is false with no result", () => {
    expect(isStale(run(edit({ faces: true })))).toBe(false);
  });

  it("is false when the result matches the pending options", () => {
    expect(isStale(run(start, succeed()))).toBe(false);
  });

  it("is true when dirty with a result shown", () => {
    expect(isStale(run(start, succeed(), edit({ faces: true })))).toBe(true);
  });

  it("stays true after a failed rerun, since the old result is still shown", () => {
    expect(
      isStale(run(start, succeed(), edit({ faces: true }), start, fail())),
    ).toBe(true);
  });

  it("is false while processing (the progress message covers it)", () => {
    expect(isStale(run(start, succeed(), edit({ faces: true }), start))).toBe(
      false,
    );
  });
});

describe("statusMessage", () => {
  it("is empty while idle, dirty, or failed (the error is its own alert)", () => {
    expect(statusMessage(run())).toBe("");
    expect(statusMessage(run(start, succeed(), edit({ faces: true })))).toBe(
      "",
    );
    expect(statusMessage(run(start, fail()))).toBe("");
  });

  it("describes the first run and a rerun differently", () => {
    expect(statusMessage(run(start))).toMatch(/restoring your photo/i);
    expect(
      statusMessage(run(start, succeed(), edit({ faces: true }), start)),
    ).toMatch(/restoring with your new options/i);
  });

  it("announces a ready result", () => {
    expect(statusMessage(run(start, succeed()))).toMatch(/ready/i);
  });

  it("never shows success next to a validation error", () => {
    const state = run(start, succeed(), edit({ restore: false }), start);
    expect(validationError(state)).toBe(NO_OPTIONS_MESSAGE);
    expect(statusMessage(state)).toBe("");
  });
});

describe("show (history selection, #75)", () => {
  const FACES = { restore: true, faces: true, colorize: false };
  const show = (
    result: WorkspaceState["result"],
    applied: WorkspaceState["applied"],
  ): WorkspaceEvent => ({ type: "show", result, applied });

  it("shows an earlier result with its options, without touching pending", () => {
    const state = run(
      start,
      succeed(R2),
      edit({ colorize: true }),
      show(R1, FACES),
    );
    expect(state).toMatchObject({
      status: "dirty",
      result: R1,
      applied: FACES,
      pending: { colorize: true },
    });
    expect(startableOptions(state)).not.toBeNull();
  });

  it("is completed when the pending options made the shown result", () => {
    const state = run(edit(FACES), start, succeed(R2), show(R1, FACES));
    expect(state.status).toBe("completed");
  });

  it("shows only the original when given no result", () => {
    const state = run(start, succeed(R1), show(null, null));
    expect(state).toMatchObject({
      status: "idle",
      result: null,
      applied: null,
    });
    expect(primaryAction(state).label).toBe("Restore photo");
  });

  it("clears a shown failure", () => {
    const state = run(
      start,
      succeed(R1),
      edit({ faces: true }),
      start,
      fail(),
      show(R1, FACES),
    );
    expect(state).toMatchObject({ status: "completed", error: null });
  });

  it("is ignored while processing", () => {
    const before = run(start);
    expect(workspaceReducer(before, show(R1, FACES))).toBe(before);
  });
});
