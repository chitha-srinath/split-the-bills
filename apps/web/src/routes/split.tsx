import {
  BILL_CATEGORIES,
  SUPPORTED_CURRENCIES,
  billCategorySchema,
  isBillsSharedGroup,
  sameName,
  type Bill,
  type BillCategory,
  type GroupSummary,
  type SplitMode,
  type SupportedCurrencyCode,
  remainingText,
  type FormatAmount,
  groupValue,
  missingGroupError,
} from "@bill-splitter/core";
import { createBillForm } from "@bill-splitter/core/bill-form";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useBlocker, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, LocateFixed, UserRoundPlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { useCurrency } from "../hooks/use-currency";
import { useGoBack } from "../hooks/use-go-back";
import { useSettle } from "../hooks/use-settle";
import { authClient } from "../lib/auth-client";
import {
  ApiError,
  billQueryOptions,
  groupsQueryOptions,
  useAddBillPhoto,
  useCreateBill,
  useDeleteBill,
  useRemoveBillPhoto,
  useUpdateBill,
} from "../lib/api-client";
import { ShareBillSheet } from "../components/share-bill-sheet";
import { ErrorState, GroupNoAccess, NoAccess } from "../components/state-views";
import { showToast } from "../lib/toast";
import { BillPhotoPicker } from "../components/bill-photos";

export const Route = createFileRoute("/split")({
  validateSearch: (search: Record<string, unknown>): { groupId?: string; billId?: string } => ({
    ...(typeof search.groupId === "string" ? { groupId: search.groupId } : {}),
    ...(typeof search.billId === "string" ? { billId: search.billId } : {}),
  }),
  component: SplitRoute,
});

const useBillForm = createBillForm({
  react: { useEffect, useState },
  useCreateBill,
  useUpdateBill,
  useAddBillPhoto,
  useRemoveBillPhoto,
  confirmReopen: (names) =>
    window.confirm(
      `Saving this marks these shares as unpaid again: ${names.join(", ")}. Save anyway?`,
    ),
  showToast,
});

function SplitRoute() {
  const { groupId, billId } = Route.useSearch();
  const { data: session } = authClient.useSession();
  const groups = useQuery(groupsQueryOptions(session?.user?.id));
  const bill = useQuery(billQueryOptions(session?.user?.id, billId));
  if (billId && bill.isPending) return <p role="status">Loading bill…</p>;
  if (billId && !bill.data)
    return bill.error instanceof ApiError && bill.error.status === 404 ? (
      <NoAccess
        title="Can't open this bill"
        body="Only people who can edit this bill can open it here, or it no longer exists."
      />
    ) : (
      <ErrorState
        title="Could not load this bill"
        retrying={bill.isFetching}
        onRetry={() => void bill.refetch()}
      />
    );
  const sharedOwner = bill.data?.groupOwnerId;
  const inSharedGroup = Boolean(sharedOwner && sharedOwner !== session?.user?.id);
  if ((groupId || inSharedGroup) && groups.isLoading) return <p role="status">Loading group…</p>;
  const selected = groups.data?.find((group) =>
    bill.data ? inSharedGroup && isBillsSharedGroup(group, bill.data) : group.id === groupId,
  );
  // Without its group, saving would silently move the bill out of it.
  if ((groupId || inSharedGroup) && !selected)
    return groups.isError ? (
      <ErrorState
        title="Could not load this group"
        retrying={groups.isFetching}
        onRetry={() => void groups.refetch()}
      />
    ) : (
      <GroupNoAccess />
    );
  return (
    <SplitPage
      key={`${groupId ?? ""}:${billId ?? ""}`}
      groups={groups.data}
      initialGroup={selected}
      editing={billId ? bill.data : undefined}
    />
  );
}

