import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Users } from "lucide-react";
import {
  computeSpendAnalytics,
  matchesAnalyticsRange,
  isOwnLedgerBill,
  photoOnBill,
  sameName,
  selfAliasesFor,
  type AnalyticsRange,
  type Bill,
  type SpendAnalyticsSummary,
} from "@bill-splitter/core";
import { useState } from "react";
import { AmountText } from "../components/amount-text";
import { ApproxNote } from "../components/approx-note";
import { CategoryDonut } from "../components/category-donut";
import { InitialsAvatar } from "../components/initials-avatar";
import { PageBell } from "../components/notification-bell";
import { EmptyState, ErrorState } from "../components/state-views";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { billsQueryOptions, groupsQueryOptions } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/stats")({ component: StatsPage });

const RANGE_LABELS = {
  month: "This month",
  quarter: "3 months",
  year: "", // the current year, e.g. "2026"
  all: "All time",
} as const satisfies Record<AnalyticsRange, string>;

export function analyticsRangeLabel(range: AnalyticsRange, now = new Date()): string {
  return range === "year" ? String(now.getFullYear()) : RANGE_LABELS[range];
}

/** The category card's period tag: the month itself ("Dec 2026") rather than "This month". */
export function categoryPeriodLabel(range: AnalyticsRange, now = new Date()): string {
  return range === "month"
    ? now.toLocaleDateString("en-US", { month: "short", year: "numeric" })
    : analyticsRangeLabel(range, now);
}

export function buildCategoryTotals(categories: SpendAnalyticsSummary["categories"]): {
  dining: number;
  transit: number;
  staysOther: number;
} {
  const totals = categories.reduce(
    (acc, entry) => {
      if (["dining", "meal", "groceries"].includes(entry.category)) {
        acc.dining += entry.amount;
      } else if (entry.category === "transit") {
        acc.transit += entry.amount;
      } else {
        acc.staysOther += entry.amount;
      }
      return acc;
    },
    { dining: 0, transit: 0, staysOther: 0 },
  );

  return {
    dining: Number(totals.dining.toFixed(6)),
    transit: Number(totals.transit.toFixed(6)),
    staysOther: Number(totals.staysOther.toFixed(6)),
  };
}

