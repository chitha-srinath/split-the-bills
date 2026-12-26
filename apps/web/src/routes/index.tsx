import {
  canEditBill,
  computeNetBalanceSummary,
  convertCurrency,
  isOwnLedgerBill,
  roundToCurrency,
  selfAliasesFor,
  selfOpenShares,
  type Bill,
  type GroupSummary,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Plus, UserPlus } from "lucide-react";
import { AddFriendSheet } from "../components/add-friend-sheet";
import { AmountText } from "../components/amount-text";
import { ApproxNote, openCurrencies } from "../components/approx-note";
import { GroupCard } from "../components/group-card";
import { InitialsAvatar } from "../components/initials-avatar";
import { PageBell } from "../components/notification-bell";
import {
  Bone,
  EmptyState,
  ErrorState,
  ErrorToast,
  GroupGridSkeleton,
  LoadingState,
} from "../components/state-views";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { agoLabel } from "../lib/time";
import {
  billsQueryOptions,
  groupsQueryOptions,
  profileQueryOptions,
  useSettleBill,
} from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { showToast } from "../lib/toast";

export const Route = createFileRoute("/")({ component: DashboardPage });

const actionClass =
  "flex min-h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold lg:min-h-10 lg:px-4";

function DashboardPage() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const { currency, setCurrency, supportedCurrencies, format } = useCurrency();
  const { selfAliases } = useSelfAliases();
  const bills = useQuery({ ...billsQueryOptions(session?.user?.id) });
  const groups = useQuery({
    ...groupsQueryOptions(session?.user?.id, currency),
  });
  useQuery({ ...profileQueryOptions(session?.user?.id) });
  const settle = useSettleBill();
  if (sessionPending) return <DashboardSkeleton label="Loading your balances…" />;
  if (!session?.user?.id)
    return <p className="rounded-2xl bg-card p-6">Sign in to view your balances.</p>;
  if (bills.isPending || groups.isPending)
    return <DashboardSkeleton label="Loading your workspace…" />;
  if (bills.isError || groups.isError)
    return (
      <ErrorState
        title="Could not load your workspace"
        retrying={bills.isFetching || groups.isFetching}
        onRetry={() => {
          if (bills.isError) void bills.refetch();
          if (groups.isError) void groups.refetch();
        }}
      />
    );
  const billRows = bills.data ?? [];
  const userId = session.user.id;
  const ownSummary = computeNetBalanceSummary(
    billRows.filter((bill) => isOwnLedgerBill(bill, userId)),
    selfAliases,
    currency,
  );
  // Groups shared with you come as each group's net, which covers the bills you added there.
  const sharedNets = (groups.data ?? [])
    .filter((group) => group.role === "member")
    .map((group) => group.netBalanceDisplay);
  const total = (amounts: number[]) =>
    roundToCurrency(
      amounts.reduce((sum, amount) => sum + amount, 0),
      currency,
    );
  const summary = {
    ...ownSummary,
    netAmount: total([ownSummary.netAmount, ...sharedNets]),
    owedToYou: total([ownSummary.owedToYou, ...sharedNets.filter((net) => net > 0)]),
    youOwe: total([ownSummary.youOwe, ...sharedNets.filter((net) => net < 0).map((net) => -net)]),
  };
  // "Top amount you owe" first: your debts, largest first, then what friends owe you.
  const shown = ({ bill, split }: OpenShare) =>
    convertCurrency(split.amount, bill.currency ?? currency, currency);
  const open = billRows
    .flatMap((bill) => {
      const aliases = selfAliasesFor(bill, userId, selfAliases, groups.data ?? []);
      if (!aliases) return []; // you left that group
      return selfOpenShares(bill, aliases).map(({ split, owedToYou }) => ({
        bill,
        split,
        owedToYou,
      }));
    })
    .sort(
      (a, b) =>
        Number(a.owedToYou) - Number(b.owedToYou) || (a.owedToYou ? 0 : shown(b) - shown(a)),
    );
  const brandNew = billRows.length === 0 && (groups.data ?? []).length === 0;
  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24 lg:space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-4 max-md:sr-only">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            <span className="lg:hidden">Bills &amp; squads</span>
            <span className="max-lg:hidden">Bills &amp; active squads</span>
          </h1>
          <p className="text-sm text-muted-foreground max-lg:hidden">
            Real-time balances across your friend groups
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Brand-new accounts get these actions from the empty card instead. */}
          {!brandNew && (
            <div className="hidden gap-2 lg:flex">
              <Link
                to="/groups/new"
                className={`${actionClass} bg-primary text-primary-foreground`}
              >
                <UserPlus size={18} />
                Add group
              </Link>
              <AddFriendSheet triggerClassName={`${actionClass} bg-surface-container-high`} />
            </div>
          )}
          <PageBell />
        </div>
      </header>
      <div className="grid gap-6 lg:gap-4">
        {brandNew ? (
          <ZeroBalanceCard format={format} />
        ) : (
          <BalanceCard
            summary={summary}
            currencies={[
              ...open.map(({ bill }) => bill.currency),
              ...openCurrencies((groups.data ?? []).filter((group) => group.role === "member")),
            ]}
            currency={currency}
            onCurrency={setCurrency}
            supportedCurrencies={supportedCurrencies}
            format={format}
          />
        )}
        {brandNew ? (
          <EmptyState
            icon={<UserPlus size={32} aria-hidden="true" />}
            title="No groups or bills yet"
            body={
              <>
                <span className="md:hidden">
                  Create your first group to start splitting dinner, rent, or trips with friends.
                </span>
                <span className="max-md:hidden lg:hidden">
                  Start a group for dinners, shared rent, or weekend trips. Split equally or by
                  custom amounts in seconds.
                </span>
                <span className="max-lg:hidden">
                  Create your first group to track shared dinners, rent, or trips. Everyone stays in
                  sync with zero spreadsheets.
                </span>
              </>
            }
          >
            <Link
              to="/groups/new"
              className={`${actionClass} bg-primary text-primary-foreground shadow-card-rest`}
            >
              <Plus size={18} />
              Create group
            </Link>
            <Link to="/friends" className={`${actionClass} bg-surface-container`}>
              <UserPlus size={18} />
              Add friends
            </Link>
          </EmptyState>
        ) : (
          <RecentGroups groups={groups.data ?? []} format={format} />
        )}
      </div>
      {!brandNew && (
        <OpenBills
          open={open}
          userId={userId}
          sharedOpen={sharedNets.some((net) => net !== 0)}
          format={format}
          settling={settle.isPending}
          onSettle={(billId, participant) =>
            settle.mutate(
              { billId, participant, settled: true },
              {
                onSuccess: () =>
                  showToast("Marked as paid", {
                    label: "Undo",
                    onClick: () => settle.mutate({ billId, participant, settled: false }),
                  }),
              },
            )
          }
        />
      )}
      {settle.isError && (
        <ErrorToast
          title={settle.variables?.settled ? "Settle failed" : "Undo failed"}
          message={`Could not ${settle.variables?.settled ? "settle" : "reopen"} this bill. Check your connection.`}
          onRetry={() => settle.variables && settle.mutate(settle.variables)}
          onDismiss={() => settle.reset()}
        />
      )}
    </main>
  );
}

