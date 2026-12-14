// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { OPTION_DESCRIPTIONS } from "@/lib/domain/restoration-options";
import type { ImageSize, OutputSizeRules } from "@/lib/domain/image-dimensions";
import {
  NO_OPTIONS_MESSAGE,
  type RestorationOptions,
  type RestorationOptionsInput,
  restorationOptionsSchema,
} from "@/lib/validation/restoration-options";
import { RestorationOptionsPicker } from "./restoration-options-picker";

type OnChange = (
  next: RestorationOptionsInput,
  parsed: RestorationOptions | null,
) => void;

// Radix positions tooltips with ResizeObserver, which jsdom lacks.
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

function Harness({
  initial = {},
  onChange = () => {},
  disabled,
  original,
  sizeRules,
}: {
  initial?: RestorationOptionsInput;
  onChange?: OnChange;
  disabled?: boolean;
  original?: ImageSize;
  sizeRules?: OutputSizeRules;
}) {
  const [value, setValue] = useState(initial);
  return (
    <RestorationOptionsPicker
      value={value}
      disabled={disabled}
      original={original}
      sizeRules={sizeRules}
      onChange={(next, parsed) => {
        setValue(next);
        onChange(next, parsed);
      }}
    />
  );
}

const lastCall = (fn: ReturnType<typeof vi.fn<OnChange>>) =>
  fn.mock.calls[fn.mock.calls.length - 1];

const adjustments = () => screen.getByRole("group", { name: "Adjustments" });
const summary = () => screen.getByTestId("pipeline-summary");

