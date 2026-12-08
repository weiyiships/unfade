// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { DeleteRestorationButton } from "./delete-restoration-button";
import { DeletionStatusProvider } from "./deletion-status";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push }),
}));

const ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";
const LABEL = "restored photo from Nov 20, 2026";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
  push.mockClear();
});

function renderButton(redirectTo?: string) {
  return render(
    <DeleteRestorationButton
      restorationId={ID}
      label={LABEL}
      redirectTo={redirectTo}
    />,
  );
}

const startButton = () =>
  screen.getByRole("button", { name: `Delete ${LABEL}` });
const confirmButton = () => screen.getByRole("button", { name: "Yes, delete" });
const cancelButton = () => screen.getByRole("button", { name: "Cancel" });

describe("DeleteRestorationButton", () => {
  it("asks to confirm first and sends nothing on the first press", async () => {
    const user = userEvent.setup();
    renderButton();

    await user.click(startButton());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Delete this restored photo\?/)).toBeVisible();
    expect(cancelButton()).toHaveFocus();
  });

  it("goes back without a request on Cancel, returning focus", async () => {
    const user = userEvent.setup();
    renderButton();

    await user.click(startButton());
    await user.click(cancelButton());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Yes, delete" })).toBeNull();
    expect(startButton()).toHaveFocus();
  });

  it("sends DELETE on confirm and refreshes the page by default", async () => {
    const user = userEvent.setup();
    renderButton();

    await user.click(startButton());
    await user.click(confirmButton());

    expect(fetchMock).toHaveBeenCalledWith(`/api/restorations/${ID}`, {
      method: "DELETE",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("moves focus to the page heading and announces the delete, so focus isn't lost with the entry", async () => {
    const user = userEvent.setup();
    render(
      <DeletionStatusProvider focusTargetId="page-heading">
        <h1 id="page-heading" tabIndex={-1}>
          My photos
        </h1>
        <DeleteRestorationButton restorationId={ID} label={LABEL} />
      </DeletionStatusProvider>,
    );

    await user.click(startButton());
    await user.click(confirmButton());

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("heading", { name: "My photos" })).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent("Photo deleted.");
  });

  it("announces nothing before a delete finishes, or when it fails", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    const user = userEvent.setup();
    render(
      <DeletionStatusProvider focusTargetId="page-heading">
        <h1 id="page-heading" tabIndex={-1}>
          My photos
        </h1>
        <DeleteRestorationButton restorationId={ID} label={LABEL} />
      </DeletionStatusProvider>,
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    await user.click(startButton());
    await user.click(confirmButton());

    await screen.findByRole("alert");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("goes to redirectTo instead of refreshing when given", async () => {
    const user = userEvent.setup();
    renderButton("/my-photos");

    await user.click(startButton());
    await user.click(confirmButton());

    await waitFor(() => expect(push).toHaveBeenCalledWith("/my-photos"));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("treats 404 as already deleted", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: "not_found" } }, { status: 404 }),
    );
    const user = userEvent.setup();
    renderButton();

    await user.click(startButton());
    await user.click(confirmButton());

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    ["a server error", async () => new Response(null, { status: 500 })],
    [
      "a network failure",
      async (): Promise<Response> => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("shows an error after %s and lets the user try again", async (_, impl) => {
    fetchMock.mockImplementationOnce(impl);
    const user = userEvent.setup();
    renderButton();

    await user.click(startButton());
    await user.click(confirmButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't delete this photo. Try again.",
    );
    expect(refresh).not.toHaveBeenCalled();

    await user.click(confirmButton());

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("can't send twice while a delete is running", async () => {
    let finish: (r: Response) => void = () => {};
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => (finish = resolve)),
    );
    const user = userEvent.setup();
    renderButton();

    await user.click(startButton());
    await user.click(confirmButton());

    const deleting = screen.getByRole("button", { name: "Deleting…" });
    expect(deleting).toBeDisabled();
    expect(cancelButton()).toBeDisabled();
    await user.click(deleting);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    finish(new Response(null, { status: 204 }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it("keeps every button at least 44px tall", async () => {
    const user = userEvent.setup();
    renderButton();
    expect(startButton()).toHaveClass("min-h-11");
    // Not stretched to the width of its flex-column parent.
    expect(startButton()).toHaveClass("self-start");

    await user.click(startButton());

    expect(confirmButton()).toHaveClass("min-h-11");
    expect(screen.getByRole("group")).toHaveClass("self-start");
    expect(cancelButton()).toHaveClass("min-h-11");
  });

  it("has no axe violations before and while confirming", async () => {
    const user = userEvent.setup();
    const { container } = renderButton();
    await expectNoAxeViolations(container);

    await user.click(startButton());

    await expectNoAxeViolations(container);
  });
});
