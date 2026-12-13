// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { HomeFaq } from "./home-faq";
import { HowItWorks } from "./how-it-works";
import { TrustRow } from "./trust-row";

describe("TrustRow", () => {
  it("names privacy, AI restoration, and no account", () => {
    render(<TrustRow />);
    const list = screen.getByRole("list", { name: "Why Unfade" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    ["Private by default", "AI restoration", "No account needed"].forEach(
      (title, i) => {
        const item = items[i];
        if (!item) throw new Error(`no item ${i}`);
        expect(within(item).getByText(title)).toBeInTheDocument();
      },
    );
  });
});

describe("HowItWorks", () => {
  it("lists the three steps in order, as an anchor target", () => {
    const { container } = render(<HowItWorks />);
    expect(container.querySelector("#how-it-works")).not.toBeNull();
    expect(
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent),
    ).toEqual([
      "Upload a photo",
      "Choose restoration",
      "Download your restored photo",
    ]);
  });
});

describe("HomeFaq", () => {
  it("opens one answer at a time", async () => {
    const user = userEvent.setup();
    const { container } = render(<HomeFaq />);
    expect(container.querySelector("#faq")).not.toBeNull();

    const account = screen.getByRole("button", {
      name: "Do I need an account?",
    });
    const kept = screen.getByRole("button", {
      name: "How long are my photos kept?",
    });
    expect(account).toHaveAttribute("aria-expanded", "false");

    await user.click(account);
    expect(account).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText(/upload, restore, and download without one/),
    ).toBeVisible();

    await user.click(kept);
    expect(kept).toHaveAttribute("aria-expanded", "true");
    expect(account).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByText(/first daily cleanup after 24 hours/),
    ).toBeVisible();
  });
});

describe("home sections", () => {
  it("have no axe violations", async () => {
    const { container } = render(
      <main>
        <TrustRow />
        <HowItWorks />
        <HomeFaq />
      </main>,
    );
    await expectNoAxeViolations(container);
  });
});
