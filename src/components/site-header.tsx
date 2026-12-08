import { cookies } from "next/headers";
import Link from "next/link";
import { getOwnerFromCookies } from "@/lib/session/request-owner";
import { LogoutButton } from "./logout-button";

const linkClass =
  "focus-visible:outline-foreground flex min-h-11 items-center rounded-lg px-3 text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";

/** Top bar: log in and sign up for visitors; My photos and log out for account users. */
export async function SiteHeader() {
  const owner = await getOwnerFromCookies(await cookies());
  const loggedIn = owner?.kind === "user";

  return (
    <header className="border-foreground/10 flex items-center justify-between border-b px-4 py-2">
      <Link href="/" className={`${linkClass} text-base font-semibold`}>
        Unfade
      </Link>
      <nav aria-label="Account" className="flex items-center gap-1">
        {loggedIn ? (
          <>
            <Link href="/my-photos" className={linkClass}>
              My photos
            </Link>
            <LogoutButton />
          </>
        ) : (
          <>
            <Link href="/login" className={linkClass}>
              Log in
            </Link>
            <Link href="/signup" className={linkClass}>
              Sign up
            </Link>
          </>
        )}
      </nav>
    </header>
  );
}
