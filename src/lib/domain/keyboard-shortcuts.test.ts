import { describe, expect, it } from "vitest";
import {
  type KeyInput,
  type ShortcutContext,
  type ShortcutTarget,
  SHORTCUT_HINTS,
  formatShortcutKeys,
  isTypingTarget,
  platformFrom,
  shortcutFor,
} from "./keyboard-shortcuts";

function key(key: string, extra: Partial<KeyInput> = {}): KeyInput {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    defaultPrevented: false,
    ...extra,
  };
}

const BODY: ShortcutTarget = { tagName: "BODY" };

function context(extra: Partial<ShortcutContext> = {}): ShortcutContext {
  return {
    platform: "other",
    target: BODY,
    overlayOpen: false,
    fullscreen: false,
    ...extra,
  };
}

describe("shortcutFor: zoom (#76)", () => {
  it.each([
    ["+", "zoomIn"],
    ["=", "zoomIn"],
    ["-", "zoomOut"],
    ["0", "fit"],
    ["1", "actualSize"],
  ] as const)("maps %s to %s", (pressed, action) => {
    expect(shortcutFor(key(pressed), context())).toBe(action);
  });

  it("accepts Shift, which some layouts need to type +", () => {
    expect(shortcutFor(key("+", { shiftKey: true }), context())).toBe("zoomIn");
  });

  it("keeps repeating while the key is held", () => {
    expect(shortcutFor(key("+", { repeat: true }), context())).toBe("zoomIn");
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])(
    "leaves the browser's own zoom alone (%o)",
    (mods) => {
      for (const pressed of ["+", "=", "-", "0", "1"]) {
        expect(shortcutFor(key(pressed, mods), context())).toBeNull();
      }
    },
  );

  it("ignores other digits and letters", () => {
    expect(shortcutFor(key("2"), context())).toBeNull();
    expect(shortcutFor(key("z"), context())).toBeNull();
    expect(shortcutFor(key("a"), context())).toBeNull();
  });
});

describe("shortcutFor: undo and redo (#76)", () => {
  it("uses Ctrl on Windows and Linux", () => {
    const ctx = context({ platform: "other" });
    expect(shortcutFor(key("z", { ctrlKey: true }), ctx)).toBe("undo");
    expect(shortcutFor(key("Z", { ctrlKey: true, shiftKey: true }), ctx)).toBe(
      "redo",
    );
    expect(shortcutFor(key("y", { ctrlKey: true }), ctx)).toBe("redo");
    // Cmd is not the modifier there.
    expect(shortcutFor(key("z", { metaKey: true }), ctx)).toBeNull();
  });

  it("uses Cmd on Apple platforms, without Ctrl+Y", () => {
    const ctx = context({ platform: "mac" });
    expect(shortcutFor(key("z", { metaKey: true }), ctx)).toBe("undo");
    expect(shortcutFor(key("z", { metaKey: true, shiftKey: true }), ctx)).toBe(
      "redo",
    );
    expect(shortcutFor(key("z", { ctrlKey: true }), ctx)).toBeNull();
    expect(shortcutFor(key("y", { metaKey: true }), ctx)).toBeNull();
    expect(shortcutFor(key("y", { ctrlKey: true }), ctx)).toBeNull();
  });

  it("leaves other modifier combinations to the browser", () => {
    const ctx = context();
    expect(
      shortcutFor(key("z", { ctrlKey: true, altKey: true }), ctx),
    ).toBeNull();
    expect(
      shortcutFor(key("z", { ctrlKey: true, metaKey: true }), ctx),
    ).toBeNull();
    expect(
      shortcutFor(key("y", { ctrlKey: true, shiftKey: true }), ctx),
    ).toBeNull();
    expect(shortcutFor(key("z"), ctx)).toBeNull();
  });
});

describe("shortcutFor: Space and Escape (#76)", () => {
  it("holds Space for the pan tool, repeats included", () => {
    expect(shortcutFor(key(" "), context())).toBe("panHold");
    expect(shortcutFor(key(" ", { repeat: true }), context())).toBe("panHold");
  });

  it("leaves Space with a modifier alone", () => {
    expect(shortcutFor(key(" ", { ctrlKey: true }), context())).toBeNull();
    expect(shortcutFor(key(" ", { shiftKey: true }), context())).toBeNull();
  });

  it("leaves Space to buttons, links, and other controls it activates", () => {
    for (const target of [
      { tagName: "BUTTON" },
      { tagName: "A" },
      { tagName: "SUMMARY" },
      { tagName: "INPUT", type: "checkbox" },
      { tagName: "INPUT", type: "radio" },
      { tagName: "DIV", role: "button" },
      { tagName: "DIV", role: "radio" },
      { tagName: "DIV", role: "menuitem" },
      { tagName: "DIV", role: "switch" },
    ]) {
      expect(shortcutFor(key(" "), context({ target }))).toBeNull();
    }
    // Other shortcuts still work from a focused button.
    expect(
      shortcutFor(key("+"), context({ target: { tagName: "BUTTON" } })),
    ).toBe("zoomIn");
  });

  it("exits fullscreen on Escape, and only in fullscreen", () => {
    expect(shortcutFor(key("Escape"), context({ fullscreen: true }))).toBe(
      "exitFullscreen",
    );
    expect(shortcutFor(key("Escape"), context())).toBeNull();
  });
});

