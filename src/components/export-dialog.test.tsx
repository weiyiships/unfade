// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { ExportDialog } from "./export-dialog";

const ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";
const SIZE = { width: 1600, height: 1200 };

beforeAll(() => {
  // Radix Slider measures its thumb; jsdom has no ResizeObserver.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

async function openDialog(
  props: Partial<Parameters<typeof ExportDialog>[0]> = {},
) {
  const user = userEvent.setup();
  render(
    <ExportDialog
      restorationId={ID}
      size={SIZE}
      defaultName="grandma 1952.jpg"
      {...props}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Export" }));
  const dialog = screen.getByRole("dialog", { name: "Export photo" });
  return { user, dialog };
}

function downloadHref(dialog: HTMLElement) {
  const link = within(dialog).getByRole("link", { name: /download/i });
  return new URL(link.getAttribute("href") ?? "", "http://localhost");
}

describe("ExportDialog", () => {
  it("disables Export until there is a result", () => {
    render(<ExportDialog restorationId={null} size={null} />);

    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens with the default name, PNG, and the full export size", async () => {
    const { dialog } = await openDialog();

    expect(within(dialog).getByLabelText("File name")).toHaveValue(
      "grandma 1952-restored",
    );
    expect(within(dialog).getByRole("radio", { name: "PNG" })).toBeChecked();
    expect(within(dialog).queryByRole("slider")).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent("1600 × 1200 px");
    expect(dialog).toHaveTextContent("1.9 MP");
    expect(dialog).toHaveTextContent("grandma 1952-restored.png");
  });

  it("links to the owner-checked download route as a plain download", async () => {
    const { dialog } = await openDialog();

    const link = within(dialog).getByRole("link", { name: /download/i });
    const url = downloadHref(dialog);

    expect(url.pathname).toBe(`/api/restorations/${ID}/download`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      format: "png",
      name: "grandma 1952-restored",
    });
    expect(link).toHaveAttribute("download");
    expect(link).toHaveClass("min-h-11");
  });

  it("switches to JPEG, shows the quality slider, and sends a changed quality", async () => {
    const { user, dialog } = await openDialog();

    await user.click(within(dialog).getByRole("radio", { name: "JPEG" }));
    const slider = within(dialog).getByRole("slider", { name: "JPEG quality" });

    expect(slider).toHaveAttribute("aria-valuenow", "95");
    expect(slider).toHaveAttribute("aria-valuemin", "60");
    expect(slider).toHaveAttribute("aria-valuemax", "100");
    expect(dialog).toHaveTextContent("grandma 1952-restored.jpg");
    // The default quality is the server's own, so it isn't sent: a stored
    // JPEG then downloads unchanged.
    expect(downloadHref(dialog).searchParams.get("format")).toBe("jpeg");
    expect(downloadHref(dialog).searchParams.has("quality")).toBe(false);

    slider.focus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");

    expect(slider).toHaveAttribute("aria-valuenow", "93");
    expect(downloadHref(dialog).searchParams.get("quality")).toBe("93");

    await user.click(within(dialog).getByRole("radio", { name: "PNG" }));

    expect(within(dialog).queryByRole("slider")).not.toBeInTheDocument();
    expect(downloadHref(dialog).searchParams.has("quality")).toBe(false);
  });

  it("sends the name the user types and previews the cleaned file name", async () => {
    const { user, dialog } = await openDialog();
    const input = within(dialog).getByLabelText("File name");

    await user.clear(input);
    await user.type(input, "Wedding: 1960.png");

    expect(downloadHref(dialog).searchParams.get("name")).toBe(
      "Wedding: 1960.png",
    );
    // The preview uses the server's own cleaning rules.
    expect(dialog).toHaveTextContent("Wedding_ 1960.png");
  });

  it("leaves the name to the server when the field is empty", async () => {
    const { user, dialog } = await openDialog();

    await user.clear(within(dialog).getByLabelText("File name"));

    expect(downloadHref(dialog).searchParams.has("name")).toBe(false);
    expect(dialog).toHaveTextContent("grandma 1952-restored.png");
  });

  it("starts empty without a default name, and the server names the file", async () => {
    const { dialog } = await openDialog({ defaultName: undefined });

    expect(within(dialog).getByLabelText("File name")).toHaveValue("");
    expect(downloadHref(dialog).searchParams.has("name")).toBe(false);
    expect(dialog).toHaveTextContent(/original photo's name/i);
  });

  it("says the size isn't known yet instead of guessing", async () => {
    const { dialog } = await openDialog({ size: null });

    expect(dialog).not.toHaveTextContent("px");
    expect(dialog).toHaveTextContent(/not measured yet/i);
  });

  it("shows the size it is given, whatever the canvas zoom", async () => {
    // The size comes from the full stored result, so the dialog has no zoom
    // input at all, and the link carries no size either.
    const { dialog } = await openDialog({
      size: { width: 6400, height: 4800 },
    });

    expect(dialog).toHaveTextContent("6400 × 4800 px");
    expect(dialog).toHaveTextContent("30.7 MP");
    expect([...downloadHref(dialog).searchParams.keys()].sort()).toEqual([
      "format",
      "name",
    ]);
  });

  it("closes with Escape and returns focus to Export", async () => {
    const { user } = await openDialog();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toHaveFocus();
  });

  it("has no axe violations, with PNG or JPEG", async () => {
    const { user, dialog } = await openDialog();

    await expectNoAxeViolations(dialog);
    await user.click(within(dialog).getByRole("radio", { name: "JPEG" }));
    await expectNoAxeViolations(dialog);
  });
});
