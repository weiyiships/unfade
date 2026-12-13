// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { OPTION_DESCRIPTIONS } from "@/lib/domain/restoration-options";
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

function Harness({
  initial = {},
  onChange = () => {},
  disabled,
}: {
  initial?: RestorationOptionsInput;
  onChange?: OnChange;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <RestorationOptionsPicker
      value={value}
      disabled={disabled}
      onChange={(next, parsed) => {
        setValue(next);
        onChange(next, parsed);
      }}
    />
  );
}

const lastCall = (fn: ReturnType<typeof vi.fn<OnChange>>) =>
  fn.mock.calls[fn.mock.calls.length - 1];

describe("RestorationOptionsPicker", () => {
  it("labels every option and describes it in one line", () => {
    render(<Harness />);

    expect(
      screen.getByRole("checkbox", { name: "General restoration" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.restore);
    expect(
      screen.getByRole("checkbox", { name: "Face enhancement" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.faces);
    expect(
      screen.getByRole("checkbox", { name: "Colorization" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.colorize);
    expect(
      screen.getByRole("radiogroup", { name: "Upscaling" }),
    ).toHaveAccessibleDescription(OPTION_DESCRIPTIONS.upscale);
  });

  it("starts with general restoration on and no upscaling", () => {
    render(<Harness />);

    expect(
      screen.getByRole("checkbox", { name: "General restoration" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Face enhancement" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Colorization" }),
    ).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Off" })).toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("combines options and reports them parsed by the shared schema", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness onChange={onChange} />);

    await user.click(
      screen.getByRole("checkbox", { name: "Face enhancement" }),
    );
    await user.click(screen.getByRole("checkbox", { name: "Colorization" }));
    await user.click(screen.getByRole("radio", { name: "4x" }));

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

  it("omits upscale when it is switched back off", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness initial={{ upscale: 2 }} onChange={onChange} />);

    await user.click(screen.getByRole("radio", { name: "Off" }));

    const [next, parsed] = lastCall(onChange);
    expect(next).not.toHaveProperty("upscale");
    expect(parsed).not.toHaveProperty("upscale");
  });

  it("reports null when every option is off, without showing an error yet (#69)", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn<OnChange>();
    render(<Harness onChange={onChange} />);

    await user.click(
      screen.getByRole("checkbox", { name: "General restoration" }),
    );

    expect(lastCall(onChange)[1]).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByRole("group", { name: /restoration options/i }),
    ).not.toHaveAttribute("aria-invalid");

    await user.click(screen.getByRole("radio", { name: "2x" }));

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
    const group = screen.getByRole("group", { name: /restoration options/i });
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

    await user.tab();
    expect(
      screen.getByRole("checkbox", { name: "General restoration" }),
    ).toHaveFocus();
    await user.tab();
    await user.keyboard(" ");
    expect(
      screen.getByRole("checkbox", { name: "Face enhancement" }),
    ).toBeChecked();

    await user.tab();
    await user.tab();
    expect(screen.getByRole("radio", { name: "Off" })).toHaveFocus();
    // Held down, then released, as a real key press is: Radix moves focus on
    // a timer and selects the radio it lands on while the arrow is down.
    await user.keyboard("{ArrowRight>}");
    await user.keyboard("{/ArrowRight}");
    expect(screen.getByRole("radio", { name: "2x" })).toBeChecked();
    expect(lastCall(onChange)[0]).toMatchObject({ faces: true, upscale: 2 });
  });

  it("disables every control while a restoration is running", () => {
    render(<Harness disabled />);
    const group = screen.getByRole("group", { name: /restoration options/i });

    for (const control of [
      ...within(group).getAllByRole("checkbox"),
      ...within(group).getAllByRole("radio"),
    ]) {
      expect(control).toBeDisabled();
    }
  });
});
