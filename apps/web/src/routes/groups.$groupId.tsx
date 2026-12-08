import { calculateNetBalances, isSelfParticipant, type Bill } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Receipt, Plus } from "lucide-react";
import { useState } from "react";
import { AmountText } from "../components/amount-text";
import { ShareBillSheet } from "../components/share-bill-sheet";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { groupQueryOptions } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/groups/$groupId")({ component: GroupLedgerPage });
type Filter = "All" | "Owed to you" | "You owe";

function GroupLedgerPage() {
  const { groupId } = Route.useParams();
  const { data: session } = authClient.useSession();
  const { currency, format } = useCurrency();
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
  const visible = groupBills.filter((bill) => {
    const balance = billBalance(bill, selfAliases);
    return filter === "All" || (filter === "Owed to you" ? balance > 0 : balance < 0);
  });
  const transfers = calculateNetBalances(groupBills);
  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/"
            className="mb-2 inline-flex items-center gap-1 rounded-full text-sm font-bold text-primary"
          >
            <ArrowLeft size={16} />
            Groups
          </Link>
          <h1 className="text-3xl font-black md:text-4xl">{detail.group.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {detail.group.billCount} bill items · Total spend{" "}
            {format(detail.group.totalSpendDisplay)}
          </p>
        </div>
        <Link
          to="/split"
          search={{ groupId: detail.group.id }}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 font-bold text-primary-foreground"
        >
          <Plus size={18} />
          Add bill
        </Link>
      </header>
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-secondary p-6 text-secondary-foreground">
        <div>
          <h2 className="font-bold">Group balance</h2>
          <AmountText className="mt-2 block text-3xl font-black">
            {detail.group.netBalanceDisplay > 0 ? "+" : ""}
            {format(detail.group.netBalanceDisplay)}
          </AmountText>
        </div>
        <div className="flex flex-wrap gap-1">
          {detail.group.members.map((member) => (
            <span
              key={member}
              title={member}
              aria-label={member}
              className="grid size-9 place-items-center rounded-full bg-card text-xs font-bold text-foreground"
            >
              {initials(member)}
            </span>
          ))}
        </div>
      </section>
      <section>
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Ledger filters">
          {(["All", "Owed to you", "You owe"] as const).map((value) => (
            <button
              key={value}
              type="button"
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
              <BillRow key={bill.id} bill={bill} aliases={selfAliases} formatAmount={format} />
            ))}
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-xl font-black">Simplified debt</h2>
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
                  {format(transfer.amount, transfer.currency)}
                </AmountText>
              </p>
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
function billBalance(bill: Bill, aliases: readonly string[]) {
  const selfPaid = isSelfParticipant(bill.paidBy?.trim() || bill.participants?.[0] || "", aliases);
  return (bill.splits ?? []).reduce((balance, split) => {
    if (split.settled || isSelfParticipant(split.participant, aliases) === selfPaid) return balance;
    return balance + (selfPaid ? split.amount : -split.amount);
  }, 0);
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
  const balance = billBalance(bill, aliases);
  return (
    <article className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-container text-primary">
          <Receipt size={20} />
        </span>
        <div>
          <p className="text-xs font-bold uppercase text-primary">{bill.category ?? "other"}</p>
          <h3 className="font-black">{bill.title}</h3>
          <p className="text-sm text-muted-foreground">
            {bill.paidBy ?? "Unknown"} paid {formatAmount(bill.totalAmount, bill.currency ?? "USD")}{" "}
            · {new Date(bill.createdAt).toLocaleDateString()} ·{" "}
            {balance < 0 ? "You owe" : balance > 0 ? "Owed to you" : "Settled"}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <AmountText className="font-black">
          {balance > 0 ? "+" : ""}
          {formatAmount(balance, bill.currency ?? "USD")}
        </AmountText>
        <ShareBillSheet bill={bill} />
      </div>
    </article>
  );
}
