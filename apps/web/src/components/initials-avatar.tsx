import { initials } from "@bill-splitter/core";
import { useState } from "react";

/** A person's photo, or a tinted initials disc without one (Stitch "surface-variant" avatar). */
export function InitialsAvatar({
  name,
  photo,
  className = "size-9 text-xs",
}: {
  name: string;
  photo?: string | null;
  className?: string;
}) {
  const [broken, setBroken] = useState<string>();
  if (photo && photo !== broken)
    return (
      <img
        src={photo}
        alt=""
        // Google can refuse its account pictures when a referrer is sent.
        referrerPolicy="no-referrer"
        onError={() => setBroken(photo)}
        className={`shrink-0 rounded-full object-cover ring-2 ring-card ${className}`}
      />
    );
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-surface-variant font-semibold text-muted-foreground ring-2 ring-card ${className}`}
    >
      {initials(name)}
    </span>
  );
}
