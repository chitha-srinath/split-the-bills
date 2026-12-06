import { computeNetBalanceSummary, isSelfParticipant, toGroupId } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, ScanLine, Users } from "lucide-react";
import { AmountText } from "../components/amount-text";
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
  if (bills.isPending || groups.isPending)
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
    <main className="space-y-8 pb-24">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-bold text-primary">Home &amp; group balances</p>
          <h1 className="text-3xl font-black">Hey {session?.user?.name ?? "friend"}</h1>
        </div>
        <label className="text-sm font-bold">
          Display currency
          <select
            aria-label="Display currency"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            className="ml-2 min-h-11 rounded-full border bg-background px-3"
          >
            {supportedCurrencies.map((item) => (
              <option key={item.code}>{item.code}</option>
            ))}
          </select>
        </label>
      </header>
      <section className="rounded-3xl bg-primary p-7 text-primary-foreground">
        <p className="text-sm font-bold">Net balance</p>
        <AmountText className="block py-2 text-4xl font-black">
          {summary.netAmount > 0 ? "+" : ""}
          {format(summary.netAmount)}
        </AmountText>
        <p>
          {summary.netAmount > 0
            ? "You're ahead"
            : summary.netAmount < 0
              ? "You have payments due"
              : "All settled up"}
        </p>
        <div className="mt-5 grid grid-cols-3 gap-3 text-sm">
          <span>
            Owed to you
            <br />
            <b>{format(summary.owedToYou)}</b>
          </span>
          <span>
            You owe
            <br />
            <b>{format(summary.youOwe)}</b>
          </span>
          <span>
            Open bills
            <br />
            <b>{summary.openBillCount}</b>
          </span>
        </div>
      </section>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          to="/scan"
          className="flex min-h-16 items-center gap-3 rounded-2xl bg-card p-4 font-bold"
        >
          <ScanLine /> Scan receipt
        </Link>
        <Link
          to="/split"
          className="flex min-h-16 items-center gap-3 rounded-2xl bg-card p-4 font-bold"
        >
          <Users /> Quick split
        </Link>
      </div>
      <section>
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="text-xl font-black">Active groups</h2>
          <span className="text-sm font-semibold text-muted-foreground">See all</span>
        </div>
        {(groups.data ?? []).length === 0 ? (
          <p className="rounded-2xl bg-card p-6">No active squads yet.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {groups.data?.map((group) => (
              <Link
                key={group.id}
                to="/groups/$groupId"
                params={{ groupId: group.id || toGroupId(group.name) }}
                className="rounded-2xl bg-card p-5"
              >
                <h3 className="font-black">{group.name}</h3>
                <p className="text-sm text-muted-foreground">
                  {group.members
                    .map((member) =>
                      member
                        .trim()
                        .split(/\s+/)
                        .map((part) => part[0])
                        .join("")
                        .slice(0, 2)
                        .toUpperCase(),
                    )
                    .join(" · ")}{" "}
                  · {group.billCount} bills · {group.currencies.join(", ")}
                </p>
                <AmountText className="mt-3 block text-xl">
                  {format(group.totalSpendDisplay)}
                </AmountText>
              </Link>
            ))}
          </div>
        )}
      </section>
      <section>
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="text-xl font-black">Friend IOUs</h2>
          <span className="text-sm font-semibold text-muted-foreground">{open.length} open</span>
        </div>
        {open.length === 0 ? (
          <p className="rounded-2xl bg-card p-6">Nothing open. Nice work.</p>
        ) : (
          <div className="space-y-3">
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
