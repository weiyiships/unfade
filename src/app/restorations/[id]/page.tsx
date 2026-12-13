import { ArrowLeftIcon, RotateCcwIcon } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { DeleteRestorationButton } from "@/components/delete-restoration-button";
import { formatRestorationDate } from "@/components/restoration-summary";
import { Button } from "@/components/ui/button";
import { RestorationViewer } from "@/components/workspace/restoration-viewer";
import { getDb } from "@/lib/db/client";
import { findOwnedRestoration } from "@/lib/db/ownership";
import { parseStoredOptionsOrNull } from "@/lib/db/restorations";
import { configuredOutputSizeRules } from "@/lib/restoration/output-size";
import { getOwnerFromCookies } from "@/lib/session/request-owner";

export const metadata: Metadata = {
  title: "Your restored photo · Unfade",
  // Private pages: keep them out of search results.
  robots: { index: false, follow: false },
};

const uuid = z.uuid();

/**
 * One past restoration, compared with its original (FR-6, #16), in the
 * read-only workspace (#71). It only reads the stored result: nothing is
 * restored again. A job that hasn't succeeded goes to its photo page, which
 * follows progress and retries. Someone else's restoration is the same 404
 * as a missing one.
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
  const isUser = owner?.kind === "user";

  return (
    <RestorationViewer
      title="Your restored photo"
      photoId={photo.id}
      originalSrc={`/api/photos/${photo.id}/image`}
      restoration={{
        id: restoration.id,
        imageUrl: `/api/restorations/${restoration.id}/image`,
        options: parseStoredOptionsOrNull(restoration.optionsJson),
        createdAt: restoration.createdAt.toISOString(),
      }}
      original={{ width: photo.width, height: photo.height }}
      sizeRules={configuredOutputSizeRules(process.env)}
      fileName={photo.fileName}
      toolbarStart={
        isUser && (
          <Button variant="ghost" asChild>
            <Link href="/my-photos">
              <ArrowLeftIcon aria-hidden="true" />
              Back to My photos
            </Link>
          </Button>
        )
      }
      panelFooter={
        <>
          <Button variant="outline" asChild className="w-full">
            <Link href={`/photos/${photo.id}`}>
              <RotateCcwIcon aria-hidden="true" />
              Restore again with different options
            </Link>
          </Button>
          {isUser && (
            <DeleteRestorationButton
              restorationId={restoration.id}
              label={`restored photo from ${formatRestorationDate(restoration.createdAt)}`}
              redirectTo="/my-photos"
            />
          )}
        </>
      }
    />
  );
}