type CurrencyTools = ReturnType<typeof useCurrency>;
type OpenShare = ReturnType<typeof selfOpenShares>[number] & { bill: Bill };

function BalanceCard({
  summary,
  currencies,
  currency,
  onCurrency,
  supportedCurrencies,
  format,
}: {
  summary: ReturnType<typeof computeNetBalanceSummary>;
  /** Every currency behind the totals. */
  currencies: readonly (string | undefined)[];
  currency: string;
  onCurrency: CurrencyTools["setCurrency"];
  supportedCurrencies: CurrencyTools["supportedCurrencies"];
  format: CurrencyTools["format"];
}) {
  return (
    // --ring is the card's own purple, so focus rings inside it switch to the text colour.
    <section className="flex flex-col gap-4 rounded-3xl bg-primary p-6 [--ring:var(--primary-foreground)] text-primary-foreground shadow-card-elevated md:flex-row md:items-center md:justify-between lg:p-4">
      <div className="flex min-w-0 flex-col justify-between gap-4 lg:gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-1 rounded-full bg-black/20 px-3 text-xs font-semibold">
            Net balance ·
            <select
              aria-label="Display currency"
              value={currency}
              onChange={(event) => onCurrency(event.target.value)}
              className="min-h-9 rounded-full bg-transparent font-semibold"
            >
              {supportedCurrencies.map((item) => (
                <option key={item.code} className="bg-background text-foreground">
                  {item.code}
                </option>
              ))}
            </select>
          </label>
          <span className="rounded-full bg-success px-3 py-1 text-xs font-semibold text-success-foreground md:max-lg:hidden">
            {/* Stitch: "+$142.50 net" on mobile, a status word on web. */}
            <span className="lg:hidden">
              {summary.netAmount > 0 ? "+" : ""}
              {format(summary.netAmount)} net
            </span>
            <span className="max-lg:hidden">
              {summary.netAmount > 0 ? "Ahead" : summary.netAmount < 0 ? "Due" : "Settled"}
            </span>
          </span>
        </div>
        <div>
          <p className="font-display text-[32px] leading-9 font-extrabold tracking-tight tabular-nums">
            {summary.netAmount > 0 ? "+" : ""}
            {format(summary.netAmount)}
          </p>
          <p className="mt-1 text-sm">
            Friends owe you {format(summary.owedToYou)} · You owe {format(summary.youOwe)}
          </p>
          <ApproxNote currencies={currencies} currency={currency} className="mt-1 text-xs" />
        </div>
      </div>
      <dl className="hidden shrink-0 gap-2 lg:flex">
        <div className="rounded-2xl bg-black/20 px-4 py-2">
          <dt className="text-xs font-medium opacity-90">Owed to you</dt>
          <dd className="font-semibold tabular-nums">+{format(summary.owedToYou)}</dd>
        </div>
        <div className="rounded-2xl bg-black/20 px-4 py-2">
          <dt className="text-xs font-medium opacity-90">You owe</dt>
          <dd className="font-semibold tabular-nums">-{format(summary.youOwe)}</dd>
        </div>
      </dl>
      <div className="grid grid-cols-2 gap-3 md:w-64 md:grid-cols-1 lg:hidden">
        <Link to="/groups/new" className={`${actionClass} rounded-2xl bg-card text-foreground`}>
          <UserPlus size={18} />
          Add group
        </Link>
        <AddFriendSheet triggerClassName={`${actionClass} rounded-2xl bg-black/20`} />
      </div>
    </section>
  );
}

