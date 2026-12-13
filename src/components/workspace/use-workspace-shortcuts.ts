"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  type ShortcutAction,
  type ShortcutPlatform,
  type ShortcutTarget,
  platformFrom,
  shortcutFor,
} from "@/lib/domain/keyboard-shortcuts";
import type { ImageViewport } from "./use-image-viewport";

/** The parts of the result history (#75) the shortcuts drive. */
export type ShortcutHistory = {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
};

/** Open Radix dialogs, alert dialogs, popovers, and menus. */
const OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
]
  .map((role) => `${role}:not([data-state="closed"])`)
  .join(", ");

function describeTarget(target: EventTarget | null): ShortcutTarget | null {
  if (!(target instanceof HTMLElement)) return null;
  return {
    tagName: target.tagName,
    type: target instanceof HTMLInputElement ? target.type : undefined,
    // jsdom has no isContentEditable; the attribute covers it there.
    isContentEditable:
      target.isContentEditable ||
      target.closest('[contenteditable=""], [contenteditable="true"]') !== null,
    role: target.getAttribute("role"),
  };
}

function readPlatform(): ShortcutPlatform {
  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string };
  };
  return platformFrom(nav.userAgentData?.platform || nav.platform);
}

const noSubscribe = () => () => {};

/** "mac" on Apple platforms; "other" on the server and elsewhere. */
export function useShortcutPlatform(): ShortcutPlatform {
  return useSyncExternalStore(noSubscribe, readPlatform, () => "other");
}

/**
 * The workspace's keyboard shortcuts (#76), mapped by `shortcutFor` to the
 * actions the toolbar already has: zoom, fit, 100%, undo and redo of the
 * shown result, exit fullscreen, and holding Space to pan anywhere on the
 * canvas (`viewport.panOverride`, read by `ImageCanvas`).
 *
 * It listens on `document`, after React's own handlers, so a key that a
 * dialog or menu already handled is left alone.
 */
export function useWorkspaceShortcuts({
  viewport,
  history,
}: {
  viewport: ImageViewport;
  history?: ShortcutHistory;
}) {
  const platform = useShortcutPlatform();
  // The latest values, so the listeners attach once.
  const latest = useRef({ viewport, history, platform });
  useEffect(() => {
    latest.current = { viewport, history, platform };
  });

  const { setPanOverride } = viewport;
  useEffect(() => {
    let panning = false;
    const stopPanning = () => {
      if (!panning) return;
      panning = false;
      setPanOverride(false);
    };

    const run = (action: ShortcutAction) => {
      const { viewport: vp, history: h } = latest.current;
      switch (action) {
        case "panHold":
          if (!panning) {
            panning = true;
            setPanOverride(true);
          }
          return;
        case "zoomIn":
          if (vp.canZoomIn) vp.zoomIn();
          return;
        case "zoomOut":
          if (vp.canZoomOut) vp.zoomOut();
          return;
        case "fit":
          if (vp.ready) vp.fit();
          return;
        case "actualSize":
          if (vp.ready) vp.actualSize();
          return;
        case "undo":
          if (h?.canUndo) h.undo();
          return;
        case "redo":
          if (h?.canRedo) h.redo();
          return;
        case "exitFullscreen":
          // Only ever leave: the browser may have left real fullscreen
          // already, and toggling then would enter it again.
          if (vp.isFallbackFullscreen || document.fullscreenElement) {
            vp.toggleFullscreen();
          }
          return;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const action = shortcutFor(event, {
        platform: latest.current.platform,
        target: describeTarget(event.target),
        overlayOpen: document.querySelector(OVERLAY_SELECTOR) !== null,
        fullscreen: latest.current.viewport.isFullscreen,
      });
      if (!action) return;
      if (action !== "exitFullscreen") event.preventDefault();
      run(action);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === " ") stopPanning();
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", stopPanning);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", stopPanning);
      stopPanning();
    };
  }, [setPanOverride]);
}
