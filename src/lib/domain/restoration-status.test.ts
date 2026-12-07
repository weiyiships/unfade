import { describe, expect, it } from "vitest";
import {
  hasTimedOut,
  isTerminal,
  RESTORATION_TIMEOUT_MS,
  transition,
} from "./restoration-status";

describe("transition", () => {
  it.each([
    ["queued", "processing"],
    ["queued", "failed"],
    ["processing", "succeeded"],
    ["processing", "failed"],
  ] as const)("allows %s → %s", (from, to) => {
    expect(transition(from, to)).toEqual({ ok: true, status: to });
  });

  it("treats staying in the same status as a no-op", () => {
    expect(transition("processing", "processing")).toEqual({
      ok: true,
      status: "processing",
    });
  });

  it.each([
    ["queued", "succeeded"],
    ["processing", "queued"],
    ["succeeded", "failed"],
    ["succeeded", "processing"],
    ["failed", "succeeded"],
  ] as const)("rejects %s → %s", (from, to) => {
    expect(transition(from, to)).toEqual({
      ok: false,
      error: `Cannot move a restoration from ${from} to ${to}`,
    });
  });

  it("allows retry from failed back to queued", () => {
    expect(transition("failed", "queued")).toEqual({
      ok: true,
      status: "queued",
    });
  });
});

describe("isTerminal", () => {
  it.each([
    ["queued", false],
    ["processing", false],
    ["succeeded", true],
    ["failed", true],
  ] as const)("%s → %s", (status, terminal) => {
    expect(isTerminal(status)).toBe(terminal);
  });
});

describe("hasTimedOut (FR-2 timeout)", () => {
  const createdAt = new Date("2026-12-07T12:00:00.000Z");
  const after = (ms: number) => new Date(createdAt.getTime() + ms);

  it("gives a job 10 minutes, well inside Replicate's 1-hour output expiry", () => {
    expect(RESTORATION_TIMEOUT_MS).toBe(10 * 60 * 1000);
  });

  it("is not timed out up to the limit", () => {
    expect(hasTimedOut(createdAt, after(RESTORATION_TIMEOUT_MS))).toBe(false);
  });

  it("is timed out after the limit", () => {
    expect(hasTimedOut(createdAt, after(RESTORATION_TIMEOUT_MS + 1))).toBe(
      true,
    );
  });
});
