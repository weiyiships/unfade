import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { CompareImages } from "@/components/compare-images";
import { DeleteRestorationButton } from "@/components/delete-restoration-button";
import {
  formatRestorationDate,
  RestorationSummary,
} from "@/components/restoration-summary";
import { getDb } from "@/lib/db/client";
import { findOwnedRestoration } from "@/lib/db/ownership";
import { parseStoredOptionsOrNull } from "@/lib/db/restorations";
import { getOwnerFromCookies } from "@/lib/session/request-owner";

export const metadata: Metadata = {
  title: "Your restored photo · Unfade",
  // Private pages: keep them out of search results.
  robots: { index: false, follow: false },
};

const uuid = z.uuid();

const linkClass =
  "focus-visible:outline-foreground flex min-h-11 items-center self-start rounded-lg font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * One past restoration, compared with its original (FR-6, #16). It only
 * reads the stored result: nothing is restored again. A job that hasn't
 * succeeded goes to its photo page, which follows progress and retries.
 * Someone else's restoration is the same 404 as a missing one.
 */
export default async function RestorationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const owner = await getOwnerFromCookies(await cookies());
  const found = owner ? await findOwnedRestoration(getDb(), id, owner) : null;
  if (!found) notFound();
  const { restoration, photo } = found;
  if (restoration.status !== "succeeded") redirect(`/photos/${photo.id}`);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4 sm:p-8">
      {owner?.kind === "user" && (
        <Link href="/my-photos" className={linkClass}>
          Back to My photos
        </Link>
      )}
      <h1 className="text-2xl font-semibold">Your restored photo</h1>
      <RestorationSummary
        options={parseStoredOptionsOrNull(restoration.optionsJson)}
        createdAt={restoration.createdAt}
      />
      <CompareImages
        originalSrc={`/api/photos/${photo.id}/image`}
        restoredSrc={`/api/restorations/${restoration.id}/image`}
      />
      <Link href={`/photos/${photo.id}`} className={linkClass}>
        Restore again with different options
      </Link>
      {owner?.kind === "user" && (
        <DeleteRestorationButton
          restorationId={restoration.id}
          label={`restored photo from ${formatRestorationDate(restoration.createdAt)}`}
          redirectTo="/my-photos"
        />
      )}
    </main>
  );
}