describe("RestorationOptionsPicker (Adjustments, #72)", () => {
  it("has a labelled switch per step and a super resolution control, each described in one line", () => {
    render(<Harness />);

    expect(adjustments()).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Restoration" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.restore);
    expect(
      screen.getByRole("switch", { name: "Face enhancement" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.faces);
    expect(
      screen.getByRole("switch", { name: "Colorization" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.colorize);
    expect(
      screen.getByRole("radiogroup", { name: "Super resolution" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.upscale);
  });

  it("starts with restoration on and no upscaling", () => {
    render(<Harness />);

    expect(screen.getByRole("switch", { name: "Restoration" })).toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Face enhancement" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("switch", { name: "Colorization" }),
    ).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Off" })).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(summary()).toHaveTextContent("Restore");
  });

  it("combines options and reports them parsed by the shared schema", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness onChange={onChange} />);

    await user.click(screen.getByRole("switch", { name: "Face enhancement" }));
    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    await user.click(screen.getByRole("radio", { name: "4×" }));

    const [next, parsed] = lastCall(onChange);
    // `next` is the raw picker value; `parsed` has the schema defaults applied.
    expect(next).toEqual({ faces: true, colorize: true, upscale: 4 });
    expect(parsed).toEqual({
      restore: true,
      faces: true,
      colorize: true,
      upscale: 4,
    });
  });

  it("toggles a step from its row label too", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness onChange={onChange} />);

    await user.click(screen.getByText("Face enhancement"));

    expect(lastCall(onChange)[0]).toEqual({ faces: true });
  });

  it("omits upscale when it is switched back off", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness initial={{ upscale: 2 }} onChange={onChange} />);

    await user.click(screen.getByRole("radio", { name: "Off" }));

    const [next, parsed] = lastCall(onChange);
    expect(next).not.toHaveProperty("upscale");
    expect(parsed).not.toHaveProperty("upscale");
  });

  it("ignores a click on the factor that is already chosen", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness initial={{ upscale: 2 }} onChange={onChange} />);

    await user.click(screen.getByRole("radio", { name: "2×" }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("radio", { name: "2×" })).toBeChecked();
  });

  it("summarizes the active pipeline in the fixed order", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("radio", { name: "2×" }));
    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    await user.click(screen.getByRole("switch", { name: "Face enhancement" }));

    expect(summary()).toHaveTextContent(
      "Restore → Faces → Colorize → Upscale 2×",
    );

    await user.click(screen.getByRole("switch", { name: "Colorization" }));
    expect(summary()).toHaveTextContent("Restore → Faces → Upscale 2×");
  });

  it("says when no step is on", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.click(screen.getByRole("switch", { name: "Restoration" }));

    expect(summary()).toHaveTextContent("No steps selected");
  });

  it("shows the expected output size for the chosen factor", async () => {
    const user = userEvent.setup();
    render(
      <Harness
        original={{ width: 640, height: 480 }}
        sizeRules={{ maxInputSide: null, exact: true }}
      />,
    );
    const output = () => screen.getByTestId("expected-output");

    expect(output()).toHaveTextContent("Expected output 640 × 480 px");
    await user.click(screen.getByRole("radio", { name: "4×" }));
    expect(output()).toHaveTextContent("Expected output 2560 × 1920 px");
  });

  it("applies the provider's input cap and says 'about' when the size isn't exact", () => {
    render(
      <Harness
        initial={{ upscale: 2 }}
        original={{ width: 4000, height: 3000 }}
        sizeRules={{ maxInputSide: 2000, exact: false }}
      />,
    );

    expect(screen.getByTestId("expected-output")).toHaveTextContent(
      "Expected output about 4000 × 3000 px",
    );
  });

  it("shows no output size without the original's size", () => {
    render(<Harness />);
    expect(screen.queryByTestId("expected-output")).not.toBeInTheDocument();
  });

  it("resets the pending settings to the defaults", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(
      <Harness
        initial={{ restore: false, colorize: true, upscale: 4 }}
        onChange={onChange}
      />,
    );
    const reset = screen.getByRole("button", { name: "Reset adjustments" });
    expect(reset).toHaveAccessibleDescription(
      "Back to the defaults: restoration only.",
    );

    await user.click(reset);

    const [next, parsed] = lastCall(onChange);
    expect(next).toEqual({});
    expect(parsed).toEqual(restorationOptionsSchema.parse({}));
    expect(screen.getByRole("switch", { name: "Restoration" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Off" })).toBeChecked();
    expect(summary()).toHaveTextContent("Restore");
  });

  it("disables reset when the settings already are the defaults", () => {
    render(<Harness initial={{ restore: true, faces: false }} />);
    expect(
      screen.getByRole("button", { name: "Reset adjustments" }),
    ).toBeDisabled();
  });

  it("explains each step's place in the pipeline in a tooltip with an accessible name", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const trigger = screen.getByRole("button", {
      name: "More about Face enhancement",
    });
    await user.hover(trigger);

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Runs after Restoration and before Colorization and Super resolution, when they are on.",
    );

    for (const name of [
      "More about Restoration",
      "More about Colorization",
      "More about Super resolution",
    ]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("reports null when every option is off, without showing an error yet (#69)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness onChange={onChange} />);

    await user.click(screen.getByRole("switch", { name: "Restoration" }));

    expect(lastCall(onChange)[1]).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(adjustments()).not.toHaveAttribute("aria-invalid");

    await user.click(screen.getByRole("radio", { name: "2×" }));

    expect(lastCall(onChange)[1]).toEqual({
      restore: false,
      faces: false,
      colorize: false,
      upscale: 2,
    });
  });

  it("shows the error it is given and marks the group invalid", () => {
    render(
      <RestorationOptionsPicker
        value={{ restore: false }}
        error={NO_OPTIONS_MESSAGE}
        onChange={() => {}}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(NO_OPTIONS_MESSAGE);
    const group = adjustments();
    expect(group).toHaveAttribute("aria-invalid", "true");
    expect(group).toHaveAccessibleDescription(NO_OPTIONS_MESSAGE);
  });

  it("every reachable state reports parsed options or null, and shows no error on its own", () => {
    for (const restore of [true, false])
      for (const faces of [true, false])
        for (const colorize of [true, false])
          for (const upscale of [undefined, 2, 4] as const) {
            const value: RestorationOptionsInput =
              upscale === undefined
                ? { restore, faces, colorize }
                : { restore, faces, colorize, upscale };
            const { unmount } = render(
              <RestorationOptionsPicker value={value} onChange={() => {}} />,
            );
            expect(screen.queryByRole("alert")).not.toBeInTheDocument();
            const valid = restorationOptionsSchema.safeParse(value).success;
            expect(valid).toBe(
              restore || faces || colorize || upscale !== undefined,
            );
            unmount();
          }
  });

  it("is operable by keyboard", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness onChange={onChange} />);

    const faces = screen.getByRole("switch", { name: "Face enhancement" });
    faces.focus();
    await user.keyboard(" ");
    expect(faces).toBeChecked();

    screen.getByRole("radio", { name: "Off" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "2×" })).toHaveFocus();
    await user.keyboard(" ");
    expect(screen.getByRole("radio", { name: "2×" })).toBeChecked();
    expect(lastCall(onChange)[0]).toMatchObject({ faces: true, upscale: 2 });
  });

  it("disables every control while a restoration is running", () => {
    render(<Harness disabled initial={{ faces: true }} />);
    const group = adjustments();

    for (const control of [
      ...within(group).getAllByRole("switch"),
      ...within(group).getAllByRole("radio"),
      within(group).getByRole("button", { name: "Reset adjustments" }),
    ]) {
      expect(control).toBeDisabled();
    }
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <Harness
        initial={{ faces: true, upscale: 2 }}
        original={{ width: 640, height: 480 }}
        sizeRules={{ maxInputSide: null, exact: true }}
      />,
    );
    await expectNoAxeViolations(container);
  });
});
