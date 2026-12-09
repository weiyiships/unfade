import { cookies } from "next/headers";
import Link from "next/link";
import { getOwnerFromCookies } from "@/lib/session/request-owner";
import { BrandMark } from "./brand-mark";
import { LogoutButton } from "./logout-button";
import { focusRing, primaryButton } from "./ui-classes";

const linkClass = `text-muted hover:text-foreground flex min-h-11 items-center rounded-full px-3 text-sm font-medium transition-colors ${focusRing}`;

/** Top bar: log in and sign up for visitors; My photos and log out for account users. */
export async function SiteHeader() {
  const owner = await getOwnerFromCookies(await cookies());
  const loggedIn = owner?.kind === "user";

  return (
    <header className="border-border bg-background/80 sticky top-0 z-20 border-b backdrop-blur">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-2 sm:px-8">
        <Link
          href="/"
          className={`flex min-h-11 items-center gap-2 rounded-full pr-2 text-base font-bold tracking-tight ${focusRing}`}
        >
          <BrandMark />
          Unfade
        </Link>
        <nav aria-label="Account" className="flex items-center gap-1">
          {loggedIn ? (
            <>
              <Link href="/my-photos" className={linkClass}>
                My photos
              </Link>
              <LogoutButton className={linkClass} />
            </>
          ) : (
            <>
              <Link href="/login" className={linkClass}>
                Log in
              </Link>
              <Link href="/signup" className={`${primaryButton} px-4`}>
                Sign up
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
