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
import { card, secondaryButton, textLink } from "@/components/ui-classes";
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

const backLinkClass = `${textLink} flex min-h-11 items-center self-start text-sm`;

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
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-8">
      {owner?.kind === "user" && (
        <Link href="/my-photos" className={backLinkClass}>
          Back to My photos
        </Link>
      )}
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">
          Your restored photo
        </h1>
        <RestorationSummary
          options={parseStoredOptionsOrNull(restoration.optionsJson)}
          createdAt={restoration.createdAt}
        />
      </div>
      <div className={`${card} p-3 sm:p-4`}>
        <CompareImages
          originalSrc={`/api/photos/${photo.id}/image`}
          restoredSrc={`/api/restorations/${restoration.id}/image`}
        />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <Link href={`/photos/${photo.id}`} className={secondaryButton}>
          Restore again with different options
        </Link>
        {owner?.kind === "user" && (
          <DeleteRestorationButton
            restorationId={restoration.id}
            label={`restored photo from ${formatRestorationDate(restoration.createdAt)}`}
            redirectTo="/my-photos"
          />
        )}
      </div>
    </main>
  );
}
