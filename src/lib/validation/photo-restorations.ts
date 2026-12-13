import { z } from "zod";
import { restorationOptionsSchema } from "./restoration-options";

/**
 * One succeeded result of a photo, as `GET /api/photos/:id/restorations`
 * returns it (#75). Shared so the client checks the response.
 */
export const photoRestorationSchema = z.object({
  id: z.string(),
  /** Null if the stored options fail validation; the result is still listed. */
  options: restorationOptionsSchema.nullable(),
  /** When the run was requested, as an ISO 8601 UTC time. */
  createdAt: z.iso.datetime(),
  // Always our own route, never a stored or provider URL.
  resultImageUrl: z.string().regex(/^\/api\/restorations\/[^/]+\/image$/),
});

export type PhotoRestoration = z.infer<typeof photoRestorationSchema>;

/** The photo's succeeded results, oldest first. */
export const photoRestorationsResponseSchema = z.object({
  restorations: z.array(photoRestorationSchema),
});
