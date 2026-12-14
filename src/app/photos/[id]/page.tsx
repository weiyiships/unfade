import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { z } from "zod";
import { RestorePanel } from "@/components/restore-panel";
import { getDb } from "@/lib/db/client";
import { findOwnedPhoto } from "@/lib/db/ownership";
import { configuredOutputSizeRules } from "@/lib/restoration/output-size";
import { getOwnerFromCookies } from "@/lib/session/request-owner";

export const metadata: Metadata = {
  title: "Restore your photo · Unfade",
  // Private pages: keep them out of search results.
  robots: { index: false, follow: false },
};

const uuid = z.uuid();

/**
 * One uploaded photo in the restore workspace (#11, #13, #71). The upload
 * flow (#8) sends the visitor here. Someone else's photo is the same 404 as
 * a missing one.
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
    <RestorePanel
      photoId={photo.id}
      originalImageUrl={`/api/photos/${photo.id}/image`}
      original={{ width: photo.width, height: photo.height }}
      sizeRules={configuredOutputSizeRules(process.env)}
      fileName={photo.fileName}
    />
  );
}
