import { z } from "zod";
import { restorationOptionsSchema } from "./restoration-options";

/** Body of `POST /api/restorations`, shared by the client and the route. */
export const startRestorationRequestSchema = z
  .object({
    photoId: z.uuid(),
    options: restorationOptionsSchema,
  })
  .strict();

export type StartRestorationRequest = z.input<
  typeof startRestorationRequestSchema
>;
