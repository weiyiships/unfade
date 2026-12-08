import { z } from "zod";

/** The formats a restored photo can be downloaded as (PRD FR-5). */
export const DOWNLOAD_FORMATS = ["png", "jpeg"] as const;
export type DownloadFormat = (typeof DOWNLOAD_FORMATS)[number];

export const downloadFormatSchema = z.enum(DOWNLOAD_FORMATS);

/** Query of `GET /api/restorations/:id/download`, shared by the route and the links. */
export const downloadQuerySchema = z.object({ format: downloadFormatSchema });