export function SplitPage({
  groups = [],
  initialGroup,
  editing,
}: {
  groups?: GroupSummary[];
  initialGroup?: GroupSummary;
  /** The bill being edited; without it the page adds a new bill. */
  editing?: Bill;
}) {
  const navigate = useNavigate();
  const goBack = useGoBack();
  const { creatorName, isSelf } = useSelfAliases();
  const { currency: preferredCurrency, format } = useCurrency();
  const deleteBill = useDeleteBill();
  const form = useBillForm({
    groups,
    initialGroup,
    editing,
    creatorName,
    isSelf,
    preferredCurrency,
    format,
  });
  const {
    currency,
    mode,
    total,
    formError,
    participants,
    paidBy,
    formatAmount,
    saving,
    savedBill,
  } = form;
  // Set once the bill is deleted: there is nothing left to lose.
  const leaving = useRef(false);
  const losesWork = () => !leaving.current && (saving || form.unsaved);
  useBlocker({
    // Signed out elsewhere: the login page must open, as nothing here could be saved anyway.
    shouldBlockFn: ({ next }) =>
      next.pathname !== "/auth" &&
      losesWork() &&
      !window.confirm(
        saving
          ? "This bill is still being saved. Leave anyway?"
          : "Leave without saving? What you typed will be lost.",
      ),
    enableBeforeUnload: losesWork,
  });
  const removeBill = () => {
    if (!editing || !window.confirm(`Delete "${editing.title}"? This can't be undone.`)) return;
    form.setError("");
    deleteBill.mutate(editing.id, {
      onSuccess: () => {
        leaving.current = true;
        goBack();
      },
      onError: (c) => form.setError(c.message),
    });
  };
  const symbol = SUPPORTED_CURRENCIES[currency].symbol;
  return (
    <main className="split-page">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.submit();
        }}
      >
        <SplitHeader
          symbol={symbol}
          editing={Boolean(editing)}
          onBack={() => (editing ? goBack() : void navigate({ to: "/" }))}
        />
        <BillDetailsCard
          currency={currency}
          onCurrency={form.setCurrency}
          amount={form.amount}
          onAmount={form.setAmount}
          title={form.title}
          onTitle={form.setTitle}
          group={form.group}
          onGroup={form.pickGroup}
          groups={groups}
          category={form.category}
          onCategory={form.setCategory}
        />
        <BillPhotoPicker
          billId={form.photoBillId}
          stored={form.storedPhotos}
          onRemoveStored={(photoId) => void form.removeStoredPhoto(photoId)}
          added={form.newPhotos}
          onAdded={form.setNewPhotos}
        />
        <PayerModeCard
          participants={participants}
          paidBy={paidBy}
          onPayer={form.setPaidBy}
          totalText={formError ? formatAmount(total) : `Matches ${formatAmount(total)} · 100%`}
          matches={!formError}
          mode={mode}
          onMode={form.setMode}
          onSplitBy={form.switchTo}
          symbol={symbol}
        />
        <ParticipantsSection
          participants={participants}
          paidBy={paidBy}
          mode={mode}
          remainingText={remainingText(mode, total, form.exactSum, form.percentSum, formatAmount)}
          draft={form.memberDraft}
          onDraft={form.setMemberDraft}
          onAdd={form.addMember}
          values={form.values}
          onShare={form.setShare}
          shareOf={form.shareOf}
          percentShareOf={form.percentShareOf}
          formatAmount={formatAmount}
          onRemove={form.removeMember}
        />
        {editing && <PaidBackSection bill={editing} format={format} />}
        {savedBill && (
          // The "Bill added/updated" toast announces success; only the share action stays inline.
          <div className="flex flex-wrap items-center gap-3">
            <ShareBillSheet bill={savedBill} />
          </div>
        )}
        {editing && (
          <button
            type="button"
            onClick={removeBill}
            disabled={saving || deleteBill.isPending}
            className="min-h-11 rounded-full border border-destructive px-4 text-sm font-semibold text-destructive"
          >
            {deleteBill.isPending ? "Deleting…" : "Delete bill"}
          </button>
        )}
        <SplitDock
          error={form.error}
          formError={form.amount ? formError : ""}
          mode={mode}
          symbol={symbol}
          count={participants.length}
          total={total}
          formatAmount={formatAmount}
          saving={saving}
          disabled={saving || Boolean(formError)}
          editing={Boolean(editing)}
        />
      </form>
    </main>
  );
}

function SplitHeader({
  onBack,
  editing,
  symbol,
}: {
  onBack: () => void;
  editing: boolean;
  symbol: string;
}) {
  return (
    <header className="split-header">
      <button type="button" aria-label="Back" onClick={onBack}>
        <ArrowLeft size={20} />
      </button>
      <div>
        <h1>
          {editing ? (
            "Edit bill"
          ) : (
            <>
              <span className="md:hidden">New expense</span>
              <span className="max-md:hidden">Add bill &amp; split</span>
            </>
          )}
        </h1>
        <p>
          <span className="md:hidden">Split a bill</span>
          <span className="max-md:hidden lg:hidden">
            Split equally or unequally by percentage (%) or amount ({symbol})
          </span>
          <span className="max-lg:hidden">
            Select who paid and split equally or unequally by amount or percentage
          </span>
        </p>
      </div>
    </header>
  );
}

