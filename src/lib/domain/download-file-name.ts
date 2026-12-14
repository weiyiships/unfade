/** Download formats and the extension each one gets (PRD FR-5). */
export const DOWNLOAD_EXTENSIONS = { png: "png", jpeg: "jpg" } as const;
const EXTENSIONS = DOWNLOAD_EXTENSIONS;

type Format = keyof typeof EXTENSIONS;

// Only real image extensions are dropped, so "my.photo.v2" keeps its dots.
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|heic|heif|gif|tiff?|bmp|avif)$/i;
const CONTROL = /[\u0000-\u001f\u007f]/g; // includes CR and LF
const RESERVED = /[<>:"|?*]/g; // characters common filesystems reject
const MAX_BASE_CHARACTERS = 100;
const FALLBACK = "photo";

/**
 * A name reduced to a safe file name base: no folders, no image extension,
 * no control characters or characters filesystems reject, spaces collapsed,
 * no spaces or dots at the ends, at most 100 characters (never splitting a
 * character). Empty when nothing usable is left. Never throws. Header
 * encoding is a separate step.
 */
export function fileNameBase(name: string): string {
  const lastSegment = name.split(/[/\\]/).pop() ?? "";
  const cleaned = lastSegment
    .replace(IMAGE_EXTENSION, "")
    .replace(CONTROL, " ")
    .replace(RESERVED, "_")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  return Array.from(cleaned)
    .slice(0, MAX_BASE_CHARACTERS)
    .join("")
    .replace(/[\s.]+$/, "");
}

/**
 * The default download name without its extension: the original name with a
 * "-restored" suffix, e.g. "grandma 1952.jpg" → "grandma 1952-restored".
 */
export function defaultExportBase(originalName: string): string {
  return `${fileNameBase(originalName) || FALLBACK}-restored`;
}

/**
 * The file name a restored photo downloads as by default: the original name
 * with a "-restored" suffix and the new format's extension (PRD FR-5, #14),
 * e.g. "grandma 1952.jpg" as PNG → "grandma 1952-restored.png".
 */
export function restoredFileName(originalName: string, format: Format): string {
  return `${defaultExportBase(originalName)}.${EXTENSIONS[format]}`;
}

/**
 * The file name of an export (#74): the name the user chose, cleaned by the
 * same rules as the default, with the format's extension (an image extension
 * the user typed is replaced). With no chosen name, or one that cleans to
 * nothing, it is the default `restoredFileName`.
 */
export function exportFileName(
  chosenName: string | undefined,
  originalName: string,
  format: Format,
): string {
  const base = chosenName === undefined ? "" : fileNameBase(chosenName);
  return base
    ? `${base}.${EXTENSIONS[format]}`
    : restoredFileName(originalName, format);
}
