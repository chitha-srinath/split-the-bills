import { Camera, Trash2 } from "lucide-react";
import { useState } from "react";
import { useUpdateProfile } from "../lib/api-client";
import { imageFileToDataUrl } from "../lib/image";

// Shown at 64px; 256 keeps it sharp on 3x screens and the data URL small.
const AVATAR_SIDE = 256;

/** The profile photo, or the initials when there isn't one. */
export function ProfileAvatar({
  avatar,
  initials,
  className,
}: {
  avatar: string | null | undefined;
  initials: string;
  className: string;
}) {
  return avatar ? (
    <img
      src={avatar}
      alt=""
      referrerPolicy="no-referrer"
      className={`${className} shrink-0 rounded-full object-cover`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${className} grid shrink-0 place-items-center rounded-full bg-primary/15 font-display font-semibold text-primary`}
    >
      {initials}
    </span>
  );
}

/** Stitch "Edit photo" / "Delete photo". */
export function ProfilePhotoControls({
  hasPhoto,
  className = "flex flex-wrap items-center gap-2",
}: {
  hasPhoto: boolean;
  className?: string;
}) {
  const update = useUpdateProfile();
  const [error, setError] = useState("");
  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    try {
      const avatar = await imageFileToDataUrl(file, AVATAR_SIDE, 0.85);
      update.mutate({ avatar }, { onError: (cause) => setError(cause.message) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That image couldn't be used.");
    }
  }
  const pill =
    "inline-flex min-h-10 items-center justify-center gap-1 rounded-full px-3 text-xs font-medium disabled:opacity-60 max-md:flex-1";
  return (
    <div className={className}>
      <label
        className={`${pill} cursor-pointer bg-surface-container focus-within:ring-2 focus-within:ring-primary`}
      >
        <Camera size={16} aria-hidden="true" />
        {update.isPending ? "Saving…" : "Edit photo"}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={update.isPending}
          onChange={(event) => {
            void pick(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </label>
      {hasPhoto && (
        <button
          type="button"
          disabled={update.isPending}
          onClick={() => {
            setError("");
            update.mutate({ avatar: null }, { onError: (cause) => setError(cause.message) });
          }}
          className={`${pill} bg-destructive/15 text-destructive hover:bg-destructive/20`}
        >
          <Trash2 size={16} aria-hidden="true" />
          Delete photo
        </button>
      )}
      {error && (
        // No width of its own, so a long message wraps instead of squeezing what's beside it.
        <p
          role="alert"
          className="w-0 min-w-full text-xs text-destructive lg:order-3 lg:col-span-4"
        >
          {error}
        </p>
      )}
    </div>
  );
}