/** Brand-new accounts: a quiet zeroed summary, since the empty state below carries the actions. */
function ZeroBalanceCard({ format }: { format: CurrencyTools["format"] }) {
  const zero = format(0);
  return (
    <section className="flex flex-col gap-2 rounded-3xl border border-border/40 bg-surface-container-low p-6 md:flex-row md:items-center md:justify-between md:p-4">
      <div className="flex flex-col gap-2 md:gap-1">
        <div className="flex items-center justify-between gap-2">
          <h2 className="rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-muted-foreground md:bg-transparent md:p-0">
            Net balance
          </h2>
          <span className="text-xs font-semibold text-muted-foreground md:hidden">All settled</span>
        </div>
        <p className="font-display text-[32px] leading-9 font-extrabold tracking-tight tabular-nums">
          {zero}
        </p>
        <p className="text-sm text-muted-foreground md:hidden">No active balances yet</p>
      </div>
      <span className="hidden rounded-full bg-surface-container-high px-3 py-1 text-xs font-semibold text-muted-foreground md:inline lg:hidden">
        No active bills
      </span>
      <dl className="hidden gap-2 lg:flex">
        {["Owed to you", "You owe"].map((label) => (
          <div key={label} className="rounded-2xl border border-border/30 bg-card px-4 py-2">
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{zero}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function RecentGroups({
  groups,
  format,
}: {
  groups: GroupSummary[];
  format: CurrencyTools["format"];
}) {
  return (
    <section className="min-w-0">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold lg:text-base lg:font-semibold">
          Recent groups
        </h2>
        <div className="flex items-center gap-2">
          <Link
            to="/groups"
            className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border/40 bg-card px-3 text-xs font-semibold shadow-card-rest lg:bg-surface-container lg:text-primary lg:shadow-none"
          >
            Show all groups
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link
            to="/groups/new"
            className="hidden min-h-9 items-center gap-1 rounded-full bg-surface-container px-3 text-xs font-semibold text-primary md:inline-flex lg:hidden"
          >
            <UserPlus size={16} />
            Add group
          </Link>
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6">
          No active groups yet.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {groups.slice(0, 4).map((group) => (
            <GroupCard key={group.id} group={group} format={format} />
          ))}
        </div>
      )}
    </section>
  );
}

function OpenBills({
  open,
  userId,
  sharedOpen,
  format,
  settling,
  onSettle,
}: {
  open: OpenShare[];
  userId: string;
  /** A group shared with you still has a balance, from bills others added. */
  sharedOpen: boolean;
  format: CurrencyTools["format"];
  settling: boolean;
  onSettle: (billId: string, participant: string) => void;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="font-display text-xl font-bold lg:text-base lg:font-semibold">
          Top amount you owe &amp; IOUs
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold whitespace-nowrap text-muted-foreground">
            Tap to settle
          </span>
        </div>
      </div>
      {open.length === 0 ? (
        <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6">
          {sharedOpen
            ? "Nothing to settle here. Bills in shared groups are settled by whoever added them."
            : "Nothing open. Nice work."}
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {open.map(({ bill, split, owedToYou: owed }) => (
            <article
              key={`${bill.id}-${split.participant}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest lg:p-3"
            >
              <div className="flex min-w-0 flex-1 basis-44 items-center gap-3">
                <InitialsAvatar
                  name={owed ? split.participant : (bill.paidBy ?? "?")}
                  className="size-11 text-sm lg:size-10"
                />
                <div className="min-w-0">
                  <h3 className="font-display font-semibold">{bill.title}</h3>
                  <p className="text-sm text-muted-foreground">
                    {owed ? `${split.participant} owes you` : `You owe ${bill.paidBy}`} ·{" "}
                    {bill.group ?? agoLabel(bill.createdAt)}
                  </p>
                </div>
              </div>
              <div className="ml-auto flex items-center gap-2">
                {/* Rows you owe show the amount on the Pay button, as in Stitch. */}
                {(owed || !canEditBill(bill, userId)) && (
                  <AmountText
                    className={`text-sm font-medium ${owed ? "text-success" : "text-primary"}`}
                  >
                    {owed ? "+" : "-"}
                    {format(split.amount, bill.currency)}
                  </AmountText>
                )}
                {canEditBill(bill, userId) && (
                  <button
                    type="button"
                    aria-label={
                      owed
                        ? `Settle ${bill.title} for ${split.participant}`
                        : `Settle ${bill.title} with ${bill.paidBy}`
                    }
                    disabled={settling}
                    onClick={() => {
                      const amount = format(split.amount, bill.currency);
                      const share = owed ? `${split.participant}'s` : "your";
                      if (window.confirm(`Mark ${share} ${amount} for "${bill.title}" as paid?`))
                        onSettle(bill.id, split.participant);
                    }}
                    className="min-h-11 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground"
                  >
                    {/* The bill's own currency: a converted amount would be the wrong one to pay. */}
                    {owed ? "Settle" : `Pay ${format(split.amount, bill.currency)}`}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function DashboardSkeleton({ label }: { label: string }) {
  return (
    <LoadingState label={label}>
      <div className="space-y-2 max-md:hidden">
        <Bone className="h-7 w-72 max-w-full rounded-lg" />
        <Bone className="h-4 w-80 max-w-full rounded-full max-lg:hidden" />
      </div>
      <section className="flex flex-col gap-5 rounded-3xl bg-primary p-6 text-primary-foreground shadow-card-elevated md:flex-row md:items-center md:justify-between lg:p-4">
        <div className="space-y-4">
          <Bone className="h-6 w-32 rounded-full" />
          <Bone className="h-10 w-40 rounded-lg" />
          <Bone className="h-4 w-56 rounded-full" />
        </div>
        <div className="grid grid-cols-2 gap-3 md:w-64 md:grid-cols-1 lg:flex lg:w-auto">
          <Bone className="h-11 rounded-full lg:w-32" />
          <Bone className="h-11 rounded-full lg:w-32" />
        </div>
      </section>
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <Bone className="h-6 w-36 rounded-lg" />
          <Bone className="h-7 w-28 rounded-full" />
        </div>
        <GroupGridSkeleton count={4} className="lg:grid-cols-4" />
      </section>
      <section className="space-y-3">
        <Bone className="h-6 w-40 rounded-lg" />
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1].map((row) => (
            <div
              key={row}
              className="flex min-w-0 items-center gap-3 rounded-3xl border border-border/30 bg-surface-container-low p-4"
            >
              <Bone className="size-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Bone className="h-5 w-32 rounded-md" />
                <Bone className="h-4 w-48 max-w-full rounded-md" />
              </div>
              <Bone className="h-11 w-20 shrink-0 rounded-full" />
            </div>
          ))}
        </div>
      </section>
    </LoadingState>
  );
}
