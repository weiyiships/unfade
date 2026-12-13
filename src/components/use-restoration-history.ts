"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  canRedo,
  canRestoreOriginal,
  canUndo,
  currentEntry,
  type HistoryEntry,
  type HistoryEvent,
  type HistoryState,
  historyReducer,
  initialHistory,
} from "@/lib/domain/restoration-history";
import { photoRestorationsResponseSchema } from "@/lib/validation/photo-restorations";
import type { RestoreWorkspace } from "./use-restore-workspace";

/** The parts of `useRestoreWorkspace` the history reads and drives. */
export type HistoryWorkspace = Pick<
  RestoreWorkspace,
  "status" | "result" | "appliedOptions" | "showResult"
>;

export type HistoryLoadState = "loading" | "ready" | "error";

export type RestorationHistoryController = {
  loadState: HistoryLoadState;
  /** Succeeded results, oldest first. */
  entries: HistoryEntry[];
  /** Index of the shown entry, or `ORIGINAL` (-1) when only the original shows. */
  currentIndex: number;
  current: HistoryEntry | null;
  /** Navigation waits while a restoration runs. */
  disabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canRestoreOriginal: boolean;
  undo: () => void;
  redo: () => void;
  restoreOriginal: () => void;
  select: (id: string) => void;
};

export const HISTORY_MESSAGES = {
  loadFailed: "We couldn't load earlier results.",
} as const;

/**
 * The photo's result history (#75): loads the saved results once, appends
 * each new result the workspace produces, and shows the selected one through
 * `workspace.showResult`. Navigating never starts a restoration.
 *
 * `initialRestorationId` selects that result once the list loads (the
 * `/restorations/[id]` page), unless a result is already on screen.
 */
export function useRestorationHistory({
  photoId,
  workspace,
  initialRestorationId,
}: {
  photoId: string;
  workspace: HistoryWorkspace;
  initialRestorationId?: string;
}): RestorationHistoryController {
  const { status, result, appliedOptions, showResult } = workspace;
  const [state, setState] = useState<HistoryState>(initialHistory);
  const [loadState, setLoadState] = useState<HistoryLoadState>("loading");
  // The latest state, so an action can show what it selected right away
  // instead of waiting for a render.
  const stateRef = useRef(state);
  const apply = useCallback((event: HistoryEvent) => {
    const before = stateRef.current;
    const next = historyReducer(before, event);
    stateRef.current = next;
    setState(next);
    return { before, next };
  }, []);

  const initialId = useRef(initialRestorationId);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch(`/api/photos/${photoId}/restorations`, {
          cache: "no-store",
        });
        const parsed = photoRestorationsResponseSchema.safeParse(
          response.ok ? await response.json() : null,
        );
        if (!active) return;
        if (!parsed.success) {
          setLoadState("error");
          return;
        }
        const { before, next } = apply({
          type: "load",
          entries: parsed.data.restorations,
          selectId: initialId.current,
        });
        setLoadState("ready");
        const selected = currentEntry(next);
        if (!currentEntry(before) && selected) {
          showResult(
            { id: selected.id, imageUrl: selected.resultImageUrl },
            selected.options,
          );
        }
      } catch {
        if (active) setLoadState("error");
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [photoId, apply, showResult]);

  // A result the workspace shows that history doesn't have yet is a new
  // run: append it. The time is this browser's; the server's copy replaces
  // it on the next load.
  useEffect(() => {
    if (!result) return;
    if (currentEntry(stateRef.current)?.id === result.id) return;
    apply({
      type: "append",
      entry: {
        id: result.id,
        options: appliedOptions,
        createdAt: new Date().toISOString(),
        resultImageUrl: result.imageUrl,
      },
    });
  }, [result, appliedOptions, apply]);

  const disabled = status === "processing";
  const navigate = useCallback(
    (event: HistoryEvent) => {
      if (disabled) return;
      const { before, next } = apply(event);
      if (before === next) return;
      const shown = currentEntry(next);
      showResult(
        shown ? { id: shown.id, imageUrl: shown.resultImageUrl } : null,
        shown?.options ?? null,
      );
    },
    [apply, disabled, showResult],
  );

  return {
    loadState,
    entries: state.entries,
    currentIndex: state.current,
    current: currentEntry(state),
    disabled,
    canUndo: !disabled && canUndo(state),
    canRedo: !disabled && canRedo(state),
    canRestoreOriginal: !disabled && canRestoreOriginal(state),
    undo: useCallback(() => navigate({ type: "undo" }), [navigate]),
    redo: useCallback(() => navigate({ type: "redo" }), [navigate]),
    restoreOriginal: useCallback(
      () => navigate({ type: "restoreOriginal" }),
      [navigate],
    ),
    select: useCallback(
      (id: string) => navigate({ type: "select", id }),
      [navigate],
    ),
  };
}
