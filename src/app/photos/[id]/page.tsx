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
 * One uploaded photo with its restore controls (#11) and, once restored, the
 * before and after comparison (#13). The upload flow (#8) sends the visitor
 * here. Someone else's photo is the same 404 as a missing one.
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
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Restore your photo
        </h1>
        <p className="text-muted-foreground text-sm">
          Choose what to fix, then compare the result with your original.
        </p>
      </div>
      <RestorePanel
        photoId={photo.id}
        originalImageUrl={`/api/photos/${photo.id}/image`}
      />
    </main>
  );
}
