import {
  AdaptiveSheet,
  AdaptiveSheetBody,
  AdaptiveSheetContent,
  AdaptiveSheetDescription,
  AdaptiveSheetHeader,
  AdaptiveSheetTitle,
  AdaptiveSheetTrigger,
} from "@bill-splitter/ui/components/adaptive-sheet";
import { Check, Copy, QrCode } from "lucide-react";
import { useState } from "react";
import { QrCodeSvg } from "../lib/qr";

// Same deep rust as the bill share QR: readable by cameras in both themes.
const QR_COLOR = "oklch(0.464628 0.150948 38.35)";

/** Where scanning someone's profile QR lands: their Add friend lookup, prefilled. */
export function profileLink(handle: string, origin: string) {
  return `${origin}/friends?add=${encodeURIComponent(handle)}`;
}

/** Stitch profile "Share": a QR code friends scan to add you by your @handle. */
export function ProfileShareSheet({ handle }: { handle: string | null }) {
  const [copied, setCopied] = useState(false);
  if (!handle)
    return (
      <span className="text-xs text-muted-foreground">Claim an @handle below to share it.</span>
    );
  const link = profileLink(handle, window.location.origin);
  return (
    <AdaptiveSheet onOpenChange={(open) => open && setCopied(false)}>
      <AdaptiveSheetTrigger className="inline-flex min-h-10 items-center justify-center gap-1 rounded-full border border-border/45 bg-card px-3 text-xs font-medium shadow-card-rest md:border-transparent md:bg-surface-container md:px-4 md:shadow-none lg:w-full lg:px-3">
        <QrCode size={16} aria-hidden="true" />
        Share
      </AdaptiveSheetTrigger>
      <AdaptiveSheetContent>
        <AdaptiveSheetHeader>
          <AdaptiveSheetTitle>{handle}</AdaptiveSheetTitle>
          <AdaptiveSheetDescription>
            Friends can scan this code or open the link to add you on Tabby.
          </AdaptiveSheetDescription>
        </AdaptiveSheetHeader>
        <AdaptiveSheetBody className="grid content-start gap-4 pb-6">
          <div className="mx-auto rounded-3xl bg-white p-4 shadow-sm">
            <QrCodeSvg value={link} size={240} color={QR_COLOR} className="block" />
          </div>
          <code className="block select-all truncate rounded-xl bg-muted px-3 py-2 text-center text-sm">
            {link}
          </code>
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard.writeText(link).then(
                () => setCopied(true),
                () => {}, // denied: the link stays visible to copy by hand
              )
            }
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 font-bold text-primary-foreground"
          >
            {copied ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
            {copied ? "Link copied" : "Copy link"}
          </button>
        </AdaptiveSheetBody>
      </AdaptiveSheetContent>
    </AdaptiveSheet>
  );
}
