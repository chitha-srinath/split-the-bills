import { computeNetBalanceSummary, selfOpenShares, toGroupId } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { House, ScanLine, ShoppingBag, UserPlus, Users, Utensils, Zap } from "lucide-react";
import { AmountText } from "../components/amount-text";
import { InitialsAvatar } from "../components/initials-avatar";
import { ShareBillSheet } from "../components/share-bill-sheet";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import {
  billsQueryOptions,
  groupsQueryOptions,
  profileQueryOptions,
  useSettleBill,
} from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/")({ component: DashboardPage });
export function DashboardPageExport() {
  return <DashboardPage />;
}

const actionClass =
  "flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold lg:min-h-10 lg:px-4";

function DashboardPage() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const { currency, setCurrency, supportedCurrencies, format, convertAndFormat } = useCurrency();
  const { selfAliases } = useSelfAliases();
  const bills = useQuery({ ...billsQueryOptions(session?.user?.id) });
  const groups = useQuery({ ...groupsQueryOptions(session?.user?.id, currency) });
  useQuery({ ...profileQueryOptions(session?.user?.id) });
  const settle = useSettleBill();
  if (sessionPending)
    return (
      <div className="grid min-h-72 place-items-center" aria-label="Loading dashboard">
        Loading your balances…
      </div>
    );
  if (!session?.user?.id)
    return <p className="rounded-2xl bg-card p-6">Sign in to view your balances.</p>;
  if (bills.isPending || groups.isPending) return <p role="status">Loading your workspace…</p>;
  if (bills.isError || groups.isError)
    return (
      <div role="alert" className="rounded-2xl bg-destructive/10 p-6 text-destructive">
        Could not load your workspace.
      </div>
    );
  const billRows = bills.data ?? [];
  const summary = computeNetBalanceSummary(billRows, selfAliases, currency);
  const open = billRows.flatMap((bill) =>
    selfOpenShares(bill, selfAliases).map(({ split, owedToYou }) => ({ bill, split, owedToYou })),
  );
  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24 lg:space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-4 max-md:sr-only">
        <div>
          <h1 className="font-display text-4xl font-bold tracking-tight lg:text-2xl">
            Bills &amp; active groups
          </h1>
          <p className="text-sm text-muted-foreground">
            Real-time multi-currency balances across your friend groups
          </p>
        </div>
        <div className="hidden gap-2 lg:flex">
          <Link to="/groups/new" className={`${actionClass} bg-primary text-primary-foreground`}>
            <UserPlus size={18} />
            Add group
          </Link>
          <Link to="/split" className={`${actionClass} bg-surface-container-high`}>
            <Zap size={18} />
            Add bill item
          </Link>
        </div>
      </header>
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start lg:gap-4">
        <section className="flex flex-col gap-4 rounded-3xl bg-primary p-6 text-primary-foreground shadow-card-elevated md:flex-row md:items-center md:justify-between lg:col-span-5 lg:min-h-40 lg:flex-col lg:items-stretch lg:p-4">
          <div className="flex min-w-0 flex-col justify-between gap-4 lg:min-h-32 lg:gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1 rounded-full bg-black/20 px-3 text-xs font-semibold">
                Global Wallet ·
                <select
                  aria-label="Display currency"
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value)}
                  className="min-h-9 rounded-full bg-transparent font-semibold"
                >
                  {supportedCurrencies.map((item) => (
                    <option key={item.code} className="bg-background text-foreground">
                      {item.code}
                    </option>
                  ))}
                </select>
              </label>
              <span className="rounded-full bg-success px-3 py-1 text-xs font-semibold text-success-foreground">
                {summary.netAmount > 0 ? "Ahead" : summary.netAmount < 0 ? "Due" : "Settled"}
              </span>
            </div>
            <div>
              <p className="sr-only">Net balance</p>
              <p className="font-display text-[32px] leading-9 font-extrabold tracking-tight tabular-nums">
                {summary.netAmount > 0 ? "+" : ""}
                {format(summary.netAmount)}
              </p>
              <p className="mt-1 text-sm">
                Friends owe you {format(summary.owedToYou)} · You owe {format(summary.youOwe)}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 md:w-64 md:grid-cols-1 lg:hidden">
            <Link to="/groups/new" className={`${actionClass} bg-card text-foreground`}>
              <UserPlus size={18} />
              Add group
            </Link>
            <Link to="/split" className={`${actionClass} bg-black/20`}>
              <Zap size={18} />
              Add bill
            </Link>
          </div>
        </section>
        <section className="min-w-0 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2 lg:mb-0">
            <h2 className="font-display text-xl font-bold lg:sr-only">Active groups</h2>
            <Link
              to="/groups/new"
              className="lg:hidden inline-flex min-h-9 items-center gap-1 rounded-full border border-border/40 bg-card px-3 text-xs font-semibold text-primary"
            >
              <UserPlus size={16} />
              Add group
            </Link>
          </div>
          {(groups.data ?? []).length === 0 ? (
            <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6">
              No active groups yet.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {groups.data?.map((group) => {
                const Icon =
                  group.category === "Home"
                    ? House
                    : group.category === "Dining"
                      ? Utensils
                      : group.category === "Groceries"
                        ? ShoppingBag
                        : Users;
                const net = group.netBalanceDisplay;
                return (
                  <Link
                    key={group.id}
                    to="/groups/$groupId"
                    params={{ groupId: group.id || toGroupId(group.name) }}
                    className="flex min-w-0 flex-col justify-between gap-4 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest transition-colors hover:bg-surface-container-lowest md:p-6 lg:gap-3 lg:p-4"
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${net < 0 ? "bg-primary/15 text-primary" : "bg-success/15 text-success"}`}
                      >
                        {group.billCount} {group.billCount === 1 ? "item" : "items"}
                      </span>
                      <Icon size={20} className="text-muted-foreground" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="break-words font-display text-base font-semibold md:text-xl md:font-bold lg:text-base lg:font-semibold">
                        {group.name}
                      </h3>
                      <AmountText
                        className={`mt-1 block text-sm font-semibold md:text-xl ${net > 0 ? "text-success" : net < 0 ? "text-primary" : "text-muted-foreground"}`}
                      >
                        {net > 0 ? "+" : ""}
                        {format(net)}
                      </AmountText>
                    </div>
                    <div className="flex -space-x-2">
                      {(group.members ?? []).slice(0, 4).map((member) => (
                        <InitialsAvatar
                          key={member}
                          name={member}
                          className="size-8 text-xs lg:size-7"
                        />
                      ))}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <section>
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="font-display text-xl font-bold">
            Open bills<span className="max-lg:hidden"> &amp; friend IOUs</span>
          </h2>
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-muted-foreground">{open.length} open</span>
            <Link
              to="/scan"
              className="inline-flex min-h-9 items-center gap-1 rounded-full bg-surface-container-high px-3 text-xs font-semibold"
            >
              <ScanLine size={16} aria-hidden="true" />
              Itemize a receipt
            </Link>
          </div>
        </div>
        {open.length === 0 ? (
          <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6">
            Nothing open. Nice work.
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {open.map(({ bill, split, owedToYou: owed }) => (
              <article
                key={`${bill.id}-${split.participant}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest lg:p-3"
              >
                <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                  <InitialsAvatar
                    name={owed ? split.participant : (bill.paidBy ?? "?")}
                    className="size-11 text-sm lg:size-10"
                  />
                  <div className="min-w-0">
                    <h3 className="font-display font-semibold">{bill.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      {owed ? `${split.participant} owes you` : `You owe ${bill.paidBy}`} ·{" "}
                      {bill.group ?? "Ungrouped"} · {bill.category ?? "Other"} ·{" "}
                      {new Date(bill.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <AmountText
                    className={`text-sm font-medium ${owed ? "text-success" : "text-primary"}`}
                  >
                    {owed ? "+" : "-"}
                    {convertAndFormat(split.amount, bill.currency ?? currency)}
                  </AmountText>
                  <ShareBillSheet bill={bill} variant="icon" />
                  <button
                    type="button"
                    aria-label={`Settle ${bill.title} for ${split.participant}`}
                    disabled={settle.isPending}
                    onClick={() =>
                      settle.mutate({
                        billId: bill.id,
                        participant: split.participant,
                        settled: true,
                      })
                    }
                    className="min-h-11 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground"
                  >
                    Settle
                  </button>
                </div>
              </article>
            ))}
            {settle.isError && (
              <p role="alert" className="text-destructive">
                Could not settle this bill.
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
