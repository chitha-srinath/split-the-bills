import { calculateNetBalances, isSelfParticipant, type Bill } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AmountText } from "../components/amount-text";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { groupQueryOptions } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/groups/$groupId")({ component: GroupLedgerPage });
type Filter = "All" | "Owed to you" | "You owe";

function GroupLedgerPage() {
  const { groupId } = Route.useParams();
  const { data: session } = authClient.useSession();
  const { currency, format, convertAndFormat } = useCurrency();
  const { selfAliases } = useSelfAliases();
  const query = useQuery({ ...groupQueryOptions(session?.user?.id, groupId, currency) });
  const [filter, setFilter] = useState<Filter>("All");
  if (!groupId) return <p role="alert">Missing group.</p>;
  if (query.isPending)
    return <div className="grid min-h-72 place-items-center">Loading group ledger…</div>;
  if (query.isError)
    return (
      <p role="alert" className="rounded-2xl bg-destructive/10 p-6 text-destructive">
        Could not load this group.
      </p>
    );
  const detail = query.data;
  if (!detail?.group) return <p role="alert">Group not found.</p>;
  const groupBills = detail.bills;
  const visible = groupBills.filter(
    (bill) =>
      filter === "All" ||
      (filter === "Owed to you"
        ? isSelfParticipant(bill.paidBy ?? "", selfAliases)
        : (bill.splits ?? []).some(
            (split) => !split.settled && isSelfParticipant(split.participant, selfAliases),
          )),
  );
  const transfers = calculateNetBalances(groupBills);
  return (
    <main className="space-y-8 pb-24">
      <header className="rounded-3xl bg-card p-6">
        <p className="font-bold text-primary">Group trip ledger</p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">{detail.group.name}</h1>
            <p className="text-muted-foreground">
              {detail.group.members.map(initials).join(" · ")} · {detail.group.billCount} bills
            </p>
          </div>
          <div>
            <p className="text-sm">Total spend</p>
            <AmountText className="text-2xl">{format(detail.group.totalSpendDisplay)}</AmountText>
          </div>
        </div>
        <Link
          to="/split"
          className="mt-5 inline-flex min-h-11 items-center rounded-full bg-primary px-5 font-bold text-primary-foreground"
        >
          Add expense
        </Link>
      </header>
      <section>
        <h2 className="mb-3 text-xl font-black">Simplified debts</h2>
        {transfers.length === 0 ? (
          <p className="rounded-2xl bg-card p-5">Everyone is settled.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {transfers.map((transfer) => (
              <p
                key={`${transfer.currency}-${transfer.from}-${transfer.to}`}
                className="rounded-2xl bg-card p-4"
              >
                <b>{transfer.from}</b> → <b>{transfer.to}</b>
                <AmountText className="ml-2">
                  {convertAndFormat(transfer.amount, transfer.currency)}
                </AmountText>
              </p>
            ))}
          </div>
        )}
      </section>
      <section>
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Ledger filters">
          {(["All", "Owed to you", "You owe"] as const).map((value) => (
            <button
              key={value}
              onClick={() => setFilter(value)}
              aria-pressed={filter === value}
              className={`min-h-11 rounded-full px-4 font-bold ${filter === value ? "bg-primary text-primary-foreground" : "bg-card"}`}
            >
              {value}
            </button>
          ))}
        </div>
        {groupBills.length === 0 ? (
          <p className="rounded-2xl bg-card p-6">No expenses in this group yet.</p>
        ) : visible.length === 0 ? (
          <p className="rounded-2xl bg-card p-6">No expenses match this filter.</p>
        ) : (
          <div className="space-y-3">
            {visible.map((bill) => (
              <BillRow
                key={bill.id}
                bill={bill}
                aliases={selfAliases}
                formatAmount={convertAndFormat}
              />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}
function BillRow({
  bill,
  aliases,
  formatAmount,
}: {
  bill: Bill;
  aliases: readonly string[];
  formatAmount: (amount: number, currency: string) => string;
}) {
  const selfPaid = isSelfParticipant(bill.paidBy ?? "", aliases);
  const openSelf = (bill.splits ?? []).find(
    (split) => !split.settled && isSelfParticipant(split.participant, aliases),
  );
  return (
    <article className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4">
      <div>
        <p className="text-xs font-bold uppercase text-primary">{bill.category ?? "other"}</p>
        <h3 className="font-black">{bill.title}</h3>
        <p className="text-sm text-muted-foreground">
          Paid by {bill.paidBy ?? "Unknown"} · {new Date(bill.createdAt).toLocaleDateString()} ·{" "}
          {openSelf ? "You owe" : selfPaid ? "Owed to you" : "Settled"}
        </p>
      </div>
      <AmountText>{formatAmount(bill.totalAmount, bill.currency ?? "USD")}</AmountText>
    </article>
  );
}