export function StatsPage() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const userId = session?.user?.id;
  const query = useQuery(billsQueryOptions(session?.user?.id, { includeShared: true }));
  // Bills in someone else's group need the groups, to know your name there; others only for photos.
  const hasShared = query.data?.some((bill) => !isOwnLedgerBill(bill, userId));
  const hasGroups = query.data?.some((bill) => bill.group);
  const groups = useQuery(groupsQueryOptions(hasGroups ? userId : undefined));
  const { currency, setCurrency, supportedCurrencies, format } = useCurrency();
  const { selfAliases } = useSelfAliases();
  const [range, setRange] = useState<AnalyticsRange>("month");

  if (sessionPending) {
    return (
      <main aria-busy="true" aria-label="Loading spend analytics" className="mx-auto max-w-5xl p-6">
        Loading analytics…
      </main>
    );
  }

  if (!userId) {
    return (
      <main role="status" className="mx-auto max-w-5xl rounded-3xl border bg-card p-6 text-center">
        <h1 className="text-2xl font-black">Spend Dashboard &amp; Analytics</h1>
        <p className="mt-2 text-muted-foreground">Sign in to view your spending trends.</p>
      </main>
    );
  }

  if (query.isPending || (hasShared && groups.isLoading)) {
    return (
      <main aria-busy="true" aria-label="Loading spend analytics" className="mx-auto max-w-5xl p-6">
        Loading analytics…
      </main>
    );
  }

  // Checks for data, not errors: a failed refresh keeps the numbers already on screen.
  if (!query.data || (hasShared && !groups.data)) {
    return (
      <main className="mx-auto max-w-5xl">
        <ErrorState
          title="Could not load your stats"
          onRetry={() => void (query.data ? groups : query).refetch()}
        />
      </main>
    );
  }

  const aliasesFor = (bill: Bill) => selfAliasesFor(bill, userId, selfAliases, groups.data ?? []);
  const bills = query.data.filter((bill) => aliasesFor(bill) !== null);
  if (!bills.length) {
    return (
      <main className="mx-auto max-w-5xl">
        <h1 className="sr-only">Spend stats</h1>
        <EmptyState
          icon={<BarChart3 size={32} aria-hidden="true" />}
          title="No bills yet"
          body="Add a bill to see where your money goes."
        >
          <Link
            to="/split"
            className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-card-rest"
          >
            Add bill
          </Link>
        </EmptyState>
      </main>
    );
  }

  const summary = computeSpendAnalytics(bills, range, (bill) => aliasesFor(bill) ?? [], currency);
  const categories = buildCategoryTotals(summary.categories);
  const partner = summary.topPartner;
  const partnerPhotos = new Set(
    partner &&
      bills
        .filter((bill) =>
          [bill.paidBy, ...bill.participants].some((name) => name && sameName(name, partner.name)),
        )
        .flatMap((bill) => photoOnBill(bill, partner.name, userId, groups.data ?? []) ?? []),
  );
  // Two people can share a name across groups; then neither photo is right.
  const partnerPhoto = partnerPhotos.size === 1 ? [...partnerPhotos][0] : null;

  return (
    <main className="mx-auto max-w-5xl space-y-6 lg:space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground md:hidden"
          >
            <BarChart3 className="size-5" />
          </span>
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight md:text-2xl">
              <span className="lg:hidden">Spend stats</span>
              <span className="hidden lg:inline">Spend Dashboard &amp; Analytics</span>
            </h1>
            <p className="mt-1 hidden text-sm text-muted-foreground lg:block">
              Category breakdown and squad split insights
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Analytics timeframe" className="flex flex-wrap gap-2">
            {(["month", "quarter", "year", "all"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={range === value}
                onClick={() => setRange(value)}
                className="min-h-11 rounded-full border border-border/45 bg-card px-3 text-xs font-medium shadow-card-rest md:min-h-9 md:border-transparent md:bg-surface-container md:shadow-none aria-pressed:border-transparent aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-pill"
              >
                {analyticsRangeLabel(value)}
              </button>
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-1 rounded-full bg-surface-container px-3 text-xs font-semibold max-md:hidden">
            <span className="sr-only">Display currency</span>
            <select
              aria-label="Display currency"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              className="min-h-11 bg-transparent font-semibold"
            >
              {supportedCurrencies.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.code} ({item.symbol})
                </option>
              ))}
            </select>
          </label>
          <PageBell />
        </div>
      </header>

      <ApproxNote
        currencies={bills
          .filter((bill) => matchesAnalyticsRange(bill.createdAt, range))
          .map((bill) => bill.currency)}
        currency={currency}
        className="text-xs text-muted-foreground"
      />
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        <section
          className="grid grid-cols-2 gap-3 lg:col-span-2 lg:row-start-1 lg:gap-4"
          aria-label="Spend summary"
        >
          <article className="@container flex h-full flex-col justify-between gap-2 rounded-3xl border border-border/45 bg-card p-4 shadow-card-elevated lg:justify-start lg:gap-1">
            <p className="text-xs font-medium text-muted-foreground">Total split</p>
            <p className="mt-1 font-display text-2xl font-bold tracking-tight tabular-nums md:text-[32px] md:leading-9 md:font-extrabold">
              <FittedAmount>{format(summary.totalSplit)}</FittedAmount>
            </p>
            <p className="text-xs font-medium text-success">
              <span>{summary.billCount}</span> {summary.billCount === 1 ? "bill" : "bills"} ·{" "}
              <span>{summary.groupCount}</span> {summary.groupCount === 1 ? "group" : "groups"}
            </p>
          </article>

          <article className="@container flex h-full flex-col justify-between gap-2 rounded-3xl border border-border/45 bg-card p-4 shadow-card-elevated lg:justify-start lg:gap-1">
            <p className="text-xs font-medium text-muted-foreground">Your share</p>
            <p className="mt-1 font-display text-2xl font-bold tracking-tight text-primary tabular-nums md:text-[32px] md:leading-9 md:font-extrabold">
              <FittedAmount>{format(summary.yourShare)}</FittedAmount>
            </p>
            <p className="text-xs font-medium text-muted-foreground">
              {summary.sharePercentage}% of group spend
            </p>
          </article>
        </section>

        <section className="space-y-4 rounded-3xl border border-border/40 bg-surface-container-low p-6 shadow-card-rest md:space-y-3 md:p-4 lg:col-span-3 lg:row-start-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold">
              <span className="lg:hidden">By category</span>
              <span className="hidden lg:inline">Spend by category</span>
            </h2>
            <span className="text-xs font-medium text-muted-foreground">
              {categoryPeriodLabel(range)}
            </span>
          </div>
          <CategoryDonut
            {...categories}
            className="grid items-center gap-4 sm:grid-cols-2 [&_svg]:mx-auto [&_svg]:size-36 lg:[&_svg]:size-40"
          />
          {/* Not in Stitch visually; screen readers still get the chart's amounts. */}
          <div className="sr-only">
            <h3>Category amounts</h3>
            <dl>
              <div>
                <dt>Dining &amp; Boba</dt>
                <dd>
                  <AmountText>{format(categories.dining)}</AmountText>
                </dd>
              </div>
              <div>
                <dt>Transit &amp; Rail</dt>
                <dd>
                  <AmountText>{format(categories.transit)}</AmountText>
                </dd>
              </div>
              <div>
                <dt>Stays, bills &amp; other</dt>
                <dd>
                  <AmountText>{format(categories.staysOther)}</AmountText>
                </dd>
              </div>
            </dl>
          </div>
        </section>
        <section className="flex flex-wrap items-center gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-6 shadow-card-rest lg:col-start-3 lg:row-start-1 lg:gap-2 lg:p-4">
          <PartnerBody partner={partner} photo={partnerPhoto} />
        </section>
      </div>
    </main>
  );
}

