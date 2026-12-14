"use client";

import { KeyboardIcon } from "lucide-react";
import { Fragment, useId } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { IconTooltip } from "@/components/ui/tooltip";
import {
  SHORTCUT_HINTS,
  formatShortcutKeys,
} from "@/lib/domain/keyboard-shortcuts";
import { useShortcutPlatform } from "./use-workspace-shortcuts";

function Key({ name }: { name: string }) {
  return (
    // The generated Kbd is muted; full foreground reads better on bg-muted.
    <Kbd className="text-foreground">
      {name === "⌘" ? (
        <abbr title="Command" className="no-underline">
          ⌘
        </abbr>
      ) : (
        name
      )}
    </Kbd>
  );
}

/**
 * The toolbar's "Keyboard shortcuts" button (#76): a popover listing the
 * workspace's shortcuts, with Cmd or Ctrl for this platform. Escape closes
 * it and returns focus to the button.
 */
export function KeyboardShortcutsButton() {
  const platform = useShortcutPlatform();
  const titleId = useId();
  return (
    <Popover>
      <IconTooltip label="Keyboard shortcuts">
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Keyboard shortcuts">
            <KeyboardIcon aria-hidden="true" />
          </Button>
        </PopoverTrigger>
      </IconTooltip>
      <PopoverContent align="end" aria-labelledby={titleId} className="w-64">
        <h2 id={titleId} className="font-medium">
          Keyboard shortcuts
        </h2>
        <ul className="flex flex-col gap-1.5">
          {SHORTCUT_HINTS.map((hint) => (
            <li
              key={hint.label}
              className="flex items-center justify-between gap-3"
            >
              <span>{hint.label}</span>
              <span className="text-muted-foreground flex flex-wrap items-center justify-end gap-1 text-xs">
                {formatShortcutKeys(hint, platform).map((combo, i) => (
                  <Fragment key={combo.join("+")}>
                    {i > 0 && <span>or</span>}
                    <span className="inline-flex items-center gap-0.5">
                      {combo.map((name, j) => (
                        <Fragment key={name}>
                          {j > 0 && <span aria-hidden="true">+</span>}
                          <Key name={name} />
                        </Fragment>
                      ))}
                    </span>
                  </Fragment>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
