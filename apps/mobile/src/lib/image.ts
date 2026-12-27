import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

/** Shrinks a photo to fit `maxSide` and saves it as a JPEG file. */
async function shrink(asset: ImagePicker.ImagePickerAsset, maxSide: number, compress: number) {
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > maxSide)
    context.resize(asset.width >= asset.height ? { width: maxSide } : { height: maxSide });
  const image = await context.renderAsync();
  return (await image.saveAsync({ format: SaveFormat.JPEG, compress })).uri;
}

// Big enough to read a receipt, small enough to stay well under the API's per-photo limit.
export const shrinkReceipts = (assets: ImagePicker.ImagePickerAsset[]) =>
  Promise.all(assets.map((asset) => shrink(asset, 1600, 0.82)));

/** Opens the camera or the gallery; null when the user backs out. */
export async function pickPhotos(
  from: "camera" | "library",
  limit = 1,
): Promise<ImagePicker.ImagePickerAsset[] | null> {
  if (from === "camera") {
    const { granted } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) throw new Error("Allow camera access in your phone's settings to take a photo.");
  }
  const result =
    from === "camera"
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"] })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          allowsMultipleSelection: limit > 1,
          selectionLimit: limit,
        });
  return result.canceled ? null : result.assets;
}

/** A square profile photo; the phone's own editor does the cropping. */
export async function pickAvatar(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: true,
    aspect: [1, 1],
  });
  // Shown at 64px; 256 keeps it sharp on 3x screens and the upload small.
  return result.canceled ? null : shrink(result.assets[0]!, 256, 0.85);
}

export const photoExists = (uri: string) => {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
};

export const photoDataUrl = async (uri: string) =>
  `data:image/jpeg;base64,${await new File(uri).base64()}`;

/** A photo picked just before Android closed the app to free memory. */
export async function recoverPhotos(): Promise<string[]> {
  const result = await ImagePicker.getPendingResultAsync().catch(() => null);
  return result && "assets" in result && result.assets ? shrinkReceipts(result.assets) : [];
}
