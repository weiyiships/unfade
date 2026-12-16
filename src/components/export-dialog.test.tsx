// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { ExportDialog } from "./export-dialog";

const ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";
const SIZE = { width: 1600, height: 1200 };

// The download is a fetch, then a save of the response (#126). By default it
// fails with a 500, which leaves the dialog open for the next request.
let fetchMock: ReturnType<typeof vi.fn>;
let saved: { name: string; href: string }[];

beforeEach(() => {
  fetchMock = vi.fn(async () =>
    Response.json({ error: { code: "x", message: "x" } }, { status: 500 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  saved = [];
  URL.createObjectURL = vi.fn(() => "blob:export-1");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, href: this.href });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

/** Clicks Download and returns the URL the dialog asked the server for. */
async function downloadUrl(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
) {
  const before = fetchMock.mock.calls.length;
  await user.click(
    within(dialog).getByRole("button", { name: /^download (png|jpeg)$/i }),
  );
  await waitFor(() => expect(fetchMock.mock.calls.length).toBe(before + 1));
  await waitFor(() =>
    expect(
      within(dialog).getByRole("button", { name: /download|preparing/i }),
    ).not.toHaveAttribute("aria-busy", "true"),
  );
  const [url] = fetchMock.mock.calls[before];
  return new URL(String(url), "http://localhost");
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

  it("asks the owner-checked download route for the file", async () => {
    const { user, dialog } = await openDialog();

    const button = within(dialog).getByRole("button", {
      name: "Download PNG",
    });
    const url = await downloadUrl(user, dialog);

    expect(url.pathname).toBe(`/api/restorations/${ID}/download`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      format: "png",
      name: "grandma 1952-restored",
    });
    expect(button).toHaveClass("min-h-11");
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
    expect((await downloadUrl(user, dialog)).searchParams.get("format")).toBe(
      "jpeg",
    );
    expect((await downloadUrl(user, dialog)).searchParams.has("quality")).toBe(
      false,
    );

    slider.focus();
    await user.keyboard("{ArrowLeft}{ArrowLeft}");

    expect(slider).toHaveAttribute("aria-valuenow", "93");
    expect((await downloadUrl(user, dialog)).searchParams.get("quality")).toBe(
      "93",
    );

    await user.click(within(dialog).getByRole("radio", { name: "PNG" }));

    expect(within(dialog).queryByRole("slider")).not.toBeInTheDocument();
    expect((await downloadUrl(user, dialog)).searchParams.has("quality")).toBe(
      false,
    );
  });

  it("sends the name the user types and previews the cleaned file name", async () => {
    const { user, dialog } = await openDialog();
    const input = within(dialog).getByLabelText("File name");

    await user.clear(input);
    await user.type(input, "Wedding: 1960.png");

    expect((await downloadUrl(user, dialog)).searchParams.get("name")).toBe(
      "Wedding: 1960.png",
    );
    // The preview uses the server's own cleaning rules.
    expect(dialog).toHaveTextContent("Wedding_ 1960.png");
  });

  it("leaves the name to the server when the field is empty", async () => {
    const { user, dialog } = await openDialog();

    await user.clear(within(dialog).getByLabelText("File name"));

    expect((await downloadUrl(user, dialog)).searchParams.has("name")).toBe(
      false,
    );
    expect(dialog).toHaveTextContent("grandma 1952-restored.png");
  });

  it("starts empty without a default name, and the server names the file", async () => {
    const { user, dialog } = await openDialog({ defaultName: undefined });

    expect(within(dialog).getByLabelText("File name")).toHaveValue("");
    expect((await downloadUrl(user, dialog)).searchParams.has("name")).toBe(
      false,
    );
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
    const { user, dialog } = await openDialog({
      size: { width: 6400, height: 4800 },
    });

    expect(dialog).toHaveTextContent("6400 × 4800 px");
    expect(dialog).toHaveTextContent("30.7 MP");
    expect(
      [...(await downloadUrl(user, dialog)).searchParams.keys()].sort(),
    ).toEqual(["format", "name"]);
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

  describe("saving the file (#126)", () => {
    function pngResponse(disposition: string) {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "content-type": "image/png",
          "content-disposition": disposition,
        },
      });
    }

    it("saves the response under the server's file name and closes", async () => {
      fetchMock.mockResolvedValueOnce(
        pngResponse(
          `attachment; filename="grandma 1952-restored.png"; filename*=UTF-8''grandma%201952-restored.png`,
        ),
      );
      const { user, dialog } = await openDialog();

      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(saved[0].name).toBe("grandma 1952-restored.png");
      expect(saved[0].href).toBe("blob:export-1");
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
      cleanup();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:export-1");
    });

    it("prefers the exact UTF-8 name over the ASCII fallback", async () => {
      fetchMock.mockResolvedValueOnce(
        pngResponse(
          `attachment; filename="caf_-restored.png"; filename*=UTF-8''caf%C3%A9-restored.png`,
        ),
      );
      const { user, dialog } = await openDialog();

      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );

      await waitFor(() => expect(saved[0]?.name).toBe("café-restored.png"));
    });

    it("shows a busy state while the file is prepared and ignores a second click", async () => {
      let answer: (r: Response) => void = () => undefined;
      fetchMock.mockImplementationOnce(
        () => new Promise<Response>((resolve) => (answer = resolve)),
      );
      const { user, dialog } = await openDialog();
      const button = within(dialog).getByRole("button", {
        name: "Download PNG",
      });

      await user.click(button);

      expect(button).toHaveAttribute("aria-busy", "true");
      expect(button).toHaveTextContent(/preparing/i);
      await user.click(button);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      answer(pngResponse(`attachment; filename="a.png"`));
      await waitFor(() => expect(saved).toHaveLength(1));
    });

    it.each([
      [
        "a 404",
        () => Response.json({ error: { code: "not_found" } }, { status: 404 }),
        "This restored photo is no longer available. Reload the page, or restore the photo again.",
      ],
      [
        "a 400 with a message",
        () =>
          Response.json(
            {
              error: {
                code: "invalid_export",
                message:
                  "The file name or JPEG quality isn't valid. Check them and try again.",
              },
            },
            { status: 400 },
          ),
        "The file name or JPEG quality isn't valid. Check them and try again.",
      ],
      [
        "a 500",
        () => Response.json({ error: { code: "x" } }, { status: 500 }),
        "We couldn't prepare your download because of a problem on our side. Please try again.",
      ],
    ])("shows an error in the dialog for %s", async (_label, respond, text) => {
      fetchMock.mockResolvedValueOnce(respond());
      const { user, dialog } = await openDialog();

      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(text);
      expect(saved).toEqual([]);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      ).not.toHaveAttribute("aria-busy", "true");
    });

    it("says offline only when the browser is offline", async () => {
      vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
      fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { user, dialog } = await openDialog();

      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "The download didn't finish. You seem to be offline: check your connection and try again.",
      );
    });

    it("says only that it didn't finish for no response while online", async () => {
      vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
      fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      const { user, dialog } = await openDialog();

      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "The download didn't finish. Please try again.",
      );
      expect(screen.getByRole("alert").textContent).not.toMatch(
        /our side|connection|offline|network|outage/i,
      );
    });

    it("clears the error on a new attempt and when it succeeds", async () => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ error: { code: "x" } }, { status: 500 }),
      );
      const { user, dialog } = await openDialog();
      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );
      expect(await within(dialog).findByRole("alert")).toBeInTheDocument();

      fetchMock.mockResolvedValueOnce(
        pngResponse(`attachment; filename="a.png"`),
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );

      await waitFor(() => expect(saved).toHaveLength(1));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("doesn't save a 200 response that isn't a PNG or JPEG", async () => {
      fetchMock.mockResolvedValueOnce(
        new Response("<html>sign in</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      );
      const { user, dialog } = await openDialog();

      await user.click(
        within(dialog).getByRole("button", { name: "Download PNG" }),
      );

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "We couldn't prepare your download because of a problem on our side. Please try again.",
      );
      expect(saved).toEqual([]);
    });
  });
});
