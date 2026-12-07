import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { z } from "zod";
import { RestorePanel } from "@/components/restore-panel";
import { getDb } from "@/lib/db/client";
import { findOwnedPhoto } from "@/lib/db/ownership";
import { getOwnerFromCookies } from "@/lib/session/request-owner";

export const metadata: Metadata = {
  title: "Restore your photo · Unfade",
  // Private pages: keep them out of search results.
  robots: { index: false, follow: false },
};

const uuid = z.uuid();

/**
 * One uploaded photo with its restore controls (#11). The upload flow (#8)
 * sends the visitor here; the compare slider (#13) replaces the plain result.
 * Someone else's photo is the same 404 as a missing one.
 */
export default async function PhotoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const owner = await getOwnerFromCookies(await cookies());
  const photo = owner ? await findOwnedPhoto(getDb(), id, owner) : null;
  if (!photo) notFound();

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 p-4 sm:p-8">
      <h1 className="text-2xl font-semibold">Restore your photo</h1>
      {/* Plain img: next/image would fetch it without the owner's cookie. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/photos/${photo.id}/image`}
        alt="Original photo"
        className="h-auto w-full rounded-lg"
      />
      <RestorePanel photoId={photo.id} />
    </main>
  );
}
