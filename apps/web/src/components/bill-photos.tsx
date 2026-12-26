import { MAX_BILL_PHOTOS } from "@bill-splitter/core";
import { ImagePlus, X } from "lucide-react";
import { useState } from "react";
import { billPhotoUrl } from "../lib/api-client";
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
  const url = billPhotoUrl(billId, photoId);
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={`${className} shrink-0 overflow-hidden rounded-2xl border border-border/40 bg-surface-container`}
    >
      <img src={url} alt={label} loading="lazy" className="size-full object-cover" />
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
  /** Takes an update, not a list: photos picked while others are still being read must all stay. */
  onAdded: (update: (photos: string[]) => string[]) => void;
}) {
  const [error, setError] = useState("");
  const room = MAX_BILL_PHOTOS - stored.length - added.length;
  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setError("");
    const chosen = [...files].slice(0, room);
    try {
      const next = await Promise.all(chosen.map((f) => imageFileToDataUrl(f, RECEIPT_MAX_SIDE)));
      onAdded((photos) => [...photos, ...next].slice(0, MAX_BILL_PHOTOS - stored.length));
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
      <div className="mt-2 flex flex-wrap gap-3">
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
              onClick={() => onAdded((photos) => photos.filter((_, i) => i !== index))}
              className={remove}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </span>
        ))}
        {room > 0 && (
          <label className="flex min-h-14 flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card px-4 text-xs font-semibold focus-within:ring-2 focus-within:ring-primary">
            <ImagePlus size={20} aria-hidden="true" className="text-primary" />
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
