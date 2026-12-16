/**
 * The text of every upload and download error, in one place so the API and
 * the UI say the same thing (#126). Plain strings only: no pathnames, URLs,
 * file names, or causes.
 */
export const UPLOAD_MESSAGES = {
  unsupported_type:
    "This file type isn't supported. Choose a JPEG, PNG, or WebP photo.",
  empty_file: "This file is empty. Choose another photo.",
  file_too_large: "This photo is over the 10 MB limit. Choose a smaller photo.",
  /** The file's first bytes aren't the type it claims, or it can't be decoded. */
  invalid_image:
    "This file isn't a valid JPEG, PNG, or WebP image, or it's damaged. Choose another photo.",
  invalid_upload:
    "This upload can't be accepted. Please choose the photo again.",
  not_found:
    "We couldn't find your uploaded photo. Select Try again to upload it again.",
  already_finalized:
    "This photo was already added. Select Try again to upload it again.",
  /** `POST /api/photos` failed on our side. */
  save_failed:
    "We couldn't save your photo because of a problem on our side. Please try again.",
  /** `POST /api/uploads` (the Blob token) failed on our side. */
  token_failed:
    "We couldn't start your upload because of a problem on our side. Please try again.",
  /** Browser-side only: no response, and the browser says it is offline. */
  offline:
    "Your upload didn't finish. You seem to be offline: check your connection and try again.",
  /** Browser-side only: Blob answered "unavailable" or "too many requests". */
  service_busy:
    "The upload service is busy or unavailable right now. Wait a moment, then try again.",
  /** Browser-side only: an upload failed and nothing says why. Claims no cause. */
  upload_failed: "Your upload didn't finish. Please try again.",
} as const;

export const DOWNLOAD_MESSAGES = {
  /** The UI's text for a 404, whose API body stays the image routes' generic one. */
  unavailable:
    "This restored photo is no longer available. Reload the page, or restore the photo again.",
  failed:
    "We couldn't prepare your download because of a problem on our side. Please try again.",
  /** Browser-side only: no response, and the browser says it is offline. */
  offline:
    "The download didn't finish. You seem to be offline: check your connection and try again.",
  /** Browser-side only: no response, and nothing says why. Claims no cause. */
  unfinished: "The download didn't finish. Please try again.",
  invalid_format: "That download format isn't available. Choose PNG or JPEG.",
  invalid_export:
    "The file name or JPEG quality isn't valid. Check them and try again.",
} as const;

// The 10 MB limit is `MAX_UPLOAD_BYTES` (upload-validation.ts, which imports
// this file, so the number is repeated here; its test pins both).
const MB = 1024 * 1024;
const LIMIT_MB = 10;

/**
 * `file_too_large` with this file's own size, for the browser. Rounded up to
 * a tenth, so a file just over the limit never reads as exactly 10 MB.
 */
export function fileTooLargeMessage(size: number): string {
  const tenths = Math.ceil((size * 10) / MB);
  return `This photo is ${(tenths / 10).toFixed(1)} MB, over the ${LIMIT_MB} MB limit. Choose a smaller photo.`;
}
