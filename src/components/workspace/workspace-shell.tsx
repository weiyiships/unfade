import type { ComponentProps, ReactNode } from "react";
import { SITE_CONTAINER } from "../site-container";
import { WorkspacePanelProvider } from "./workspace-panel";

/**
 * The workspace's height on `lg` and up: the viewport below the site header
 * (`h-14`, 3.5rem, plus its 1px bottom border), so the page itself never
 * scrolls there.
 */
export const WORKSPACE_HEIGHT = "lg:h-[calc(100dvh-3.5rem-1px)]";

/**
 * The photo workspace (#71): a toolbar and the canvas in `main`, and a panel
 * (`AdjustmentsSidebar`) in an `aside` beside it.
 *
 * - `lg` and up: one row the height of the viewport below the header. The
 *   canvas takes all the room the toolbar and the ~20rem panel leave, and
 *   only the panel's body scrolls.
 * - Below `lg`: the panel's footer (the primary action) stacks under a
 *   60dvh canvas, and its body opens in a sheet from the toolbar (#77,
 *   `WorkspacePanelProvider`). The canvas uses `touch-action: none`, so the
 *   footer below it leaves room for a finger to scroll the page.
 *
 * The shell keeps the site's content width (`SITE_CONTAINER`), so its edges
 * line up with the header's logo and last button. The site footer hides
 * itself on `lg` while a shell is on the page (`site-footer.tsx`).
 */
export function WorkspaceShell(props: ComponentProps<typeof WorkspaceLayout>) {
  return (
    <WorkspacePanelProvider>
      <WorkspaceLayout {...props} />
    </WorkspacePanelProvider>
  );
}

function WorkspaceLayout({
  title,
  toolbar,
  panel,
  children,
}: {
  /** The page's h1, for screen readers; the toolbar and panel speak visually. */
  title: string;
  /** Usually a `WorkspaceToolbar`. */
  toolbar: ReactNode;
  /** Usually an `AdjustmentsSidebar`. */
  panel: ReactNode;
  /** The canvas: it fills the area it is given. */
  children: ReactNode;
}) {
  return (
    <div
      data-slot="workspace-shell"
      className={`${SITE_CONTAINER} flex flex-col lg:flex-row lg:overflow-hidden ${WORKSPACE_HEIGHT}`}
    >
      <main className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
        <h1 className="sr-only">{title}</h1>
        {toolbar}
        <div
          data-slot="workspace-canvas"
          className="flex h-[60dvh] min-h-80 flex-col p-2 lg:h-auto lg:min-h-0 lg:flex-1 lg:p-4"
        >
          {children}
        </div>
      </main>
      {panel}
    </div>
  );
}
