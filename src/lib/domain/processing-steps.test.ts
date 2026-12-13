import { describe, expect, it } from "vitest";
import {
  deriveStepProgress,
  processingStage,
  processingStepItems,
  stepLabel,
} from "./processing-steps";
import type { RestorationStep } from "./restoration-options";

const THREE: RestorationStep[] = [
  { kind: "restore" },
  { kind: "faces" },
  { kind: "upscale", factor: 4 },
];

describe("deriveStepProgress", () => {
  it("returns null when the provider can't tell which step runs", () => {
    expect(deriveStepProgress(THREE, "processing", null)).toBeNull();
  });

  it("marks the running step from the number of steps still to start", () => {
    // 2 steps still to start after the running one: the first step runs.
    expect(deriveStepProgress(THREE, "processing", 2)).toEqual([
      { kind: "restore", status: "processing" },
      { kind: "faces", status: "queued" },
      { kind: "upscale", factor: 4, status: "queued" },
    ]);
    expect(deriveStepProgress(THREE, "processing", 1)).toEqual([
      { kind: "restore", status: "completed" },
      { kind: "faces", status: "processing" },
      { kind: "upscale", factor: 4, status: "queued" },
    ]);
    expect(deriveStepProgress(THREE, "processing", 0)).toEqual([
      { kind: "restore", status: "completed" },
      { kind: "faces", status: "completed" },
      { kind: "upscale", factor: 4, status: "processing" },
    ]);
  });

  it("marks the step that was running when the job failed", () => {
    expect(deriveStepProgress(THREE, "failed", 1)).toEqual([
      { kind: "restore", status: "completed" },
      { kind: "faces", status: "failed" },
      { kind: "upscale", factor: 4, status: "queued" },
    ]);
  });

  it("marks every step completed once the last one succeeded", () => {
    expect(deriveStepProgress(THREE, "succeeded", 0)).toEqual([
      { kind: "restore", status: "completed" },
      { kind: "faces", status: "completed" },
      { kind: "upscale", factor: 4, status: "completed" },
    ]);
  });

  it("returns null for anything it can't explain", () => {
    // Queued jobs haven't reached the provider yet.
    expect(deriveStepProgress(THREE, "queued", 2)).toBeNull();
    // A success with steps still to run can't happen.
    expect(deriveStepProgress(THREE, "succeeded", 1)).toBeNull();
    // More steps left than were selected: the options and the job disagree.
    expect(deriveStepProgress(THREE, "processing", 3)).toBeNull();
    expect(deriveStepProgress(THREE, "processing", -1)).toBeNull();
    expect(deriveStepProgress(THREE, "processing", 0.5)).toBeNull();
    expect(deriveStepProgress([], "processing", 0)).toBeNull();
  });
});

describe("stepLabel", () => {
  it("uses the option labels, with the upscale factor", () => {
    expect(stepLabel({ kind: "faces" })).toBe("Face enhancement");
    expect(stepLabel({ kind: "upscale", factor: 2 })).toBe("Upscale 2×");
  });
});

describe("processingStepItems", () => {
  it("lists the requested steps with the server's statuses", () => {
    expect(
      processingStepItems(THREE, deriveStepProgress(THREE, "processing", 1)),
    ).toEqual([
      { kind: "restore", label: "General restoration", status: "completed" },
      { kind: "faces", label: "Face enhancement", status: "processing" },
      { kind: "upscale", label: "Upscale 4×", status: "queued" },
    ]);
  });

  it("leaves every status unknown when the server has no per-step status", () => {
    expect(processingStepItems(THREE, null).map((item) => item.status)).toEqual(
      [null, null, null],
    );
  });

  it("ignores server statuses that don't match the requested steps", () => {
    const other = deriveStepProgress(
      [
        { kind: "restore" },
        { kind: "colorize" },
        { kind: "upscale", factor: 4 },
      ],
      "processing",
      1,
    );
    expect(
      processingStepItems(THREE, other).map((item) => item.status),
    ).toEqual([null, null, null]);
    expect(
      processingStepItems(
        THREE,
        deriveStepProgress(
          [
            { kind: "restore" },
            { kind: "faces" },
            { kind: "upscale", factor: 2 },
          ],
          "processing",
          1,
        ),
      ).map((item) => item.status),
    ).toEqual([null, null, null]);
    expect(
      processingStepItems(
        THREE,
        deriveStepProgress([{ kind: "restore" }], "processing", 0),
      ).map((item) => item.status),
    ).toEqual([null, null, null]);
  });
});

describe("processingStage", () => {
  it("names the running step and its place", () => {
    const items = processingStepItems(
      THREE,
      deriveStepProgress(THREE, "processing", 1),
    );
    expect(processingStage(items, "processing")).toBe(
      "Step 2 of 3: Face enhancement",
    );
  });

  it("counts the steps when it can't tell which one runs", () => {
    expect(
      processingStage(processingStepItems(THREE, null), "processing"),
    ).toBe("Processing 3 steps");
    expect(
      processingStage(
        processingStepItems([{ kind: "restore" }], null),
        "processing",
      ),
    ).toBe("Processing 1 step");
  });

  it("names the step a failed run stopped at", () => {
    const items = processingStepItems(
      THREE,
      deriveStepProgress(THREE, "failed", 0),
    );
    expect(processingStage(items, "failed")).toBe(
      "Stopped at step 3 of 3: Upscale 4×",
    );
  });

  it("says nothing about a failed run when the failed step is unknown", () => {
    expect(processingStage(processingStepItems(THREE, null), "failed")).toBe(
      "",
    );
  });

  it("is empty when there are no steps", () => {
    expect(processingStage([], "processing")).toBe("");
    expect(processingStage([], "failed")).toBe("");
  });

  it("never mentions percentages or times", () => {
    for (const remaining of [0, 1, 2]) {
      const stage = processingStage(
        processingStepItems(
          THREE,
          deriveStepProgress(THREE, "processing", remaining),
        ),
        "processing",
      );
      expect(stage).not.toMatch(/%|second|minute|remaining|left/i);
    }
  });
});
