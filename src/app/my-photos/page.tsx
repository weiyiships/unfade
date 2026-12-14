import { ImageIcon, PlusIcon } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          {/* Focusable, so a delete can move focus here when its entry goes. */}
          <h1
            id="my-photos-heading"
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight focus:outline-none"
          >
            My photos
          </h1>
          <p className="text-muted-foreground text-sm">
            Your past restorations, newest first.
          </p>
        </div>
        {entries.length > 0 && (
          <Button asChild>
            <Link href="/">
              <PlusIcon aria-hidden="true" />
              Restore a photo
            </Link>
          </Button>
        )}
      </div>

      {/* Around both branches: deleting the last entry shows the empty
          state, and the announcement must survive that. */}
      <DeletionStatusProvider focusTargetId="my-photos-heading">
        {entries.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ImageIcon aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No restored photos yet.</EmptyTitle>
              <EmptyDescription>
                Photos you restore while logged in are kept here.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild>
                <Link href="/">Restore a photo</Link>
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Card className="h-full pt-0">
                  <Link
                    href={`/restorations/${entry.id}`}
                    className="group/entry focus-visible:ring-ring/50 flex flex-col gap-4 outline-none focus-visible:ring-3"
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
                      className="bg-muted aspect-[4/3] h-auto w-full border-b object-cover transition-opacity group-hover/entry:opacity-90"
                    />
                    <CardContent>
                      <RestorationSummary
                        options={entry.options}
                        createdAt={entry.createdAt}
                      />
                    </CardContent>
                  </Link>
                  {/* Beside the link, not inside it: a button in a link isn't valid HTML. */}
                  <CardFooter className="mt-auto">
                    <DeleteRestorationButton
                      restorationId={entry.id}
                      label={`restored photo from ${formatRestorationDate(entry.createdAt)}`}
                    />
                  </CardFooter>
                </Card>
              </li>
            ))}
          </ol>
        )}
      </DeletionStatusProvider>
    </main>
  );
}