/** Shrinks a long amount to fit its card (an `@container`) on one line. Characters average under 0.6em wide. */
function FittedAmount({ children }: { children: string }) {
  return (
    <span
      className="whitespace-nowrap"
      style={{ fontSize: `min(1em, calc(100cqi / ${children.length * 0.6}))` }}
    >
      {children}
    </span>
  );
}

function PartnerBody({
  partner,
  photo,
}: {
  partner: SpendAnalyticsSummary["topPartner"];
  photo: string | null | undefined;
}) {
  if (!partner)
    return (
      <>
        <Users className="size-5 text-primary" aria-hidden="true" />
        <p className="font-display font-semibold">No partner data yet</p>
      </>
    );
  return (
    <>
      <InitialsAvatar name={partner.name} photo={photo} className="size-12 text-sm lg:size-10" />
      <div className="min-w-0 flex-1">
        <h2 className="text-xs font-medium text-muted-foreground">Top split partner</h2>
        <p className="flex flex-wrap gap-x-1 font-display text-base font-semibold">
          <span className="max-w-full truncate">{partner.name}</span>
          <span className="whitespace-nowrap">
            · {partner.billCount} {partner.billCount === 1 ? "bill" : "bills"}
          </span>
        </p>
      </div>
      {partner.settledPercentage !== null && (
        <p className="shrink-0 rounded-full bg-success/15 px-3 py-1 text-xs font-medium text-success lg:px-2">
          {partner.settledPercentage}% settled
        </p>
      )}
    </>
  );
}
