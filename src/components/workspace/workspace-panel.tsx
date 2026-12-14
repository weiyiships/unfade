"use client";

import { SlidersHorizontalIcon } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetTrigger } from "@/components/ui/sheet";
import { useMediaQuery } from "./use-media-query";

/** Tailwind's `lg`: the panel sits beside the canvas from here up. */
export const LG_QUERY = "(min-width: 64rem)";

type WorkspacePanel = {
  /** Below `lg`, once known: the panel's body lives in a sheet. */
  compact: boolean;
  /** The panel's name, for the toolbar button and the sheet. */
  title: string;
  setTitle: (title: string) => void;
};

const WorkspacePanelContext = createContext<WorkspacePanel | null>(null);

/**
 * Where the workspace's panel goes (#77). On `lg` and up it is an `aside`
 * beside the canvas. Below `lg` its body (the adjustments) opens in a sheet
 * from a toolbar button, and its footer (the primary action and status)
 * stays on the page under the canvas.
 *
 * Until the width is known (server render, hydration) the panel renders as
 * the `aside`, which works at every width.
 *
 * The sheet's Radix root lives here, around the whole shell, so its trigger
 * (in the toolbar) and its content (in the panel) can be anywhere inside.
 */
export function WorkspacePanelProvider({ children }: { children: ReactNode }) {
  const compact = useMediaQuery(LG_QUERY) === false;
  const [title, setTitle] = useState("Adjustments");
  const [open, setOpen] = useState(false);
  // Growing to lg closes the sheet for good: the panel is beside the canvas.
  if (open && !compact) setOpen(false);
  const value = useMemo(() => ({ compact, title, setTitle }), [compact, title]);
  return (
    <WorkspacePanelContext.Provider value={value}>
      <Sheet open={open && compact} onOpenChange={setOpen}>
        {children}
      </Sheet>
    </WorkspacePanelContext.Provider>
  );
}

/**
 * For the panel: whether it is compact, and its title registered for the
 * toolbar button. Outside a provider it is never compact.
 */
export function useWorkspacePanel(title: string): { compact: boolean } {
  const context = useContext(WorkspacePanelContext);
  const setTitle = context?.setTitle;
  useEffect(() => {
    setTitle?.(title);
  }, [setTitle, title]);
  return { compact: context?.compact ?? false };
}

/**
 * The toolbar button that opens the panel's sheet below `lg` ("Adjustments",
 * or the panel's own title). It renders nothing on `lg` and up, or outside a
 * workspace shell.
 */
export function WorkspacePanelTrigger() {
  const context = useContext(WorkspacePanelContext);
  if (!context?.compact) return null;
  return (
    <SheetTrigger asChild>
      <Button variant="outline" className="lg:hidden">
        <SlidersHorizontalIcon aria-hidden="true" />
        {context.title}
      </Button>
    </SheetTrigger>
  );
}
