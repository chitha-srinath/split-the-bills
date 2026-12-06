import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, PieChart, Users } from "lucide-react";
import {
  computeSpendAnalytics,
  type AnalyticsRange,
  type SpendAnalyticsSummary,
} from "@bill-splitter/core";
import { useState } from "react";
import { AmountText } from "../components/amount-text";
import { CategoryDonut } from "../components/category-donut";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { billsQueryOptions } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/stats")({ component: StatsPage });

const RANGE_LABELS = {
  month: "This month",
  quarter: "3 months",
  all: "All time",
} as const satisfies Record<AnalyticsRange, string>;

export function analyticsRangeLabel(range: AnalyticsRange): string {
  return RANGE_LABELS[range];
}

export function buildCategoryTotals(categories: SpendAnalyticsSummary["categories"]): {
  dining: number;
  transit: number;
  staysOther: number;
} {
  const totals = categories.reduce(
    (acc, entry) => {
      if (entry.category === "dining" || entry.category === "meal") {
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
  const query = useQuery({ ...billsQueryOptions(session?.user?.id) });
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

  if (!session?.user?.id) {
    return (
      <main role="status" className="mx-auto max-w-5xl rounded-3xl border bg-card p-6 text-center">
        <h1 className="text-2xl font-black">Spend Dashboard &amp; Analytics</h1>
        <p className="mt-2 text-muted-foreground">Sign in to view your spending trends.</p>
      </main>
    );
  }

  if (query.isPending) {
    return (
      <main aria-busy="true" aria-label="Loading spend analytics" className="mx-auto max-w-5xl p-6">
        Loading analytics…
      </main>
    );
  }

  if (query.isError) {
    return (
      <main
        role="alert"
        className="mx-auto max-w-5xl rounded-3xl bg-destructive/10 p-6 text-destructive"
      >
        We couldn’t load your spending analytics.
      </main>
    );
  }

  if (!query.data?.length) {
    return (
      <main className="mx-auto max-w-5xl space-y-2 rounded-3xl border bg-card p-6">
        <h1 className="text-2xl font-black">Spend Dashboard &amp; Analytics</h1>
        <p className="text-muted-foreground">No bills yet. Add a split to see your trends.</p>
      </main>
    );
  }

  const summary = computeSpendAnalytics(query.data, range, selfAliases, currency);
  const categories = buildCategoryTotals(summary.categories);

  return (
    <main className="mx-auto max-w-5xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight">
            <span className="lg:hidden">Spend stats</span>
            <span className="hidden lg:inline">Spend Dashboard &amp; Analytics</span>
          </h1>
          <p className="mt-1 hidden text-muted-foreground lg:block">
            Category breakdown and squad split insights
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <span>Display currency</span>
          <select
            aria-label="Display currency"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            className="min-h-11 rounded-full border bg-background px-3 font-bold"
          >
            {supportedCurrencies.map((item) => (
              <option key={item.code} value={item.code}>
                {item.code} ({item.symbol})
              </option>
            ))}
          </select>
        </label>
      </header>

      <div role="group" aria-label="Analytics timeframe" className="flex flex-wrap gap-2">
        {(["month", "quarter", "all"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={range === value}
            onClick={() => setRange(value)}
            className="min-h-11 rounded-full border px-4 font-semibold aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {analyticsRangeLabel(value)}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[5fr_7fr]">
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-1" aria-label="Spend summary">
          <article className="bento-card rounded-3xl bg-primary-container p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <p>Total split</p>
              <BarChart3 className="size-4 text-primary" aria-hidden="true" />
            </div>
            <AmountText className="mt-2 block text-2xl font-black">
              {format(summary.totalSplit)}
            </AmountText>
            <p className="mt-1 text-xs text-muted-foreground">
              <span>{summary.billCount}</span> bills · <span>{summary.currencyCount}</span>{" "}
              currencies
            </p>
          </article>

          <article className="bento-card rounded-3xl bg-secondary p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <p>Your share</p>
              <PieChart className="size-4 text-primary" aria-hidden="true" />
            </div>
            <AmountText className="mt-2 block text-2xl font-black">
              {format(summary.yourShare)}
            </AmountText>
            <p className="mt-1 text-xs text-muted-foreground">
              {summary.sharePercentage}% of group spend
            </p>
          </article>
        </section>

        <section className="bento-card rounded-3xl bg-surface-container p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="space-y-4">
            <h2 className="text-xl font-bold">Category breakdown</h2>
            <CategoryDonut
              {...categories}
              className="flex flex-wrap items-center justify-evenly gap-6 py-4 [&_svg]:size-36 md:[&_svg]:size-48"
            />
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold">Category amounts</summary>
              <dl className="mt-3 grid gap-2 text-sm">
                <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2">
                  <dt className="font-semibold">Dining</dt>
                  <dd>
                    <AmountText>{format(categories.dining)}</AmountText>
                  </dd>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2">
                  <dt className="font-semibold">Transit</dt>
                  <dd>
                    <AmountText>{format(categories.transit)}</AmountText>
                  </dd>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2">
                  <dt className="font-semibold">Stays/Other</dt>
                  <dd>
                    <AmountText>{format(categories.staysOther)}</AmountText>
                  </dd>
                </div>
              </dl>
            </details>
          </div>
        </section>
        <section className="rounded-3xl bg-surface-container p-5">
          <div className="flex items-center gap-2">
            <Users className="size-5 text-primary" aria-hidden="true" />
            <h2 className="text-xl font-bold">Top split partner</h2>
          </div>
          <p className="mt-4 text-lg font-semibold">
            {summary.topPartner
              ? `${summary.topPartner.name} · ${summary.topPartner.billCount} ${summary.topPartner.billCount === 1 ? "bill" : "bills"}`
              : "No partner data yet"}
          </p>
        </section>
      </div>
    </main>
  );
}
