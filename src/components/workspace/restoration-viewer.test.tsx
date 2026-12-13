// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { RestorationViewer } from "./restoration-viewer";

const PHOTO_ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";
const entry = (id: string, createdAt: string, colorize: boolean) => ({
  id,
  options: { restore: true, faces: false, colorize },
  createdAt,
  resultImageUrl: `/api/restorations/${id}/image`,
});

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () =>
    Response.json({
      restorations: [
        entry("r1", "2026-11-20T12:00:00.000Z", true),
        entry("r2", "2026-11-21T12:00:00.000Z", false),
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  const user = userEvent.setup();
  const utils = render(
    <RestorationViewer
      title="Your restored photo"
      photoId={PHOTO_ID}
      originalSrc={`/api/photos/${PHOTO_ID}/image`}
      restoration={{
        id: "r1",
        imageUrl: "/api/restorations/r1/image",
        options: { restore: true, faces: false, colorize: true },
        createdAt: "2026-11-20T12:00:00.000Z",
      }}
      original={{ width: 800, height: 600 }}
      sizeRules={{ maxInputSide: null, exact: true }}
      panelFooter={<a href={`/photos/${PHOTO_ID}`}>Restore again</a>}
    />,
  );
  return { user, ...utils };
}

const panel = () => screen.getByRole("complementary", { name: "Details" });
const restored = () => screen.queryByRole("img", { name: "Restored photo" });

describe("RestorationViewer (#71)", () => {
  it("shows the page's restoration read-only, with its summary and Export", async () => {
    setup();

    expect(restored()).toHaveAttribute("src", "/api/restorations/r1/image");
    expect(
      within(panel()).getByText("General restoration · Colorization"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: /restore photo|apply changes/i }),
    ).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/photos/${PHOTO_ID}/restorations`,
      expect.anything(),
    );
    // The history loads and marks this result as the shown one.
    const history = await within(panel()).findByRole("region", {
      name: "History",
    });
    expect(
      await within(history).findByRole("button", { name: /^Result 1:/ }),
    ).toHaveAttribute("aria-current", "true");
  });

  it("follows the history: another result, then the original alone", async () => {
    const { user } = setup();
    const history = await within(panel()).findByRole("region", {
      name: "History",
    });

    await user.click(
      await within(history).findByRole("button", { name: /^Result 2:/ }),
    );
    expect(restored()).toHaveAttribute("src", "/api/restorations/r2/image");
    expect(
      within(panel()).getAllByText("General restoration").length,
    ).toBeGreaterThan(0);

    await user.click(
      within(history).getByRole("button", { name: "Restore original" }),
    );
    expect(restored()).not.toBeInTheDocument();
    expect(within(panel()).getByText("Original photo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
  });

  it("moves through the history with the keyboard (#76)", async () => {
    const { user } = setup();
    const history = await within(panel()).findByRole("region", {
      name: "History",
    });
    await within(history).findByRole("button", { name: /^Result 2:/ });

    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect(restored()).toHaveAttribute("src", "/api/restorations/r2/image");

    await user.keyboard("{Control>}z{/Control}");
    expect(restored()).toHaveAttribute("src", "/api/restorations/r1/image");

    await user.keyboard("{Control>}y{/Control}");
    expect(restored()).toHaveAttribute("src", "/api/restorations/r2/image");
  });

  it("lists the keyboard shortcuts from the toolbar (#76)", () => {
    setup();

    expect(
      within(screen.getByRole("toolbar")).getByRole("button", {
        name: "Keyboard shortcuts",
      }),
    ).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = setup();
    await within(panel()).findByRole("button", { name: /^Result 1:/ });

    await expectNoAxeViolations(container);
  });
});
