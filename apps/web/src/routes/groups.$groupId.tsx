import {
  selfOpenShares,
  type Bill,
  type GroupSummary,
  type NetTransfer,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  BedDouble,
  Car,
  Pencil,
  Plus,
  Receipt,
  ShoppingBag,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { AmountText } from "../components/amount-text";
import { BillPhotoStrip } from "../components/bill-photos";
import {
  GroupAccess,
  LeaveGroupMenu,
  SharedGroupBanner,
} from "../components/group-access";
import { Bone, ErrorState, LoadingState } from "../components/state-views";
import { agoLabel, dayLabel } from "../lib/time";
import { InitialsAvatar } from "../components/initials-avatar";
import { PageBell } from "../components/notification-bell";
import { ShareBillSheet } from "../components/share-bill-sheet";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { groupQueryOptions } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/groups/$groupId")({
  component: GroupLedgerPage,
});
type Filter = "All" | "Owed to you" | "You owe";

const categoryIcons: Record<string, LucideIcon> = {
  dining: Utensils,
  meal: Utensils,
  transit: Car,
  stays: BedDouble,
  utilities: Zap,
  groceries: ShoppingBag,
};

/** "Zoya owes you", "Kenji & Sora owe you", "You owe Rohan" — the Stitch balance sentence. */
export function balanceSentence(
  net: number,
  transfers: readonly { from: string; to: string }[],
  isSelf: (name: string) => boolean,
): string {
  const names = (list: string[]) => [...new Set(list)].join(" & ");
  if (net > 0) {
    const owers = transfers.filter((t) => isSelf(t.to)).map((t) => t.from);
    if (owers.length === 0) return "Friends owe you";
    return `${names(owers)} ${new Set(owers).size === 1 ? "owes" : "owe"} you`;
  }
  if (net < 0) {
    const owees = transfers.filter((t) => isSelf(t.from)).map((t) => t.to);
    return `You owe ${owees.length ? names(owees) : "friends"}`;
  }
  return "Everyone is settled";
}

function GroupLedgerPage() {
  const { groupId } = Route.useParams();
  const { data: session } = authClient.useSession();
  const { currency, format } = useCurrency();
  const own = useSelfAliases();
  const query = useQuery({
    ...groupQueryOptions(session?.user?.id, groupId, currency),
  });
  const [filter, setFilter] = useState<Filter>("All");
  if (!groupId) return <p role="alert">Missing group.</p>;
  if (query.isPending)
    return (
      <LoadingState label="Loading group ledger…">
        <div className="grid items-start gap-6 lg:grid-cols-[2fr_3fr] lg:gap-4">
          <Bone className="h-56 rounded-3xl" />
          <div className="space-y-2">
            <Bone className="h-11 w-64 max-w-full rounded-full" />
            {[0, 1, 2].map((row) => (
              <Bone key={row} className="h-20 rounded-3xl" />
            ))}
          </div>
        </div>
      </LoadingState>
    );
  if (query.isError)
    return (
      <ErrorState
        title="Could not load this group"
        retrying={query.isFetching}
        onRetry={() => void query.refetch()}
      />
    );
  const detail = query.data;
  if (!detail?.group) return <p role="alert">Group not found.</p>;
  // In a group shared with you, "you" is the member name the owner linked you to.
  const selfName =
    detail.group.role === "member" ? detail.group.selfName : undefined;
  const readOnly = selfName !== undefined;
  const selfAliases = readOnly ? [selfName] : own.selfAliases;
  const isSelf = readOnly ? (name: string) => name === selfName : own.isSelf;
  const groupBills = detail.bills;
  const visible = groupBills.filter((bill) => {
    const balance = billBalance(bill, selfAliases);
    return (
      filter === "All" || (filter === "Owed to you" ? balance > 0 : balance < 0)
    );
  });
  const transfers = detail.group.transfers;
  return (
    <main className="mx-auto grid max-w-5xl items-start gap-6 pb-24 lg:gap-4">
      <LedgerHeader
        group={detail.group}
        readOnly={readOnly}
        sentence={balanceSentence(
          detail.group.netBalanceDisplay,
          transfers,
          isSelf,
        )}
        format={format}
      />
      <div className="min-w-0 space-y-6 lg:space-y-4">
        <LedgerBills
          filter={filter}
          onFilter={setFilter}
          hasBills={groupBills.length > 0}
          visible={visible}
          aliases={selfAliases}
          isSelf={isSelf}
          format={format}
          readOnly={readOnly}
        />
        <SimplifiedDebt transfers={transfers} format={format} />
      </div>
    </main>
  );
}

