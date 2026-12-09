import type { Bill } from "@bill-splitter/core";
import {
  AdaptiveSheet,
  AdaptiveSheetBody,
  AdaptiveSheetContent,
  AdaptiveSheetDescription,
  AdaptiveSheetHeader,
  AdaptiveSheetTitle,
  AdaptiveSheetTrigger,
} from "@bill-splitter/ui/components/adaptive-sheet";
import { Check, Copy, Share2 } from "lucide-react";
import { useState } from "react";
import { useShareBill } from "../lib/api-client";
import { QrCodeSvg } from "../lib/qr";

// The light-theme primary. QR modules stay this deep rust in dark mode too, because the
// dark-theme primary is too pale for a camera to read against the white tile.
const QR_COLOR = "oklch(0.464628 0.150948 38.35)";

/** Full public link for a bill's share token, or null when the token is missing. */
export function shareLinkForToken(
  shareToken: string | null | undefined,
  origin: string,
): string | null {
  const token = shareToken?.trim();
  return token ? `${origin}/shared/${encodeURIComponent(token)}` : null;
}

interface ShareBillSheetProps {
  bill: Pick<Bill, "id" | "title" | "shareToken">;
  /** "icon" for dense rows where Share is a secondary action. */
  variant?: "button" | "icon";
}

export function ShareBillSheet({ bill, variant = "button" }: ShareBillSheetProps) {
  const shareBill = useShareBill();
  const [token, setToken] = useState<string | null>(bill.shareToken ?? null);
  const [copied, setCopied] = useState(false);
  const [stopped, setStopped] = useState(false);
  const link = shareLinkForToken(token, window.location.origin);

  function createLink() {
    shareBill.mutate(
      { billId: bill.id, enabled: true },
      { onSuccess: (updated) => setToken(updated.shareToken ?? null) },
    );
  }

  function handleOpenChange(open: boolean) {
    if (!open) return;
    setCopied(false);
    setStopped(false);
    shareBill.reset();
    // Re-read the bill's token: another sheet for the same bill may have stopped sharing.
    // Creating is safe to repeat; the API returns the existing link instead of a new one.
    const current = bill.shareToken ?? null;
    setToken(current);
    if (!current) createLink();
  }

  function stopSharing() {
    shareBill.mutate(
      { billId: bill.id, enabled: false },
      {
        onSuccess: () => {
          setToken(null);
          setStopped(true);
        },
      },
    );
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Clipboard access can be denied; the link stays visible to copy by hand.
    }
  }

  return (
    <AdaptiveSheet onOpenChange={handleOpenChange}>
      {variant === "icon" ? (
        <AdaptiveSheetTrigger
          aria-label={`Share ${bill.title}`}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-container-high text-foreground"
        >
          <Share2 size={18} aria-hidden="true" />
        </AdaptiveSheetTrigger>
      ) : (
        <AdaptiveSheetTrigger className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface-container-high px-4 text-sm font-semibold text-foreground">
          <Share2 size={18} aria-hidden="true" />
          Share bill
        </AdaptiveSheetTrigger>
      )}
      <AdaptiveSheetContent>
        <AdaptiveSheetHeader>
          <AdaptiveSheetTitle>{bill.title}</AdaptiveSheetTitle>
          <AdaptiveSheetDescription>
            Anyone with this link can see who owes what. They can't change anything.
          </AdaptiveSheetDescription>
        </AdaptiveSheetHeader>
        <AdaptiveSheetBody className="grid content-start gap-4 pb-6">
          {link ? (
            <>
              <div className="mx-auto rounded-3xl bg-white p-4 shadow-sm">
                <QrCodeSvg value={link} size={240} color={QR_COLOR} className="block" />
              </div>
              <code className="block select-all truncate rounded-xl bg-muted px-3 py-2 text-center text-sm">
                {link}
              </code>
              <button
                type="button"
                onClick={() => void copyLink()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-4 font-bold text-primary-foreground"
              >
                {copied ? (
                  <>
                    <Check className="size-4" aria-hidden="true" />
                    Link copied
                  </>
                ) : (
                  <>
                    <Copy className="size-4" aria-hidden="true" />
                    Copy link
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={stopSharing}
                disabled={shareBill.isPending}
                className="min-h-11 rounded-full border px-4 font-bold text-destructive disabled:opacity-60"
              >
                Stop sharing
              </button>
            </>
          ) : stopped ? (
            <p role="status" className="text-center text-muted-foreground">
              Sharing stopped.
            </p>
          ) : shareBill.isError ? (
            <div className="grid gap-3 text-center">
              <p role="alert" className="text-destructive">
                Couldn't create a link: {shareBill.error.message}
              </p>
              <button
                type="button"
                onClick={createLink}
                className="min-h-11 rounded-full border px-4 font-bold"
              >
                Try again
              </button>
            </div>
          ) : (
            <p role="status" className="text-center text-muted-foreground">
              Creating link…
            </p>
          )}
        </AdaptiveSheetBody>
      </AdaptiveSheetContent>
    </AdaptiveSheet>
  );
}
