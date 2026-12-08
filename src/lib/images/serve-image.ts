import { z } from "zod";
import {
  findOwnedPhoto,
  findOwnedRestoration,
  type Owner,
} from "@/lib/db/ownership";
import type { DbClient } from "@/lib/db/types";
import type { ImageStore } from "@/lib/storage/image-store";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const uuid = z.uuid();

export type ImageTarget = { kind: "photo" | "restoration"; id: string };

/**
 * One response for every "you can't see this" case (missing, someone else's,
 * malformed id, no session, no result yet), so ids can't be probed. Shared
 * by the image and download routes.
 */
export function imageNotFound(): Response {
  return Response.json(
    { error: { code: "not_found", message: "Image not found" } },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}

async function storedUrlFor(
  db: DbClient,
  owner: Owner,
  target: ImageTarget,
): Promise<string | null> {
  if (target.kind === "photo") {
    return (await findOwnedPhoto(db, target.id, owner))?.originalUrl ?? null;
  }
  const owned = await findOwnedRestoration(db, target.id, owner);
  if (owned?.restoration.status !== "succeeded") return null;
  return owned.restoration.resultUrl;
}

/**
 * Streams an original or restored image to its owner (CLAUDE.md decision 7).
 * The stored URL never leaves the server: no redirect, header, or body text.
 */
export async function serveImage(input: {
  db: DbClient;
  store: ImageStore;
  owner: Owner | null;
  target: ImageTarget;
}): Promise<Response> {
  const { db, store, owner, target } = input;
  if (!owner || !uuid.safeParse(target.id).success) return imageNotFound();

  const storedUrl = await storedUrlFor(db, owner, target);
  if (!storedUrl) return imageNotFound();

  const image = await store.read(storedUrl);
  if (!image) return imageNotFound();

  return new Response(image.body, {
    status: 200,
    headers: {
      "Content-Type": IMAGE_TYPES.has(image.contentType)
        ? image.contentType
        : "application/octet-stream",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
