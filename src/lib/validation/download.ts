import { z } from "zod";

/** The formats a restored photo can be downloaded as (PRD FR-5). */
export const DOWNLOAD_FORMATS = ["png", "jpeg"] as const;
export type DownloadFormat = (typeof DOWNLOAD_FORMATS)[number];

export const downloadFormatSchema = z.enum(DOWNLOAD_FORMATS);

/**
 * JPEG quality an export may ask for (#74). The default is what the server
 * uses when no quality is given.
 */
export const JPEG_QUALITY = { min: 60, max: 100, default: 95 } as const;

/** Longest file name the query accepts, before the server cleans it. */
export const MAX_EXPORT_NAME_LENGTH = 255;

// Query values are strings: plain digits only, so "8e1" or " 85" aren't
// read as numbers.
const jpegQualitySchema = z
  .string()
  .regex(/^[1-9]\d{0,2}$/)
  .transform(Number)
  .pipe(z.number().int().min(JPEG_QUALITY.min).max(JPEG_QUALITY.max));

/**
 * Query of `GET /api/restorations/:id/download`, shared by the route and the
 * export dialog (#14, #74).
 *
 * - `format`: required.
 * - `name`: optional file name; the server cleans it with the same rules as
 *   the default name (`exportFileName`) and adds the format's extension.
 * - `quality`: optional, JPEG only (PNG is lossless, so a quality with PNG is
 *   rejected rather than ignored).
 */
export const downloadQuerySchema = z
  .object({
    format: downloadFormatSchema,
    name: z.string().max(MAX_EXPORT_NAME_LENGTH).optional(),
    quality: jpegQualitySchema.optional(),
  })
  .refine((query) => query.quality === undefined || query.format === "jpeg", {
    path: ["quality"],
    message: "Quality applies to JPEG only.",
  });

export type DownloadQuery = z.output<typeof downloadQuerySchema>;
