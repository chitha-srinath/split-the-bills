import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, Circle, ClipboardCopy, Share2 } from "lucide-react";
import { useEffect, useState } from "react";

import { formatCurrency, formatSplitForChat, type PublicBillSummary } from "@bill-splitter/core";

export const Route = createFileRoute("/share/$token")({
  component: SharePage,
});

/** Exported without route wrapper for direct test rendering. */
export function SharePageExport() {
  return <SharePage />;
}

function SharePage() {
  const { token } = useParams({ strict: false }) as { token: string };
  const [bill, setBill] = useState<PublicBillSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    setNotFound(false);

    void fetch(`/api/share/${token}`, { credentials: "omit" })
      .then(async (res) => {
        if (!res.ok) {
          setNotFound(true);
          return;
        }
        const data = (await res.json()) as PublicBillSummary;
        setBill(data);
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [token]);

  async function handleCopy() {
    if (!bill) return;
    const text = formatSplitForChat({
      title: bill.title,
      totalAmount: bill.totalAmount,
      currency: bill.currency,
      paidBy: bill.paidBy,
      splits: bill.splits,
      group: bill.group,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-xl space-y-6 py-10">
        {/* Skeleton loading */}
        <div className="bento-card p-6 space-y-4" aria-busy="true" aria-label="Loading">
          <div data-slot="skeleton" className="h-6 w-2/3 animate-pulse rounded-lg bg-muted" />
          <div data-slot="skeleton" className="h-4 w-1/3 animate-pulse rounded-lg bg-muted" />
          <div data-slot="skeleton" className="h-24 w-full animate-pulse rounded-lg bg-muted" />
        </div>
      </div>
    );
  }

  if (notFound || !bill) {
    return (
      <div className="mx-auto max-w-xl py-20 text-center space-y-6">
        <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-muted text-muted-foreground">
          <Share2 className="size-8" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-black tracking-tight">Link not found or revoked</h1>
          <p className="text-sm text-muted-foreground">
            This shared bill link is invalid, expired, or has been revoked by its owner.
          </p>
        </div>
        <Link
          to="/"
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-md transition-all hover:-translate-y-0.5 hover:bg-primary/90 hover:no-underline"
        >
          <ArrowLeft className="size-4" />
          Go to Splitly
        </Link>
      </div>
    );
  }

  const currency = bill.currency ?? "USD";
  const paidBy = bill.paidBy ?? "Unknown";

  return (
    <div className="mx-auto max-w-xl space-y-8 py-6 sm:py-10">
      {/* Bill header */}
      <div className="bento-card p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Shared bill
            </p>
            <h1 className="text-2xl font-black tracking-tight text-gradient truncate">
              {bill.title}
            </h1>
            {bill.group && (
              <p className="text-xs font-semibold text-muted-foreground">Group: {bill.group}</p>
            )}
          </div>
          <div className="text-right shrink-0">
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total
            </p>
            <p className="tabular-nums text-2xl font-black text-primary">
              {formatCurrency(bill.totalAmount, currency)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-sm font-semibold">
          <span className="text-muted-foreground">Paid by</span>
          <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary/15 text-xs font-black text-primary">
            {paidBy.charAt(0).toUpperCase()}
          </span>
          <span>{paidBy}</span>
        </div>
      </div>

      {/* Per-participant breakdown */}
      {bill.splits && bill.splits.length > 0 && (
        <div className="bento-card p-6 space-y-3">
          <h2 className="text-sm font-bold">Who owes what</h2>
          {bill.splits.map((split) => (
            <div
              key={split.participant}
              className="flex items-center justify-between gap-3 rounded-xl border border-border/50 bg-background/60 px-4 py-3"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-black text-primary">
                  {split.participant.charAt(0).toUpperCase()}
                </span>
                <span className="font-semibold truncate">{split.participant}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="tabular-nums font-black text-primary">
                  {formatCurrency(split.amount, currency)}
                </span>
                {split.settled ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[0.65rem] font-bold text-success">
                    <CheckCircle2 className="size-3" />
                    Settled
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[0.65rem] font-bold text-muted-foreground">
                    <Circle className="size-3" />
                    Unsettled
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Copy action */}
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border/80 bg-card px-4 text-sm font-bold text-foreground shadow-xs transition-all hover:bg-muted"
      >
        <ClipboardCopy className="size-4" />
        {copied ? "Copied to clipboard!" : "Copy split for chat"}
      </button>

      <p className="text-center text-xs text-muted-foreground">
        Shared via{" "}
        <Link to="/" className="font-bold text-primary hover:underline">
          Splitly
        </Link>
      </p>
    </div>
  );
}
