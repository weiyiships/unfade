// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { DownloadRestoredPhoto } from "./download-restored-photo";

const ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";

let fetchMock: ReturnType<typeof vi.fn>;
let saved: { name: string; href: string }[];

function image(disposition = `attachment; filename="grandma-restored.png"`) {
  return new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: {
      "content-type": "image/png",
      "content-disposition": disposition,
    },
  });
}

beforeEach(() => {
  fetchMock = vi.fn(async () => image());
  vi.stubGlobal("fetch", fetchMock);
  saved = [];
  URL.createObjectURL = vi.fn(() => "blob:dl-1");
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

describe("DownloadRestoredPhoto", () => {
  it.each([
    ["Download PNG", "png"],
    ["Download JPEG", "jpeg"],
  ])("fetches %s from the owner-checked route", async (name, format) => {
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);

    const button = screen.getByRole("button", { name });
    expect(button).toHaveClass("min-h-11");
    await user.click(button);

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/restorations/${ID}/download?format=${format}`,
    );
  });

  it("saves the file under the name the server chose and frees the object URL", async () => {
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);

    await user.click(screen.getByRole("button", { name: "Download PNG" }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      name: "grandma-restored.png",
      href: "blob:dl-1",
    });
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    cleanup();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:dl-1");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("groups the buttons under a label", () => {
    render(<DownloadRestoredPhoto restorationId={ID} />);

    expect(
      screen.getByRole("group", { name: "Download restored photo" }),
    ).toBeInTheDocument();
  });

  it("is busy while downloading and ignores a second click", async () => {
    let answer: (r: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => (answer = resolve)),
    );
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);
    const button = screen.getByRole("button", { name: "Download PNG" });

    await user.click(button);

    expect(button).toHaveAttribute("aria-busy", "true");
    await user.click(screen.getByRole("button", { name: "Download JPEG" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The spinner stays on the download that is running.
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByRole("button", { name: "Download JPEG" }),
    ).not.toHaveAttribute("aria-busy", "true");
    answer(image());
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(button).not.toHaveAttribute("aria-busy", "true");
  });

  it.each([
    [
      "a 404",
      () => Response.json({ error: { code: "not_found" } }, { status: 404 }),
      "This restored photo is no longer available. Reload the page, or restore the photo again.",
    ],
    [
      "a 400",
      () =>
        Response.json(
          {
            error: {
              code: "invalid_format",
              message:
                "That download format isn't available. Choose PNG or JPEG.",
            },
          },
          { status: 400 },
        ),
      "That download format isn't available. Choose PNG or JPEG.",
    ],
    [
      "a 500",
      () => new Response("oops", { status: 500 }),
      "We couldn't prepare your download because of a problem on our side. Please try again.",
    ],
  ])("shows an alert for %s and saves nothing", async (_l, respond, text) => {
    fetchMock.mockResolvedValueOnce(respond());
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);

    await user.click(screen.getByRole("button", { name: "Download PNG" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(saved).toEqual([]);
  });

  it("says offline only when the browser is offline", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);

    await user.click(screen.getByRole("button", { name: "Download PNG" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/offline/i);
  });

  it("doesn't blame the connection for no response while online", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);

    await user.click(screen.getByRole("button", { name: "Download PNG" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "The download didn't finish. Please try again.",
    );
    expect(alert.textContent).not.toMatch(
      /our side|connection|offline|network|outage/i,
    );
  });

  it("clears the error when the next attempt works", async () => {
    fetchMock.mockResolvedValueOnce(new Response("oops", { status: 500 }));
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);
    await user.click(screen.getByRole("button", { name: "Download PNG" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Download PNG" }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("has no axe violations, idle or with an error", async () => {
    fetchMock.mockResolvedValueOnce(new Response("oops", { status: 500 }));
    const user = userEvent.setup();
    const { container } = render(<DownloadRestoredPhoto restorationId={ID} />);
    await expectNoAxeViolations(container);

    await user.click(screen.getByRole("button", { name: "Download PNG" }));
    await screen.findByRole("alert");

    await expectNoAxeViolations(container);
  });

  it("doesn't save a 200 response that isn't a PNG or JPEG", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<html>sign in</html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);

    await user.click(screen.getByRole("button", { name: "Download PNG" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "We couldn't prepare your download because of a problem on our side. Please try again.",
    );
    expect(saved).toEqual([]);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("frees a saved object URL when it unmounts", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<DownloadRestoredPhoto restorationId={ID} />);
    await user.click(screen.getByRole("button", { name: "Download PNG" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    unmount();

    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:dl-1");
  });

  it("frees the previous object URL when the next download is saved", async () => {
    vi.mocked(URL.createObjectURL)
      .mockReturnValueOnce("blob:dl-1")
      .mockReturnValueOnce("blob:dl-2");
    const user = userEvent.setup();
    render(<DownloadRestoredPhoto restorationId={ID} />);

    await user.click(screen.getByRole("button", { name: "Download PNG" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Download PNG" }));
    await waitFor(() => expect(saved).toHaveLength(2));

    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:dl-1");
  });

  it("frees the object URL after 60 seconds even if the page stays open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<DownloadRestoredPhoto restorationId={ID} />);
      await user.click(screen.getByRole("button", { name: "Download PNG" }));
      await waitFor(() => expect(saved).toHaveLength(1));
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();

      vi.advanceTimersByTime(60_000);

      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:dl-1");
    } finally {
      vi.useRealTimers();
    }
  });
});
