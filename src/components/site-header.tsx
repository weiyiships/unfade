import { ImagesIcon } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SITE_CONTAINER } from "./site-container";
import { getOwnerFromCookies } from "@/lib/session/request-owner";
import { LogoutButton } from "./logout-button";

/**
 * Top bar: the brand and links to the homepage's sections, then log in and
 * sign up for visitors, or My photos and log out for account users.
 */
export async function SiteHeader() {
  const owner = await getOwnerFromCookies(await cookies());
  const loggedIn = owner?.kind === "user";

  return (
    <header className="bg-background/95 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-50 w-full border-b backdrop-blur">
      <div
        className={`${SITE_CONTAINER} flex h-14 items-center justify-between gap-2`}
      >
        <Link
          href="/"
          className="focus-visible:ring-ring/50 flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold outline-none focus-visible:ring-3"
        >
          <span className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-md">
            <ImagesIcon className="size-3.5" aria-hidden="true" />
          </span>
          Unfade
        </Link>
        {/* Room for these only from md; on phones the sections are a scroll away. */}
        <nav
          aria-label="Main"
          className="text-muted-foreground mr-auto ml-4 hidden items-center gap-1 md:flex"
        >
          <Button variant="ghost" asChild>
            <Link href="/#how-it-works">How it works</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/#faq">FAQ</Link>
          </Button>
        </nav>
        <nav aria-label="Account" className="flex items-center gap-1">
          {loggedIn ? (
            <>
              <Button variant="ghost" asChild>
                <Link href="/my-photos">My photos</Link>
              </Button>
              <LogoutButton />
            </>
          ) : (
            <>
              <Button variant="ghost" asChild>
                <Link href="/login">Log in</Link>
              </Button>
              <Button asChild>
                <Link href="/signup">Sign up</Link>
              </Button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
