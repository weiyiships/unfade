import { z } from "zod";
import { RESTORATION_STATUSES } from "@/lib/domain/restoration-status";

/** A restoration as the API returns it. Shared so the client checks responses. */
export const restorationViewSchema = z.object({
  id: z.string(),
  status: z.enum(RESTORATION_STATUSES),
  error: z.string().nullable(),
  // Always our own route, never a stored or provider URL.
  resultImageUrl: z
    .string()
    .regex(/^\/api\/restorations\/[^/]+\/image$/)
    .nullable(),
});

export type RestorationView = z.infer<typeof restorationViewSchema>;

export const restorationResponseSchema = z.object({
  restoration: restorationViewSchema,
});

export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