describe("shortcutFor: suppression (#76)", () => {
  const presses: KeyInput[] = [
    key("+"),
    key("0"),
    key(" "),
    key("z", { ctrlKey: true }),
    key("Escape"),
  ];

  it.each<[string, ShortcutTarget]>([
    ["a text input", { tagName: "INPUT", type: "text" }],
    ["an input with no type", { tagName: "INPUT" }],
    ["a number input", { tagName: "INPUT", type: "number" }],
    ["a range input (the slider)", { tagName: "INPUT", type: "range" }],
    ["a textarea", { tagName: "TEXTAREA" }],
    ["a select", { tagName: "SELECT" }],
    ["contenteditable", { tagName: "DIV", isContentEditable: true }],
    ["a role=slider", { tagName: "SPAN", role: "slider" }],
    ["a role=textbox", { tagName: "DIV", role: "textbox" }],
  ])("ignores keys typed in %s", (_, target) => {
    for (const press of presses) {
      expect(
        shortcutFor(press, context({ target, fullscreen: true })),
      ).toBeNull();
    }
  });

  it("ignores keys while a dialog, popover, or menu is open", () => {
    for (const press of presses) {
      expect(
        shortcutFor(press, context({ overlayOpen: true, fullscreen: true })),
      ).toBeNull();
    }
  });

  it("ignores keys during IME composition", () => {
    expect(shortcutFor(key("1", { isComposing: true }), context())).toBeNull();
    expect(shortcutFor(key("Process"), context())).toBeNull();
    expect(shortcutFor(key("0", { keyCode: 229 }), context())).toBeNull();
  });

  it("ignores keys something else already handled", () => {
    expect(
      shortcutFor(key("+", { defaultPrevented: true }), context()),
    ).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("treats buttons and checkboxes as not for typing", () => {
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTypingTarget({ tagName: "INPUT", type: "radio" })).toBe(false);
    expect(isTypingTarget(BODY)).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });

  it("matches input types case-insensitively", () => {
    expect(isTypingTarget({ tagName: "input", type: "RANGE" })).toBe(true);
  });
});

describe("platformFrom", () => {
  it.each([
    ["MacIntel", "mac"],
    ["macOS", "mac"],
    ["iPhone", "mac"],
    ["iPad", "mac"],
    ["Win32", "other"],
    ["Windows", "other"],
    ["Linux x86_64", "other"],
    ["", "other"],
    [undefined, "other"],
  ] as const)("%s is %s", (platform, expected) => {
    expect(platformFrom(platform)).toBe(expected);
  });
});

describe("shortcut hints", () => {
  it("lists every shortcut once", () => {
    expect(SHORTCUT_HINTS.map((hint) => hint.label)).toEqual([
      "Pan (hold)",
      "Zoom in",
      "Zoom out",
      "Fit to view",
      "Actual size (100%)",
      "Undo",
      "Redo",
      "Exit fullscreen",
    ]);
  });

  it("shows Cmd on Apple platforms and Ctrl elsewhere", () => {
    const undo = SHORTCUT_HINTS.find((hint) => hint.label === "Undo");
    const redo = SHORTCUT_HINTS.find((hint) => hint.label === "Redo");
    expect(undo && formatShortcutKeys(undo, "mac")).toEqual([["⌘", "Z"]]);
    expect(undo && formatShortcutKeys(undo, "other")).toEqual([["Ctrl", "Z"]]);
    expect(redo && formatShortcutKeys(redo, "mac")).toEqual([
      ["⌘", "Shift", "Z"],
    ]);
    expect(redo && formatShortcutKeys(redo, "other")).toEqual([
      ["Ctrl", "Shift", "Z"],
      ["Ctrl", "Y"],
    ]);
  });

  it("shows the same keys on every platform for the others", () => {
    const zoomIn = SHORTCUT_HINTS.find((hint) => hint.label === "Zoom in");
    expect(zoomIn && formatShortcutKeys(zoomIn, "mac")).toEqual([["+"], ["="]]);
    expect(zoomIn && formatShortcutKeys(zoomIn, "other")).toEqual([
      ["+"],
      ["="],
    ]);
  });
});
