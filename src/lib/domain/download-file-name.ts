/** Download formats and the extension each one gets (PRD FR-5). */
const EXTENSIONS = { png: "png", jpeg: "jpg" } as const;

// Only real image extensions are dropped, so "my.photo.v2" keeps its dots.
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|heic|heif|gif|tiff?|bmp|avif)$/i;
const CONTROL = /[\u0000-\u001f\u007f]/g; // includes CR and LF
const RESERVED = /[<>:"|?*]/g; // characters common filesystems reject
const MAX_BASE_CHARACTERS = 100;
const FALLBACK = "photo";

/**
 * The file name a restored photo downloads as: the original name with a
 * "-restored" suffix and the new format's extension (PRD FR-5, #14), e.g.
 * "grandma 1952.jpg" as PNG → "grandma 1952-restored.png".
 *
 * Never throws. Folders, control characters, and characters filesystems
 * reject are removed, so the result is safe as a file name. Header encoding
 * is a separate step.
 */
export function restoredFileName(
  originalName: string,
  format: keyof typeof EXTENSIONS,
): string {
  const lastSegment = originalName.split(/[/\\]/).pop() ?? "";
  const cleaned = lastSegment
    .replace(IMAGE_EXTENSION, "")
    .replace(CONTROL, " ")
    .replace(RESERVED, "_")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  const capped = Array.from(cleaned)
    .slice(0, MAX_BASE_CHARACTERS)
    .join("")
    .replace(/[\s.]+$/, "");
  return `${capped || FALLBACK}-restored.${EXTENSIONS[format]}`;
}
