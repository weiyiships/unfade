import { z } from "zod";

export const NO_OPTIONS_MESSAGE = "Choose at least one option";

/**
 * Restoration options chosen by the user (PRD FR-3). Shared by the client
 * picker and the server routes. General restoration is on by default (FR-2).
 */
export const restorationOptionsSchema = z
  .object({
    restore: z.boolean().default(true),
    faces: z.boolean().default(false),
    colorize: z.boolean().default(false),
    upscale: z.union([z.literal(2), z.literal(4)]).optional(),
  })
  .strict()
  .refine(
    (o) => o.restore || o.faces || o.colorize || o.upscale !== undefined,
    { message: NO_OPTIONS_MESSAGE, path: [] },
  );

export type RestorationOptions = z.output<typeof restorationOptionsSchema>;
export type RestorationOptionsInput = z.input<typeof restorationOptionsSchema>;
