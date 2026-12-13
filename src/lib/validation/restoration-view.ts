import { z } from "zod";
import { STEP_STATUSES } from "@/lib/domain/processing-steps";
import { RESTORATION_STATUSES } from "@/lib/domain/restoration-status";

const stepStatus = z.enum(STEP_STATUSES);

/**
 * One selected step and its status (#73). Strict, so nothing else (a
 * percentage, a provider id) can ride along.
 */
const stepProgressSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.enum(["restore", "faces", "colorize"]),
    status: stepStatus,
  }),
  z.strictObject({
    kind: z.literal("upscale"),
    factor: z.union([z.literal(2), z.literal(4)]),
    status: stepStatus,
  }),
]);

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
  /**
   * Every selected step in pipeline order with its status, only when the
   * provider really knows which step runs (Replicate). Null otherwise: the
   * job's `status` is all there is.
   */
  steps: z.array(stepProgressSchema).nullable(),
});

export type RestorationView = z.infer<typeof restorationViewSchema>;

export const restorationResponseSchema = z.object({
  restoration: restorationViewSchema,
});

export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
