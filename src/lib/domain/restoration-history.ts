import type { PhotoRestoration } from "@/lib/validation/photo-restorations";

/**
 * A photo's restoration history in the workspace (#75): its succeeded
 * results, oldest first, and which one is on screen. Selecting a result only
 * changes what is shown; it never reruns a model.
 *
 * The timeline is `[original, result 0, result 1, ...]`, so `current` is an
 * entry index or `ORIGINAL` (-1). Undo steps one back along it (from the
 * oldest result to the original), Redo one forward, and Restore original
 * jumps to the start.
 *
 * New results always append at the end and become current. Going back and
 * then producing a new result does not discard the later results the way an
 * editor's redo stack would: every result is a saved restoration the user
 * paid time for, and the server lists them all by time anyway, so truncating
 * locally would hide results that come back on the next visit. Redo is
 * therefore just "the next newer result".
 */
export const ORIGINAL = -1;

export type HistoryEntry = PhotoRestoration;

export type HistoryState = {
  entries: HistoryEntry[];
  /** An index into `entries`, or `ORIGINAL` when only the original shows. */
  current: number;
};

export type HistoryEvent =
  | { type: "undo" }
  | { type: "redo" }
  | { type: "restoreOriginal" }
  | { type: "select"; id: string }
  | { type: "append"; entry: HistoryEntry }
  /** The server's list arrived; `selectId` is shown if nothing else is. */
  | { type: "load"; entries: HistoryEntry[]; selectId?: string };

export function initialHistory(): HistoryState {
  return { entries: [], current: ORIGINAL };
}

export function currentEntry(state: HistoryState): HistoryEntry | null {
  return state.entries[state.current] ?? null;
}

export function canUndo(state: HistoryState): boolean {
  return state.current > ORIGINAL;
}

export function canRedo(state: HistoryState): boolean {
  return state.current < state.entries.length - 1;
}

export function canRestoreOriginal(state: HistoryState): boolean {
  return state.current !== ORIGINAL;
}

function indexOf(entries: HistoryEntry[], id: string | undefined): number {
  return id === undefined ? ORIGINAL : entries.findIndex((e) => e.id === id);
}

function moveTo(state: HistoryState, index: number): HistoryState {
  return index === state.current ? state : { ...state, current: index };
}

export function historyReducer(
  state: HistoryState,
  event: HistoryEvent,
): HistoryState {
  switch (event.type) {
    case "undo":
      return canUndo(state) ? moveTo(state, state.current - 1) : state;
    case "redo":
      return canRedo(state) ? moveTo(state, state.current + 1) : state;
    case "restoreOriginal":
      return moveTo(state, ORIGINAL);
    case "select": {
      const index = indexOf(state.entries, event.id);
      return index === ORIGINAL ? state : moveTo(state, index);
    }
    case "append": {
      const index = indexOf(state.entries, event.entry.id);
      if (index !== ORIGINAL) return moveTo(state, index);
      const entries = [...state.entries, event.entry];
      return { entries, current: entries.length - 1 };
    }
    case "load": {
      // The server's copy wins; results it doesn't list yet (appended
      // locally while the list loaded) stay at the end.
      const listed = new Set(event.entries.map((e) => e.id));
      const entries = [
        ...event.entries,
        ...state.entries.filter((e) => !listed.has(e.id)),
      ];
      // A result already on screen stays selected; otherwise the requested
      // one, if it is in the list.
      const shown = currentEntry(state)?.id ?? event.selectId;
      const index = indexOf(entries, shown);
      return { entries, current: index === -1 ? ORIGINAL : index };
    }
  }
}
