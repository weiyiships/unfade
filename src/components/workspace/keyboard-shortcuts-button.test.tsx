// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { KeyboardShortcutsButton } from "./keyboard-shortcuts-button";

function setPlatform(platform: string) {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
}

afterEach(() => {
  vi.restoreAllMocks();
});

const button = () => screen.getByRole("button", { name: "Keyboard shortcuts" });

describe("KeyboardShortcutsButton (#76)", () => {
  it("is a 44px button with an accessible name", () => {
    render(<KeyboardShortcutsButton />);

    expect(button()).toHaveClass("min-h-11");
    expect(button()).toHaveClass("min-w-11");
    expect(button()).toHaveAttribute("aria-expanded", "false");
  });

  it("lists the shortcuts with Ctrl outside Apple platforms", async () => {
    setPlatform("Win32");
    const { container } = render(<KeyboardShortcutsButton />);

    await userEvent.click(button());

    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    const list = within(dialog).getByRole("list");
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      "Pan (hold)Space",
      "Zoom in+or=",
      "Zoom out-",
      "Fit to view0",
      "Actual size (100%)1",
      "UndoCtrl+Z",
      "RedoCtrl+Shift+ZorCtrl+Y",
      "Exit fullscreenEsc",
    ]);
    await expectNoAxeViolations(container.ownerDocument.body);
  });

  it("shows Cmd on Apple platforms", async () => {
    setPlatform("MacIntel");
    render(<KeyboardShortcutsButton />);

    await userEvent.click(button());

    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(dialog).getByText("Undo").parentElement).toHaveTextContent(
      "Undo⌘+Z",
    );
    expect(within(dialog).queryByText("Ctrl")).not.toBeInTheDocument();
    const commands = within(dialog).getAllByTitle("Command");
    expect(commands).toHaveLength(2); // undo and redo
    for (const command of commands) expect(command).toHaveTextContent("⌘");
  });

  it("closes on Escape and returns focus to the button", async () => {
    render(<KeyboardShortcutsButton />);

    await userEvent.click(button());
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(button()).toHaveFocus();
  });
});