function BillDetailsCard({
  currency,
  onCurrency,
  amount,
  onAmount,
  title,
  onTitle,
  group,
  onGroup,
  groups,
  category,
  onCategory,
}: {
  currency: SupportedCurrencyCode;
  onCurrency: (code: SupportedCurrencyCode) => void;
  amount: string;
  onAmount: (value: string) => void;
  title: string;
  onTitle: (value: string) => void;
  group: string;
  onGroup: (value: string) => void;
  groups: GroupSummary[];
  category: BillCategory;
  onCategory: (category: BillCategory) => void;
}) {
  return (
    <section className="split-card amount-card">
      <div className="split-label-row">
        <span>Amount</span>
        <label className="currency-pill">
          <LocateFixed size={15} aria-hidden="true" />
          <span className="max-sm:sr-only">Local currency</span>
          <select
            aria-label="Currency"
            value={currency}
            onChange={(e) => onCurrency(e.target.value as SupportedCurrencyCode)}
          >
            {Object.keys(SUPPORTED_CURRENCIES).map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="amount-input">
        <span>{SUPPORTED_CURRENCIES[currency].symbol}</span>
        <input
          aria-label="Amount"
          inputMode="decimal"
          placeholder="0.00"
          value={amount}
          onChange={(e) => onAmount(e.target.value)}
        />
      </label>
      <label className="split-field">
        <span>Description</span>
        <input
          aria-label="Description"
          placeholder="What was this for?"
          value={title}
          onChange={(e) => onTitle(e.target.value)}
        />
      </label>
      <div className="split-grid">
        <label className="split-field">
          <span>Group (optional)</span>
          <div className="select-wrap">
            <select
              aria-label="Squad selector"
              value={group}
              onChange={(e) => onGroup(e.target.value)}
            >
              <option value="">No group</option>
              {/* Without its own option the box would read "No group" while the lost one is still picked. */}
              {missingGroupError(group, groups, true) && (
                <option value={group}>Unavailable group</option>
              )}
              {groups.map((item) => (
                <option key={item.id} value={groupValue(item)}>
                  {item.role === "member"
                    ? `${item.name} (${item.ownerName ?? "shared"})`
                    : item.name}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </div>
        </label>
        <label className="split-field">
          <span>Category</span>
          <div className="select-wrap">
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => {
                const p = billCategorySchema.safeParse(e.target.value);
                if (p.success) onCategory(p.data);
              }}
            >
              {BILL_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c[0].toUpperCase() + c.slice(1)}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </div>
        </label>
      </div>
    </section>
  );
}

function PayerModeCard({
  participants,
  paidBy,
  onPayer,
  totalText,
  matches,
  mode,
  onMode,
  onSplitBy,
  symbol,
}: {
  participants: string[];
  paidBy: string;
  onPayer: (name: string) => void;
  totalText: string;
  /** The shares add up to the bill, so the total shows as a green badge. */
  matches: boolean;
  mode: SplitMode;
  onMode: (mode: SplitMode) => void;
  onSplitBy: (mode: "exact" | "percentage") => void;
  symbol: string;
}) {
  return (
    <section className="split-card mode-card">
      <div className="split-label-row">
        <h2>Who paid</h2>
        {/* Only the phone Stitch screen has this badge; wider screens rely on the chips. */}
        <span className="md:hidden">
          <span className="payer-pill">Paid by {paidBy}</span>
        </span>
      </div>
      <div className="payer-chips" role="group" aria-label="Paid by">
        {participants.map((name) => (
          <button
            type="button"
            aria-pressed={name === paidBy}
            onClick={() => onPayer(name)}
            key={name}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="split-label-row split-type-row">
        <h2>Split type</h2>
        <span className={matches ? "split-total split-matches" : "split-total"}>{totalText}</span>
      </div>
      <div className="mode-tabs">
        {(["Equal", "Unequal"] as const).map((v) => {
          const on = (v === "Equal") === (mode === "equal");
          return (
            <button
              type="button"
              aria-pressed={on}
              className={on ? "active" : ""}
              key={v}
              onClick={() => !on && onMode(v === "Equal" ? "equal" : "exact")}
            >
              {v}
            </button>
          );
        })}
      </div>
      {mode !== "equal" && (
        <div className="mode-tabs" role="group" aria-label="Split by">
          {(["percentage", "exact"] as const).map((v) => (
            <button
              type="button"
              aria-pressed={mode === v}
              className={mode === v ? "active" : ""}
              key={v}
              onClick={() => onSplitBy(v)}
            >
              {v === "exact" ? `Amount (${symbol})` : "Percentage (%)"}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function ParticipantsSection({
  participants,
  paidBy,
  mode,
  remainingText,
  draft,
  onDraft,
  onAdd,
  values,
  onShare,
  shareOf,
  percentShareOf,
  formatAmount,
  onRemove,
}: {
  participants: string[];
  paidBy: string;
  mode: SplitMode;
  remainingText: string;
  draft: string;
  onDraft: (value: string) => void;
  onAdd: () => void;
  values: Record<string, string>;
  onShare: (name: string, value: string) => void;
  shareOf: (name: string) => number;
  percentShareOf: (name: string) => number;
  formatAmount: FormatAmount;
  onRemove: (name: string) => void;
}) {
  return (
    <section className="participants-section">
      <div className="participants-heading">
        <h2>Members ({participants.length})</h2>
        <span>{remainingText}</span>
      </div>
      <div className="add-participant">
        <input
          aria-label="Add participant"
          maxLength={100}
          value={draft}
          placeholder="Member name"
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onAdd();
            }
          }}
        />
        <button type="button" onClick={onAdd}>
          <UserRoundPlus size={16} /> Add
        </button>
      </div>
      {participants.map((p) => (
        <div className="participant-row" key={p}>
          <div className="avatar">
            {p
              .split(" ")
              .map((x) => x[0])
              .join("")}
          </div>
          <div className="participant-name">
            <strong>{p}</strong>
            <span className={p === paidBy ? "paid" : undefined}>
              {p === paidBy ? "Paid" : "Owes"}
            </span>
          </div>
          {mode !== "equal" && (
            <input
              aria-label={`${p} ${mode === "exact" ? "amount" : "percentage"}`}
              value={values[p] ?? ""}
              onChange={(e) => onShare(p, e.target.value)}
            />
          )}
          <span className="member-share">{percentShareOf(p)}%</span>
          <span className="participant-amount">{formatAmount(shareOf(p))}</span>
          <button
            type="button"
            aria-label={`Remove ${p}`}
            className="grid size-11 place-items-center rounded-full text-muted-foreground"
            onClick={() => onRemove(p)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
    </section>
  );
}

/** Who has paid back the saved bill: the only place to settle a debt between two others, or to reopen a share later. */
function PaidBackSection({
  bill,
  format,
}: {
  bill: Bill;
  format: ReturnType<typeof useCurrency>["format"];
}) {
  const { settle, settling, errorToast } = useSettle();
  const paidBy = bill.paidBy ?? "";
  const shares = (bill.splits ?? []).filter(
    ({ participant, amount }) => amount > 0 && !sameName(participant, paidBy),
  );
  if (shares.length === 0) return null;
  return (
    <section className="participants-section" aria-labelledby="paid-back-title">
      <div className="participants-heading">
        <h2 id="paid-back-title">Paid back to {paidBy}</h2>
        <span>As last saved</span>
      </div>
      {shares.map(({ participant, amount, settled }) => {
        const owed = format(amount, bill.currency);
        const label = settled ? "Reopen" : "Mark as paid";
        return (
          <div className="participant-row" key={participant}>
            <div className="participant-name">
              <strong>{participant}</strong>
              <span className={settled ? "paid" : undefined}>
                {settled ? `Paid ${owed}` : `Owes ${owed}`}
              </span>
            </div>
            <button
              type="button"
              aria-label={`${label}: ${participant}`}
              disabled={settling}
              onClick={() => {
                if (
                  settled ||
                  window.confirm(`Mark ${participant}'s ${owed} for "${bill.title}" as paid?`)
                )
                  settle({
                    billId: bill.id,
                    participant,
                    amount,
                    currency: bill.currency,
                    paidBy: bill.paidBy,
                    settled: !settled,
                  });
              }}
              className="min-h-11 shrink-0 rounded-full bg-surface-container px-4 text-sm font-semibold"
            >
              {label}
            </button>
          </div>
        );
      })}
      {errorToast}
    </section>
  );
}

function SplitDock({
  error,
  formError,
  mode,
  symbol,
  count,
  total,
  formatAmount,
  saving,
  disabled,
  editing,
}: {
  error: string;
  formError: string;
  mode: SplitMode;
  symbol: string;
  count: number;
  total: number;
  formatAmount: FormatAmount;
  saving: boolean;
  disabled: boolean;
  editing: boolean;
}) {
  const modeLabel =
    mode === "equal"
      ? "Equal split"
      : mode === "exact"
        ? `Unequal · Amount (${symbol})`
        : "Unequal · Percentage (%)";
  return (
    <footer className="split-dock">
      {(formError || error) && (
        <p
          className="split-error"
          role={error || (mode !== "equal" && formError) ? "alert" : undefined}
        >
          {error || formError}
        </p>
      )}
      <div>
        <p>
          {modeLabel} · {count} {count === 1 ? "member" : "members"}
        </p>
        <strong>
          {mode === "equal" && count > 0
            ? `${formatAmount(total / count)} each (${Math.round(1000 / count) / 10}%)`
            : `${formatAmount(total)} total`}
        </strong>
      </div>
      <button disabled={disabled} type="submit">
        {saving ? "Saving…" : editing ? "Save changes" : "Save bill"}
      </button>
    </footer>
  );
}
