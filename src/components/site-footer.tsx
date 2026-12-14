import { SITE_CONTAINER } from "./site-container";

/**
 * The privacy promises from PRD §8 and FR-6, on every page. On `lg` and up
 * it hides while a workspace (#71) fills the viewport, so that page doesn't
 * scroll; below `lg` it follows the workspace as usual.
 */
export function SiteFooter() {
  return (
    <footer className="border-t lg:[body:has([data-slot=workspace-shell])_&]:hidden">
      <div className={`${SITE_CONTAINER} text-muted-foreground py-6 text-sm`}>
        Your photos are private: only you can see them, and they&apos;re used
        only to restore them. Photos restored without an account are deleted at
        the first daily cleanup after 24 hours.
      </div>
    </footer>
  );
}
