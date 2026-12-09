/** The privacy promises from PRD §8 and FR-6, on every page. */
export function SiteFooter() {
  return (
    <footer className="border-border text-muted border-t">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-4 py-6 text-sm sm:px-8">
        <p>
          Your photos are private: only you can see them, and they&apos;re used
          only to restore them. Photos restored without an account are deleted
          at the first daily cleanup after 24 hours.
        </p>
      </div>
    </footer>
  );
}
