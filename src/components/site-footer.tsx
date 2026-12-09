/** The privacy promises from PRD §8 and FR-6, on every page. */
export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="text-muted-foreground mx-auto w-full max-w-5xl px-4 py-6 text-sm">
        Your photos are private: only you can see them, and they&apos;re used
        only to restore them. Photos restored without an account are deleted at
        the first daily cleanup after 24 hours.
      </div>
    </footer>
  );
}