type Format = ReturnType<typeof useCurrency>["format"];

function LedgerHeader({
  group,
  readOnly,
  sentence,
  format,
}: {
  group: GroupSummary;
  readOnly: boolean;
  sentence: string;
  format: Format;
}) {
  const net = group.netBalanceDisplay;
  const tone = net > 0 ? "text-success" : net < 0 ? "text-primary" : "";
  // Stitch member view: plain header, banner, then a separate balance card with the owner's avatar.
  if (readOnly)
    return (
      <header className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              to="/groups"
              aria-label="Back to all groups"
              className="grid size-10 shrink-0 place-items-center rounded-full border border-border/40 bg-surface-container shadow-card-rest"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </Link>
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-bold tracking-tight">
                {group.name}
              </h1>
              <p className="text-xs font-medium text-muted-foreground">
                Shared group · {group.members.length}{" "}
                {group.members.length === 1 ? "member" : "members"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LeaveGroupMenu group={group} />
            <PageBell />
          </div>
        </div>
        <SharedGroupBanner group={group} />
        <section className="flex items-center justify-between gap-3 rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated">
          <div className="min-w-0">
            <h2 className="text-xs font-medium text-muted-foreground">
              Your balance
            </h2>
            <p className={`mt-1 font-display text-xl font-bold ${tone}`}>
              {sentence} <AmountText>{format(Math.abs(net))}</AmountText>
            </p>
          </div>
          {group.ownerName && (
            <span
              role="img"
              aria-label={group.ownerName}
              title={group.ownerName}
            >
              <InitialsAvatar
                name={group.ownerName}
                className="size-10 text-xs"
              />
            </span>
          )}
        </section>
      </header>
    );
  return (
    <header className="flex flex-col gap-4 rounded-3xl border border-border/40 bg-card p-6 shadow-card-elevated lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-bold tracking-tight md:text-4xl lg:text-2xl">
            {group.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {group.billCount} bill items · Total spend{" "}
            {format(group.totalSpendDisplay)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* Stitch web moves the member avatars into the balance card. */}
          <MemberAvatars members={group.members} className="lg:hidden" />
          <AddBillLink groupId={group.id} className="max-lg:hidden" />
          <PageBell />
        </div>
      </div>
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/35 bg-surface-container-low p-3 lg:rounded-3xl lg:border-border/45 lg:bg-card lg:p-4 lg:shadow-card-elevated">
        <div className="min-w-0">
          <h2 className="text-xs font-medium text-muted-foreground">
            Group balance
          </h2>
          <p
            className={`font-display font-semibold ${tone} lg:flex lg:flex-col-reverse lg:gap-1`}
          >
            <span className="lg:font-body lg:text-sm lg:font-normal lg:text-muted-foreground">
              {sentence}
            </span>{" "}
            <AmountText className="lg:font-display lg:text-[32px] lg:leading-9 lg:font-extrabold lg:tracking-tight">
              {net > 0 && <span className="max-lg:hidden">+</span>}
              {format(Math.abs(net))}
            </AmountText>
          </p>
        </div>
        <AddBillLink groupId={group.id} className="lg:hidden" />
        <MemberAvatars members={group.members} className="max-lg:hidden" />
      </section>
      <GroupAccess group={group} />
    </header>
  );
}

function MemberAvatars({
  members,
  className,
}: {
  members: readonly string[];
  className: string;
}) {
  return (
    <div className={`flex -space-x-2 ${className}`}>
      {members.map((member) => (
        <span key={member} title={member} aria-label={member} role="img">
          <InitialsAvatar name={member} className="size-8 text-xs" />
        </span>
      ))}
    </div>
  );
}

function AddBillLink({
  groupId,
  className,
}: {
  groupId: string;
  className: string;
}) {
  return (
    <Link
      to="/split"
      search={{ groupId }}
      className={`inline-flex min-h-11 items-center gap-1 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-card-rest lg:min-h-10 ${className}`}
    >
      <Plus size={16} />
      Add bill
    </Link>
  );
}

function LedgerBills({
  filter,
  onFilter,
  hasBills,
  visible,
  aliases,
  isSelf,
  format,
  readOnly,
}: {
  filter: Filter;
  onFilter: (filter: Filter) => void;
  hasBills: boolean;
  visible: Bill[];
  aliases: readonly string[];
  isSelf: (name: string) => boolean;
  format: Format;
  readOnly: boolean;
}) {
  return (
    <section>
      {readOnly ? (
        <h2 className="mb-3 font-display text-lg font-semibold">
          Bills ({visible.length})
        </h2>
      ) : (
        <div
          className="mb-4 flex flex-wrap gap-2"
          role="group"
          aria-label="Ledger filters"
        >
          {(["All", "Owed to you", "You owe"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onFilter(value)}
              aria-pressed={filter === value}
              className={`min-h-11 rounded-full px-4 text-xs font-semibold ${filter === value ? "bg-primary text-primary-foreground shadow-card-rest" : "border border-border/45 bg-card shadow-card-rest"}`}
            >
              {value === "All" ? "All items" : value}
            </button>
          ))}
        </div>
      )}
      {!hasBills ? (
        <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6">
          No expenses in this group yet.
        </p>
      ) : visible.length === 0 ? (
        <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6">
          No expenses match this filter.
        </p>
      ) : (
        <div className="space-y-2">
          {visible.map((bill) => (
            <BillRow
              key={bill.id}
              bill={bill}
              aliases={aliases}
              isSelf={isSelf}
              formatAmount={format}
              readOnly={readOnly}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function SimplifiedDebt({
  transfers,
  format,
}: {
  transfers: readonly NetTransfer[];
  format: Format;
}) {
  return (
    <section>
      <h2 className="mb-3 font-display text-xl font-bold">Simplified debt</h2>
      {transfers.length === 0 ? (
        <p className="rounded-3xl border border-border/40 bg-surface-container-low p-5">
          Everyone is settled.
        </p>
      ) : (
        <div className="grid gap-2">
          {transfers.map((transfer) => (
            <p
              key={`${transfer.currency}-${transfer.from}-${transfer.to}`}
              className="flex items-center justify-between gap-2 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest"
            >
              <span className="font-semibold">
                {transfer.from} → {transfer.to}
              </span>
              <AmountText className="text-sm">
                {format(transfer.amount, transfer.currency)}
              </AmountText>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

function billBalance(bill: Bill, aliases: readonly string[]) {
  return selfOpenShares(bill, aliases).reduce(
    (balance, { split, owedToYou }) =>
      balance + (owedToYou ? split.amount : -split.amount),
    0,
  );
}

/** "Split 4 ways", "By percent", "Exact amounts" — how the bill was divided. */
export function splitLabel(
  bill: Pick<Bill, "splitMode" | "participants">,
): string {
  if (bill.splitMode === "percentage") return "By percent";
  if (bill.splitMode === "exact") return "Exact amounts";
  return `Split ${bill.participants.length} ways`;
}

function BillRow({
  bill,
  aliases,
  isSelf,
  formatAmount,
  readOnly,
}: {
  bill: Bill;
  aliases: readonly string[];
  isSelf: (name: string) => boolean;
  formatAmount: (amount: number, currency: string) => string;
  readOnly: boolean;
}) {
  const balance = billBalance(bill, aliases);
  const Icon = categoryIcons[bill.category ?? ""] ?? Receipt;
  return (
    <article className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest lg:p-3">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-surface-container-highest text-muted-foreground lg:size-9">
          <Icon size={20} aria-hidden="true" className="lg:size-[18px]" />
        </span>
        <div className="min-w-0">
          <h3 className="font-display font-semibold">{bill.title}</h3>
          <p className="text-sm text-muted-foreground">
            {bill.paidBy && isSelf(bill.paidBy)
              ? "You"
              : (bill.paidBy ?? "Someone")}{" "}
            paid {formatAmount(bill.totalAmount, bill.currency ?? "USD")} ·{" "}
            {splitLabel(bill)}
          </p>
        </div>
      </div>
      <div className="ml-auto flex items-center gap-3">
        <div className="text-right">
          <AmountText
            className={`block text-sm font-medium ${balance > 0 ? "text-success" : balance < 0 ? "text-primary" : ""}`}
          >
            {balance > 0 ? "+" : ""}
            {formatAmount(balance, bill.currency ?? "USD")}
          </AmountText>
          <time
            dateTime={bill.createdAt}
            className="text-xs font-medium text-muted-foreground"
          >
            {readOnly ? agoLabel(bill.createdAt) : dayLabel(bill.createdAt)}
          </time>
        </div>
        {!readOnly && (
          <>
            <Link
              to="/split"
              search={{ billId: bill.id }}
              aria-label={`Edit ${bill.title}`}
              title="Edit bill"
              className="grid size-11 place-items-center rounded-full bg-surface-container-high"
            >
              <Pencil size={16} aria-hidden="true" />
            </Link>
            <ShareBillSheet bill={bill} />
          </>
        )}
      </div>
      {bill.photos?.length ? (
        <div className="basis-full">
          <BillPhotoStrip billId={bill.id} photos={bill.photos} />
        </div>
      ) : null}
    </article>
  );
}
