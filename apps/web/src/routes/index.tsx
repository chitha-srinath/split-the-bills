import { computeNetBalanceSummary, isSelfParticipant, toGroupId } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  House,
  Plus,
  ListChecks,
  ShoppingBag,
  Users,
  Utensils,
  Zap,
} from "lucide-react";
import { AmountText } from "../components/amount-text";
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
    (bill.splits ?? [])
      .filter(
        (split) =>
          !split.settled &&
          split.amount > 0 &&
          isSelfParticipant(bill.paidBy?.trim() || bill.participants?.[0] || "", selfAliases) !==
            isSelfParticipant(split.participant, selfAliases),
      )
      .map((split) => ({ bill, split })),
  );
  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black">Bills &amp; active groups</h1>
          <p className="text-sm text-muted-foreground">Balances across your friend groups</p>
        </div>
        <div className="hidden gap-2 md:flex">
          <Link
            to="/groups/new"
            className="flex min-h-11 items-center gap-2 rounded-full bg-secondary px-4 font-bold"
          >
            <Users size={18} />
            Add group
          </Link>
          <Link
            to="/split"
            className="flex min-h-11 items-center gap-2 rounded-full bg-primary px-4 font-bold text-primary-foreground"
          >
            <Plus size={18} />
            Add bill item
          </Link>
        </div>
      </header>
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="flex flex-col justify-between gap-5 rounded-3xl bg-primary p-6 text-primary-foreground lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1 rounded-full bg-black/15 px-3 text-sm font-bold">
              Global Wallet ·
              <select
                aria-label="Display currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                className="min-h-11 rounded-full bg-transparent"
              >
                {supportedCurrencies.map((item) => (
                  <option key={item.code} className="bg-background text-foreground">
                    {item.code}
                  </option>
                ))}
              </select>
            </label>
            <span className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-accent-foreground">
              {summary.netAmount > 0 ? "Ahead" : summary.netAmount < 0 ? "Due" : "Settled"}
            </span>
          </div>
          <p className="text-sm font-semibold">Net balance</p>
          <AmountText className="block text-4xl font-black md:text-5xl">
            {summary.netAmount > 0 ? "+" : ""}
            {format(summary.netAmount)}
          </AmountText>
          <p className="text-sm font-semibold">
            Friends owe you {format(summary.owedToYou)} · You owe {format(summary.youOwe)}
          </p>
        </section>
        <div className="grid grid-cols-2 gap-3 md:hidden">
          <Link
            to="/scan"
            className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-secondary font-bold"
          >
            <ListChecks size={18} />
            Itemize bill
          </Link>
          <Link
            to="/split"
            className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary-container font-bold"
          >
            <Zap size={18} />
            Quick split
          </Link>
        </div>
        <section className="min-w-0 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-xl font-black">Active groups</h2>
            <Link
              to="/groups/new"
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-muted px-3 text-sm font-bold text-primary md:hidden"
            >
              <Users size={16} />
              Add group
            </Link>
          </div>
          {(groups.data ?? []).length === 0 ? (
            <p className="rounded-2xl bg-card p-6">No active groups yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {groups.data?.map((group, index) => {
                const Icon =
                  group.category === "Home"
                    ? House
                    : group.category === "Dining"
                      ? Utensils
                      : group.category === "Groceries"
                        ? ShoppingBag
                        : Users;
                return (
                  <Link
                    key={group.id}
                    to="/groups/$groupId"
                    params={{ groupId: group.id || toGroupId(group.name) }}
                    className={`flex min-w-0 flex-col items-start justify-between gap-4 rounded-3xl p-4 md:p-5 ${index % 2 ? "bg-secondary text-secondary-foreground" : "bg-primary-container"}`}
                  >
                    <div className="flex w-full flex-wrap items-center justify-between gap-1">
                      <Icon size={22} />
                      <span className="rounded-full bg-background/75 px-2 py-1 text-xs text-foreground">
                        {group.billCount} items
                      </span>
                    </div>
                    <h3 className="break-words text-lg font-black">{group.name}</h3>
                    <AmountText className="text-lg font-black">
                      {group.netBalanceDisplay > 0 ? "+" : ""}
                      {format(group.netBalanceDisplay)}
                    </AmountText>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <section>
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="text-xl font-black">Open bills &amp; friend IOUs</h2>
          <span className="text-sm font-semibold text-muted-foreground">{open.length} open</span>
        </div>
        {open.length === 0 ? (
          <p className="rounded-2xl bg-card p-6">Nothing open. Nice work.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {open.map(({ bill, split }) => {
              const owed = isSelfParticipant(bill.paidBy ?? "", selfAliases);
              return (
                <article
                  key={`${bill.id}-${split.participant}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4"
                >
                  <div className="flex gap-3">
                    {owed ? (
                      <ArrowDownLeft className="text-success" />
                    ) : (
                      <ArrowUpRight className="text-destructive" />
                    )}
                    <div>
                      <h3 className="font-bold">{bill.title}</h3>
                      <p className="text-sm text-muted-foreground">
                        {owed ? `${split.participant} owes you` : `You owe ${bill.paidBy}`} ·{" "}
                        {bill.group ?? "Ungrouped"} · {bill.category ?? "Other"} ·{" "}
                        {new Date(bill.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <AmountText>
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
                      className="min-h-11 rounded-full bg-primary px-4 font-bold text-primary-foreground"
                    >
                      Settle
                    </button>
                  </div>
                </article>
              );
            })}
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
