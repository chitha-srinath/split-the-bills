import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, ReceiptText } from "lucide-react";
import { formatCurrency, type PublicBillSummary } from "@bill-splitter/core";
import { AmountText } from "../components/amount-text";
import { ErrorState } from "../components/state-views";
import { ApiError, sharedBillQueryOptions } from "../lib/api-client";

export const Route = createFileRoute("/shared/$token")({ component: SharedBillPage });

export function SharedBillPage() {
  const token = shareToken(useParams({ strict: false }));
  const query = useQuery({ ...sharedBillQueryOptions(token) });

  if (!token) {
    return <ShareError message="This share link is invalid." />;
  }

  if (query.isPending) {
    return (
      <main
        aria-busy="true"
        aria-label="Loading shared bill"
        className="mx-auto max-w-xl rounded-3xl border bg-card p-6"
      >
        Loading shared bill…
      </main>
    );
  }

  if (query.error instanceof ApiError && query.error.status === 404) {
    return <ShareError message="This shared bill was not found or is no longer available." />;
  }

  // Offline or a waking server: the link may be fine, so offer a retry.
  if (!query.data) {
    return (
      <main className="p-4 py-10">
        <ErrorState
          title="Could not load this shared bill"
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      </main>
    );
  }

  return <SharedBillView bill={query.data} />;
}

/** Visitors may have no account, so a dead link still says whose app this is and leads there. */
function ShareError({ message }: { message: string }) {
  return (
    <main className="mx-auto max-w-xl space-y-6 p-4 py-10">
      <Link to="/" className="flex w-fit items-center gap-2">
        <img src="/icons/logo.svg" alt="" className="size-9" />
        <span className="font-display text-xl font-bold">Splinzu</span>
      </Link>
      <p role="alert" className="rounded-3xl bg-destructive/10 p-6 text-destructive">
        {message}
      </p>
    </main>
  );
}

/** Only well-formed share tokens reach the API; anything else is treated as an invalid link. */
function shareToken(params: Record<string, unknown>): string | undefined {
  const raw = typeof params.token === "string" ? params.token.trim() : "";
  return /^[A-Za-z0-9_-]{3,128}$/.test(raw) ? raw : undefined;
}

/** Viewer's own locale; an absent or invalid date shows nothing. */
function dateLabel(value: string | Date) {
  const created = new Date(value);
  return Number.isNaN(created.getTime())
    ? ""
    : created.toLocaleDateString(undefined, { dateStyle: "medium" });
}

function SharedBillView({ bill }: { bill: PublicBillSummary }) {
  const currency = bill.currency ?? "USD";
  const createdLabel = dateLabel(bill.createdAt);

  return (
    <main className="mx-auto max-w-xl space-y-6 p-4 py-10">
      <header className="bento-card space-y-3 rounded-3xl bg-primary/10 p-6">
        <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-primary">
          <span className="inline-flex items-center gap-1.5">
            <ReceiptText className="size-4" aria-hidden="true" />
            Shared bill
          </span>
          <span className="rounded-full bg-background/80 px-2.5 py-0.5">{currency}</span>
        </div>
        <h1 className="text-3xl font-black wrap-anywhere">{bill.title}</h1>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <AmountText className="text-2xl font-black">
            {formatCurrency(bill.totalAmount, currency)}
          </AmountText>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {bill.group && <span className="font-semibold">{bill.group}</span>}
            {bill.group && createdLabel && <span aria-hidden="true">·</span>}
            {createdLabel && <span>{createdLabel}</span>}
          </div>
        </div>
      </header>

      <section className="bento-card rounded-3xl border bg-card p-6">
        <h2 className="text-lg font-bold">Paid by {bill.paidBy ?? "Unknown"}</h2>
        <ul className="mt-4 space-y-3">
          {bill.splits?.map((split) => (
            <li
              key={split.participant}
              className="flex items-center justify-between gap-3 rounded-xl bg-muted p-3"
            >
              <span className="font-semibold">{split.participant}</span>
              <span className="flex items-center gap-2">
                <AmountText>{formatCurrency(split.amount, currency)}</AmountText>
                <StatusBadge paid={split.participant === bill.paidBy} settled={split.settled} />
              </span>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-center text-sm text-muted-foreground">
        Read-only summary · shared securely with Splinzu
      </p>
    </main>
  );
}

/** The payer owes nobody, so their own share reads "Paid". */
function StatusBadge({ paid, settled }: { paid: boolean; settled: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-bold">
      {paid || settled ? (
        <>
          <CheckCircle2 className="size-3.5 text-primary" aria-hidden="true" />
          {paid ? "Paid" : "Settled"}
        </>
      ) : (
        <>
          <Circle className="size-3.5 text-muted-foreground" aria-hidden="true" />
          Unsettled
        </>
      )}
    </span>
  );
}
