import { MAX_BILL_PHOTOS } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { ImagePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchBillPhoto } from "../lib/api-client";
import { imageFileToDataUrl } from "../lib/image";

// Big enough to read a receipt, small enough to stay well under the API's per-photo limit.
const RECEIPT_MAX_SIDE = 1600;

/** One stored receipt photo; links to the full-size image. */
export function BillPhoto({
  billId,
  photoId,
  label,
  className = "size-14",
}: {
  billId: string;
  photoId: string;
  label: string;
  className?: string;
}) {
  const photo = useQuery({
    queryKey: ["bill-photo", billId, photoId],
    queryFn: () => fetchBillPhoto(billId, photoId),
    staleTime: Infinity,
  });
  // The effect that revokes the object URL also creates it, so React re-running effects
  // (StrictMode, remounts) never leaves the <img> pointing at a revoked URL.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photo.data) return;
    const next = URL.createObjectURL(photo.data);
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
      setUrl(null);
    };
  }, [photo.data]);
  const box = `${className} shrink-0 overflow-hidden rounded-2xl border border-border/40 bg-surface-container`;
  if (!url)
    return (
      <span
        role="img"
        aria-label={photo.isError ? `${label} (couldn't load)` : `${label} (loading)`}
        className={`${box} ${photo.isError ? "" : "animate-pulse"}`}
      />
    );
  return (
    <a href={url} target="_blank" rel="noreferrer" className={box}>
      <img src={url} alt={label} className="size-full object-cover" />
    </a>
  );
}

/** A bill's receipt photos as a row of thumbnails. */
export function BillPhotoStrip({ billId, photos }: { billId: string; photos?: string[] }) {
  if (!photos?.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((photoId, index) => (
        <BillPhoto
          key={photoId}
          billId={billId}
          photoId={photoId}
          label={`Receipt photo ${index + 1}`}
          className="size-12"
        />
      ))}
    </div>
  );
}

/**
 * The Stitch "Bill photos · Optional · 1 or more" field. Stored photos (when editing) can be
 * removed; new ones are kept as data URLs until the bill is saved.
 */
export function BillPhotoPicker({
  billId,
  stored = [],
  onRemoveStored,
  added,
  onAdded,
}: {
  billId?: string;
  stored?: string[];
  onRemoveStored?: (photoId: string) => void;
  added: string[];
  onAdded: (photos: string[]) => void;
}) {
  const [error, setError] = useState("");
  const room = MAX_BILL_PHOTOS - stored.length - added.length;
  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    const chosen = [...files].slice(0, room);
    try {
      const next = await Promise.all(chosen.map((f) => imageFileToDataUrl(f, RECEIPT_MAX_SIDE)));
      onAdded([...added, ...next]);
      if (files.length > chosen.length)
        setError(`A bill can have up to ${MAX_BILL_PHOTOS} photos.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That image couldn't be added.");
    }
  }
  const remove =
    "absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-foreground text-background";
  return (
    <section className="split-card" aria-labelledby="bill-photos-title">
      <div className="split-label-row">
        <h2 id="bill-photos-title">Bill photos</h2>
        <span className="text-xs text-muted-foreground">Optional · 1 or more</span>
      </div>
      <div className="flex flex-wrap gap-3">
        {billId &&
          stored.map((photoId, index) => (
            <span key={photoId} className="relative">
              <BillPhoto billId={billId} photoId={photoId} label={`Receipt photo ${index + 1}`} />
              <button
                type="button"
                aria-label={`Remove receipt photo ${index + 1}`}
                onClick={() => onRemoveStored?.(photoId)}
                className={remove}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </span>
          ))}
        {added.map((dataUrl, index) => (
          <span key={dataUrl.slice(-32) + index} className="relative">
            <img
              src={dataUrl}
              alt={`New receipt photo ${index + 1}`}
              className="size-14 rounded-2xl border border-border/40 object-cover"
            />
            <button
              type="button"
              aria-label={`Remove new receipt photo ${index + 1}`}
              onClick={() => onAdded(added.filter((_, i) => i !== index))}
              className={remove}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </span>
        ))}
        {room > 0 && (
          <label className="flex min-h-14 cursor-pointer items-center gap-2 rounded-2xl border border-dashed border-border px-4 text-sm font-semibold text-primary focus-within:ring-2 focus-within:ring-primary">
            <ImagePlus size={20} aria-hidden="true" />
            Upload bill images
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(event) => {
                void pick(event.target.files);
                event.target.value = "";
              }}
            />
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
