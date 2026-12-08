/**
 * A `Content-Disposition: attachment` value that makes the browser save the
 * response as `fileName` (#14).
 *
 * - `filename="…"`: an ASCII fallback for old clients. Each non-ASCII
 *   character becomes "_", and quotes, backslashes, and control characters
 *   (which could end the quoted string or the header) become "_" too.
 * - `filename*=UTF-8''…` (RFC 5987/6266): the exact name, percent-encoded,
 *   which current browsers prefer.
 */
export function attachmentDisposition(fileName: string): string {
  const ascii = Array.from(fileName)
    .map((char) =>
      /^[\x20-\x7e]$/.test(char) && !/["\\]/.test(char) ? char : "_",
    )
    .join("");
  // encodeURIComponent leaves ' ( ) * ! bare, which RFC 5987 doesn't allow.
  const encoded = encodeURIComponent(fileName).replace(
    /['()*!]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
