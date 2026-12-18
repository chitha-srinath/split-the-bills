/**
 * Shrinks an image file to fit `maxSide` and re-encodes it as a JPEG data URL, so phone photos
 * (often 5+ MB) upload in a fraction of the size. Throws when the file isn't a readable image.
 */
export async function imageFileToDataUrl(file: File, maxSide: number, quality = 0.82) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("That image couldn't be read.");
  });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", quality);
}
