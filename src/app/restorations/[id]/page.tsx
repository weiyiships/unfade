import { ArrowLeftIcon, RotateCcwIcon } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      {owner?.kind === "user" && (
        <Button variant="ghost" asChild className="-ml-2.5 self-start">
          <Link href="/my-photos">
            <ArrowLeftIcon aria-hidden="true" />
            Back to My photos
          </Link>
        </Button>
      )}
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Your restored photo
        </h1>
        <RestorationSummary
          options={parseStoredOptionsOrNull(restoration.optionsJson)}
          createdAt={restoration.createdAt}
        />
      </div>
      <Card>
        <CardContent>
          <CompareImages
            className="h-[min(70svh,40rem)]"
            originalSrc={`/api/photos/${photo.id}/image`}
            restoredSrc={`/api/restorations/${restoration.id}/image`}
          />
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-start gap-2">
        <Button variant="outline" asChild>
          <Link href={`/photos/${photo.id}`}>
            <RotateCcwIcon aria-hidden="true" />
            Restore again with different options
          </Link>
        </Button>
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
