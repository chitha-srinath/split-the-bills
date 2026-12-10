export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** Tinted initials disc used for people across the app (Stitch "surface-variant" avatar). */
export function InitialsAvatar({
  name,
  className = "size-9 text-xs",
}: {
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-[color-mix(in_oklch,var(--primary)_16%,var(--card))] font-semibold text-primary ring-2 ring-card ${className}`}
    >
      {initials(name)}
    </span>
  );
}
