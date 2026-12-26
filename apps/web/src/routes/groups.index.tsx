import { canEditBill } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Search, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { ApproxNote, openCurrencies } from "../components/approx-note";
import { billBalance, BillRow } from "../components/bill-row";
import { GroupCard, isSettled } from "../components/group-card";
import { PageBell } from "../components/notification-bell";
import {
  Bone,
  EmptyState,
  ErrorState,
  GroupGridSkeleton,
  LoadingState,
} from "../components/state-views";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { billsQueryOptions, groupsQueryOptions } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

const filters = ["All", "Owed to you", "You owe", "Settled"] as const;
const sorts = {
  // The API lists groups in activity order, so "recent" keeps it as-is.
  recent: "Recent activity",
  balance: "Highest balance",
  name: "Alphabetical (A–Z)",
  items: "Most bill items",
} as const;

type View = { q: string; show: (typeof filters)[number]; sort: keyof typeof sorts };

export const Route = createFileRoute("/groups/")({
  // In the address, so Back from a group returns to the same list.
  // Every key is set, even to undefined: the router keeps the raw value of any key left out.
  validateSearch: (search: Record<string, unknown>): Partial<View> => ({
    q: typeof search.q === "string" ? search.q : undefined,
    show: filters.find((value) => value === search.show),
    sort: (Object.keys(sorts) as View["sort"][]).find((value) => value === search.sort),
  }),
  component: AllGroupsPage,
});

