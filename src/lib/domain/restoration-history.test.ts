import { describe, expect, it } from "vitest";
import type { PhotoRestoration } from "@/lib/validation/photo-restorations";
import {
  canRedo,
  canRestoreOriginal,
  canUndo,
  currentEntry,
  type HistoryState,
  historyReducer,
  initialHistory,
  ORIGINAL,
} from "./restoration-history";

const entry = (id: string, minute = 0): PhotoRestoration => ({
  id,
  options: { restore: true, faces: false, colorize: false },
  createdAt: new Date(Date.UTC(2026, 11, 12, 10, minute)).toISOString(),
  resultImageUrl: `/api/restorations/${id}/image`,
});

const a = entry("a", 1);
const b = entry("b", 2);
const c = entry("c", 3);

const withEntries = (
  entries: PhotoRestoration[],
  current: number,
): HistoryState => ({ entries, current });

describe("initialHistory", () => {
  it("starts on the original with no results", () => {
    const state = initialHistory();
    expect(state).toEqual({ entries: [], current: ORIGINAL });
    expect(currentEntry(state)).toBeNull();
    expect(canUndo(state)).toBe(false);
    expect(canRedo(state)).toBe(false);
    expect(canRestoreOriginal(state)).toBe(false);
  });
});

describe("undo and redo", () => {
  it("steps back through results and then to the original", () => {
    let state = withEntries([a, b, c], 2);
    state = historyReducer(state, { type: "undo" });
    expect(currentEntry(state)).toBe(b);
    state = historyReducer(state, { type: "undo" });
    expect(currentEntry(state)).toBe(a);
    state = historyReducer(state, { type: "undo" });
    expect(state.current).toBe(ORIGINAL);
    expect(currentEntry(state)).toBeNull();
    expect(canUndo(state)).toBe(false);
  });

  it("does nothing when undo is out of bounds", () => {
    const state = withEntries([a], ORIGINAL);
    expect(historyReducer(state, { type: "undo" })).toBe(state);
  });

  it("steps forward from the original to the newest result", () => {
    let state = withEntries([a, b], ORIGINAL);
    expect(canRedo(state)).toBe(true);
    state = historyReducer(state, { type: "redo" });
    expect(currentEntry(state)).toBe(a);
    state = historyReducer(state, { type: "redo" });
    expect(currentEntry(state)).toBe(b);
    expect(canRedo(state)).toBe(false);
  });

  it("does nothing when redo is out of bounds", () => {
    const state = withEntries([a, b], 1);
    expect(historyReducer(state, { type: "redo" })).toBe(state);
    const empty = initialHistory();
    expect(historyReducer(empty, { type: "redo" })).toBe(empty);
  });
});

describe("restoreOriginal", () => {
  it("shows the original and keeps every result", () => {
    const state = historyReducer(withEntries([a, b], 1), {
      type: "restoreOriginal",
    });
    expect(state).toEqual({ entries: [a, b], current: ORIGINAL });
    expect(canRestoreOriginal(state)).toBe(false);
    expect(canRedo(state)).toBe(true);
  });

  it("does nothing on the original", () => {
    const state = withEntries([a], ORIGINAL);
    expect(historyReducer(state, { type: "restoreOriginal" })).toBe(state);
  });
});

describe("select", () => {
  it("selects a result by id", () => {
    const state = historyReducer(withEntries([a, b, c], 2), {
      type: "select",
      id: "a",
    });
    expect(currentEntry(state)).toBe(a);
    expect(canUndo(state)).toBe(true);
    expect(canRedo(state)).toBe(true);
    expect(canRestoreOriginal(state)).toBe(true);
  });

  it("ignores unknown ids and the current entry", () => {
    const state = withEntries([a, b], 1);
    expect(historyReducer(state, { type: "select", id: "zzz" })).toBe(state);
    expect(historyReducer(state, { type: "select", id: "b" })).toBe(state);
  });
});

describe("append", () => {
  it("appends a new result and makes it current", () => {
    const state = historyReducer(withEntries([a], 0), {
      type: "append",
      entry: b,
    });
    expect(state).toEqual({ entries: [a, b], current: 1 });
  });

  it("keeps later results when appending after going back", () => {
    let state = withEntries([a, b], 0);
    state = historyReducer(state, { type: "append", entry: c });
    expect(state.entries).toEqual([a, b, c]);
    expect(currentEntry(state)).toBe(c);
    // Undo walks back through the kept result, not a branch.
    state = historyReducer(state, { type: "undo" });
    expect(currentEntry(state)).toBe(b);
  });

  it("appends from the original too", () => {
    const state = historyReducer(withEntries([a], ORIGINAL), {
      type: "append",
      entry: b,
    });
    expect(state).toEqual({ entries: [a, b], current: 1 });
  });

  it("selects a result it already has instead of adding it twice", () => {
    const state = historyReducer(withEntries([a, b], 1), {
      type: "append",
      entry: a,
    });
    expect(state).toEqual({ entries: [a, b], current: 0 });
  });
});

describe("load", () => {
  it("replaces an empty history and stays on the original", () => {
    const state = historyReducer(initialHistory(), {
      type: "load",
      entries: [a, b],
    });
    expect(state).toEqual({ entries: [a, b], current: ORIGINAL });
  });

  it("selects the requested result", () => {
    const state = historyReducer(initialHistory(), {
      type: "load",
      entries: [a, b, c],
      selectId: "b",
    });
    expect(currentEntry(state)).toBe(b);
  });

  it("ignores a requested id that isn't a loaded result", () => {
    const state = historyReducer(initialHistory(), {
      type: "load",
      entries: [a],
      selectId: "missing",
    });
    expect(state.current).toBe(ORIGINAL);
  });

  it("keeps results appended before the list arrived, and the current one", () => {
    const local = { ...c, createdAt: "2026-12-12T11:00:00.000Z" };
    const before = historyReducer(initialHistory(), {
      type: "append",
      entry: local,
    });
    const state = historyReducer(before, {
      type: "load",
      entries: [a, b],
    });
    expect(state.entries).toEqual([a, b, local]);
    expect(currentEntry(state)).toBe(local);
  });

  it("prefers the server's copy of a result it already has", () => {
    const local = { ...b, createdAt: "2026-12-12T11:00:00.000Z" };
    const before = historyReducer(initialHistory(), {
      type: "append",
      entry: local,
    });
    const state = historyReducer(before, {
      type: "load",
      entries: [a, b],
      selectId: "a",
    });
    expect(state.entries).toEqual([a, b]);
    // The shown result wins over the requested one: it's already on screen.
    expect(currentEntry(state)).toBe(b);
  });
});
