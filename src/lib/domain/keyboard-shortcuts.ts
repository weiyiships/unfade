/**
 * Keyboard shortcuts for the image workspace (#76): which key does what, and
 * when the workspace must leave a key alone. Pure: the hook that listens for
 * keys describes the event and the page, and runs what this returns.
 */

export type ShortcutAction =
  | "panHold"
  | "zoomIn"
  | "zoomOut"
  | "fit"
  | "actualSize"
  | "undo"
  | "redo"
  | "exitFullscreen";

/** Apple platforms use Cmd for undo and redo; the rest use Ctrl. */
export type ShortcutPlatform = "mac" | "other";

/** The parts of a `KeyboardEvent` the keymap reads. */
export type KeyInput = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  repeat?: boolean;
  /** 229 while an IME is composing, in browsers that lag on `isComposing`. */
  keyCode?: number;
};

/** The focused element, as far as the keymap cares. */
export type ShortcutTarget = {
  tagName: string;
  /** An input's `type`. */
  type?: string;
  isContentEditable?: boolean;
  role?: string | null;
};

export type ShortcutContext = {
  platform: ShortcutPlatform;
  target: ShortcutTarget | null;
  /** A dialog, popover, or menu is open: its own keys win. */
  overlayOpen: boolean;
  fullscreen: boolean;
};

/** Input types that don't take typed text: keys pass through them. */
const NON_TEXT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "reset",
  "submit",
]);

/** Roles whose element handles typed keys (text, arrows, digits) itself. */
const TYPING_ROLES = new Set([
  "combobox",
  "searchbox",
  "slider",
  "spinbutton",
  "textbox",
]);

/** Roles that Space activates, so it must reach them. */
const SPACE_ROLES = new Set([
  "button",
  "checkbox",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "switch",
  "tab",
]);

/**
 * True when keys typed into `target` belong to it: text fields, a select,
 * contenteditable, and the comparison slider's range input (arrows, Home,
 * End, and digits move it).
 */
export function isTypingTarget(target: ShortcutTarget | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  if (target.role && TYPING_ROLES.has(target.role)) return true;
  const tag = target.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    return !NON_TEXT_INPUTS.has((target.type ?? "text").toLowerCase());
  }
  return false;
}

/** True when Space activates `target` (a button, link, checkbox, ...). */
function spaceActivates(target: ShortcutTarget | null): boolean {
  if (!target) return false;
  if (target.role && SPACE_ROLES.has(target.role)) return true;
  const tag = target.tagName.toUpperCase();
  return (
    tag === "BUTTON" || tag === "A" || tag === "SUMMARY" || tag === "INPUT"
  );
}

function isComposing(input: KeyInput): boolean {
  return input.isComposing || input.key === "Process" || input.keyCode === 229;
}

/**
 * The workspace action for a key press, or null to leave the key to the
 * page and the browser.
 *
 * - Space (held): pan. `+`/`=`, `-`: zoom. `0`: fit. `1`: 100%. These take
 *   no Ctrl, Cmd, or Alt, so the browser's own Ctrl/Cmd zoom keeps working.
 * - Cmd+Z / Cmd+Shift+Z on Apple platforms; Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
 *   elsewhere: undo and redo the shown result.
 * - Escape: exit fullscreen, only while fullscreen.
 *
 * Nothing fires while typing in a field or the slider, while a dialog,
 * popover, or menu is open, during IME composition, or when another handler
 * already took the key.
 */
export function shortcutFor(
  input: KeyInput,
  context: ShortcutContext,
): ShortcutAction | null {
  if (input.defaultPrevented || isComposing(input)) return null;
  if (context.overlayOpen || isTypingTarget(context.target)) return null;

  const { key, ctrlKey, metaKey, altKey, shiftKey } = input;
  const mac = context.platform === "mac";
  const mod = mac ? metaKey && !ctrlKey : ctrlKey && !metaKey;

  if (mod && !altKey) {
    const letter = key.toLowerCase();
    if (letter === "z") return shiftKey ? "redo" : "undo";
    if (letter === "y" && !mac && !shiftKey) return "redo";
    return null;
  }
  if (ctrlKey || metaKey || altKey) return null;

  switch (key) {
    case " ":
      if (shiftKey || spaceActivates(context.target)) return null;
      return "panHold";
    case "+":
    case "=":
      return "zoomIn";
    case "-":
      return "zoomOut";
    case "0":
      return "fit";
    case "1":
      return "actualSize";
    case "Escape":
      return context.fullscreen ? "exitFullscreen" : null;
    default:
      return null;
  }
}

/** Reads `navigator.platform` (or `userAgentData.platform`). */
export function platformFrom(platform: string | undefined): ShortcutPlatform {
  return platform && /mac|iphone|ipad|ipod/i.test(platform) ? "mac" : "other";
}

/** A key in a hint: "mod" is Cmd or Ctrl, by platform. */
type HintKey = "mod" | string;

export type ShortcutHint = {
  label: string;
  /** Alternatives, each a key combination. */
  keys: HintKey[][];
  /** Extra alternatives shown only on Windows and Linux. */
  otherKeys?: HintKey[][];
};

/** The shortcut list for the toolbar's "Keyboard shortcuts" popover. */
export const SHORTCUT_HINTS: readonly ShortcutHint[] = [
  { label: "Pan (hold)", keys: [["Space"]] },
  { label: "Zoom in", keys: [["+"], ["="]] },
  { label: "Zoom out", keys: [["-"]] },
  { label: "Fit to view", keys: [["0"]] },
  { label: "Actual size (100%)", keys: [["1"]] },
  { label: "Undo", keys: [["mod", "Z"]] },
  {
    label: "Redo",
    keys: [["mod", "Shift", "Z"]],
    otherKeys: [["mod", "Y"]],
  },
  { label: "Exit fullscreen", keys: [["Esc"]] },
];

/** A hint's key combinations, with Cmd (⌘) or Ctrl filled in. */
export function formatShortcutKeys(
  hint: ShortcutHint,
  platform: ShortcutPlatform,
): string[][] {
  const combos =
    platform === "mac" ? hint.keys : [...hint.keys, ...(hint.otherKeys ?? [])];
  const mod = platform === "mac" ? "⌘" : "Ctrl";
  return combos.map((combo) => combo.map((k) => (k === "mod" ? mod : k)));
}
