/**
 * Pixel size of an image file, decoded in the browser. Rejects if the file
 * isn't a decodable image. Kept in its own module so tests can stub it
 * (jsdom can't decode images).
 */
export async function readImageSize(
  file: Blob,
): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    return { width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}
