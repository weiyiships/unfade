import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DeleteRestorationButton } from "@/components/delete-restoration-button";
import { DeletionStatusProvider } from "@/components/deletion-status";
import {
  formatRestorationDate,
  RestorationSummary,
} from "@/components/restoration-summary";
import { card, focusRing, primaryButton } from "@/components/ui-classes";
import { getDb } from "@/lib/db/client";
import { listUserRestorations } from "@/lib/db/history";
import { getOwnerFromCookies } from "@/lib/session/request-owner";

export const metadata: Metadata = {
  title: "My photos · Unfade",
  // Private pages: keep them out of search results.
  robots: { index: false, follow: false },
};

/**
 * A logged-in user's past restorations, newest first (FR-6, #16). Visitors
 * have no history, so they and people with no session go to log in.
 */
export default async function MyPhotosPage() {
  const owner = await getOwnerFromCookies(await cookies());
  if (owner?.kind !== "user") redirect("/login");
  const entries = await listUserRestorations(getDb(), owner.userId);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* Focusable, so a delete can move focus here when its entry goes. */}
        <h1
          id="my-photos-heading"
          tabIndex={-1}
          className="text-3xl font-bold tracking-tight focus:outline-none"
        >
          My photos
        </h1>
        {entries.length > 0 && (
          <Link href="/" className={primaryButton}>
            Restore another photo
          </Link>
        )}
      </div>

      {/* Around both branches: deleting the last entry shows the empty
          state, and the announcement must survive that. */}
      <DeletionStatusProvider focusTargetId="my-photos-heading">
        {entries.length === 0 ? (
          <div
            className={`${card} flex flex-col items-center gap-3 border-dashed px-4 py-12 text-center`}
          >
            <p className="text-muted">No restored photos yet.</p>
            <Link href="/" className={primaryButton}>
              Restore a photo
            </Link>
          </div>
        ) : (
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className={`${card} flex flex-col gap-3 overflow-hidden p-3`}
              >
                <Link
                  href={`/restorations/${entry.id}`}
                  className={`hover:bg-surface-muted -m-1 flex flex-col gap-3 rounded-xl p-1 transition-colors ${focusRing}`}
                >
                  {/* A plain img, not next/image: the optimizer would fetch the
                    image server-side without the owner's cookie and get a 404.
                    Full-size image shrunk by CSS, loaded only near the viewport. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/restorations/${entry.id}/image`}
                    // Decorative: the link's text already names the options and date.
                    alt=""
                    loading="lazy"
                    decoding="async"
                    width={entry.width}
                    height={entry.height}
                    className="bg-surface-muted aspect-[4/3] h-auto w-full rounded-lg object-cover"
                  />
                  <RestorationSummary
                    options={entry.options}
                    createdAt={entry.createdAt}
                  />
                </Link>
                {/* Beside the link, not inside it: a button in a link isn't valid HTML. */}
                <DeleteRestorationButton
                  restorationId={entry.id}
                  label={`restored photo from ${formatRestorationDate(entry.createdAt)}`}
                />
              </li>
            ))}
          </ol>
        )}
      </DeletionStatusProvider>
    </main>
  );
}