function AllGroupsPage() {
  const { data: session } = authClient.useSession();
  const { currency, format } = useCurrency();
  const groups = useQuery({
    ...groupsQueryOptions(session?.user?.id, currency),
  });
  const bills = useQuery({ ...billsQueryOptions(session?.user?.id) });
  const { selfAliases, isSelf } = useSelfAliases();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [view, setView] = useState<View>({
    q: search.q ?? "",
    show: search.show ?? "All",
    sort: search.sort ?? "recent",
  });
  const { q: query, show: filter, sort } = view;
  const changeView = (change: Partial<View>) => {
    const next = { ...view, ...change };
    setView(next);
    void navigate({
      to: "/groups",
      search: {
        q: next.q || undefined,
        show: next.show === "All" ? undefined : next.show,
        sort: next.sort === "recent" ? undefined : next.sort,
      },
      replace: true,
      resetScroll: false,
    });
  };
  if (groups.isPending)
    return (
      <LoadingState label="Loading your groups…">
        <div className="flex items-center gap-3">
          <Bone className="size-11 shrink-0 rounded-full lg:size-9" />
          <div className="space-y-1.5">
            <Bone className="h-7 w-40 rounded-lg" />
            <Bone className="h-4 w-64 max-w-full rounded-full" />
          </div>
        </div>
        <Bone className="h-20 rounded-3xl" />
        <GroupGridSkeleton count={6} className="lg:grid-cols-3" />
      </LoadingState>
    );
  // Not isError: a failed refresh keeps the groups already on screen.
  if (!groups.data)
    return (
      <ErrorState
        title="Could not load your groups"
        retrying={groups.isFetching}
        onRetry={() => void groups.refetch()}
      />
    );
  const all = groups.data;
  const active = all.filter((group) => !isSettled(group)).length;
  const needle = query.trim().toLowerCase();
  const matches = (name: string, net: number, settled: boolean) =>
    name.toLowerCase().includes(needle) &&
    (filter === "All" ||
      (filter === "Owed to you" ? net > 0 : filter === "You owe" ? net < 0 : settled));
  const ungrouped = (bills.data ?? []).filter((bill) => {
    const net = billBalance(bill, selfAliases);
    return !bill.group && matches(bill.title, net, net === 0);
  });
  const visible = all.filter((group) =>
    matches(group.name, group.netBalanceDisplay, isSettled(group)),
  );
  // Among debts, the biggest one is the highest balance.
  const size = (net: number) => (filter === "You owe" ? -net : net);
  if (sort === "balance")
    visible.sort((a, b) => size(b.netBalanceDisplay) - size(a.netBalanceDisplay));
  if (sort === "name")
    visible.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (sort === "items") visible.sort((a, b) => b.billCount - a.billCount);
  const field = "border bg-card shadow-card-rest";
  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24 lg:space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            aria-label="Back to groups & bills"
            className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-container lg:size-9"
          >
            <ArrowLeft size={18} />
          </Link>
          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight md:text-2xl">
              All groups
            </h1>
            <p className="text-sm text-muted-foreground">
              {active} active {active === 1 ? "group" : "groups"}
              <span className="max-md:hidden"> · Filter, sort, or create a new group</span>
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to="/groups/new"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-card-rest lg:min-h-10 lg:px-4"
          >
            <UserPlus size={18} />
            Create group
          </Link>
          <PageBell />
        </div>
      </header>
      <ApproxNote
        currencies={openCurrencies(all)}
        currency={currency}
        className="text-xs text-muted-foreground"
      />
      <section
        aria-label="Search, filter and sort groups"
        className="flex flex-wrap items-center gap-2 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest md:gap-3"
      >
        <label className="relative min-w-32 flex-1 md:max-w-sm">
          <span className="sr-only">Search groups</span>
          <Search
            size={18}
            aria-hidden="true"
            className="absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => changeView({ q: event.target.value })}
            placeholder="Search groups…"
            className={`min-h-11 w-full rounded-full pr-4 pl-9 text-sm lg:min-h-10 ${field} border-input`}
          />
        </label>
        {/* Stitch mobile: search and sort share a row, filters wrap below. */}
        <div
          className="flex flex-wrap gap-1 lg:gap-2 max-md:order-last max-md:basis-full"
          role="group"
          aria-label="Filter groups by balance"
        >
          {filters.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => changeView({ show: value })}
              aria-pressed={filter === value}
              className={`min-h-11 rounded-full px-3 text-xs font-semibold lg:min-h-9 lg:px-4 ${filter === value ? "bg-primary text-primary-foreground shadow-card-rest" : `${field} border-border/40`}`}
            >
              {value === "All" ? `All (${all.length})` : value}
            </button>
          ))}
        </div>
        <label className="flex shrink-0 items-center gap-2 text-xs font-medium text-muted-foreground md:ml-auto">
          <span className="max-lg:sr-only">Sort</span>
          <select
            value={sort}
            onChange={(event) => changeView({ sort: event.target.value as View["sort"] })}
            className={`min-h-11 rounded-full px-3 text-xs font-semibold text-foreground max-lg:w-36 lg:min-h-9 lg:px-4 ${field} border-input`}
          >
            {Object.entries(sorts).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </section>
      {all.length === 0 ? (
        <EmptyState
          icon={<Users size={32} aria-hidden="true" />}
          title="No groups yet"
          body="Create one to start splitting bills."
        >
          <Link
            to="/groups/new"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-card-rest"
          >
            <UserPlus size={18} />
            Create group
          </Link>
        </EmptyState>
      ) : visible.length + ungrouped.length === 0 ? (
        <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6">
          Nothing matches your search or filter.
        </p>
      ) : (
        [
          {
            title: "Your groups",
            list: visible.filter((group) => group.role !== "member"),
          },
          {
            title: "Shared with you",
            list: visible.filter((group) => group.role === "member"),
          },
        ].map(
          ({ title, list }) =>
            list.length > 0 && (
              <section key={title} className="space-y-3">
                <h2 className="font-display text-base font-semibold">{title}</h2>
                <div
                  className={`grid gap-3 lg:grid-cols-3 ${title === "Shared with you" ? "md:grid-cols-2" : "grid-cols-2"}`}
                >
                  {list.map((group) => (
                    <GroupCard key={group.id} group={group} format={format} showAge />
                  ))}
                </div>
              </section>
            ),
        )
      )}
      {/* These bills are on no group page, so this is the only place to edit or share them. */}
      {bills.isError && !bills.data && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          Could not load your bills without a group.
          <button
            type="button"
            disabled={bills.isFetching}
            onClick={() => void bills.refetch()}
            className="min-h-11 rounded-full px-3 font-semibold text-primary disabled:opacity-60"
          >
            Try again
          </button>
        </div>
      )}
      {ungrouped.length > 0 && (
        <section aria-labelledby="no-group-title" className="space-y-3">
          <h2 id="no-group-title" className="font-display text-base font-semibold">
            No group
          </h2>
          {ungrouped.map((bill) => (
            <BillRow
              key={bill.id}
              bill={bill}
              aliases={selfAliases}
              isSelf={isSelf}
              formatAmount={format}
              readOnly={false}
              canEdit={canEditBill(bill, session?.user?.id)}
            />
          ))}
        </section>
      )}
    </main>
  );
}
