import {
  BILL_CATEGORIES,
  SUPPORTED_CURRENCIES,
  billCategorySchema,
  carrySettled,
  computeBillSplits,
  createBillSchema,
  isBillsSharedGroup,
  isFullPercentage,
  roundToCurrency,
  sameName,
  uniqueNames,
  type Bill,
  type BillCategory,
  type GroupSummary,
  type SplitMode,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, LocateFixed, UserRoundPlus, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { useCurrency } from "../hooks/use-currency";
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

/** Your own groups are filed by name; a shared one by id, as its name may match one of yours. */
const groupValue = (group: GroupSummary) => (group.role === "member" ? group.id : group.name);

/** A typed amount. "12,50" is 12.5: many phone keypads have no dot. "1,234" is refused (NaN), not guessed at. */
const typedNumber = (text: string) =>
  Number(/^\s*\d*,\d{0,2}\s*$/.test(text) ? text.replace(",", ".") : text);

/** Typed shares for a stored bill, so editing starts from what was saved. */
function storedShares(bill: Bill | undefined, key: "amount" | "percentage") {
  return Object.fromEntries(
    (bill?.splits ?? []).flatMap((s) =>
      s[key] === undefined ? [] : [[s.participant, String(s[key])]],
    ),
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
  const { creatorName, isSelf } = useSelfAliases();
  const { currency: preferredCurrency, format } = useCurrency();
  // A group may already list you under another alias (e.g. your handle); keep its name, don't add yourself twice.
  const groupParticipants = ({ members, selfName }: GroupSummary) => {
    // In a group shared with you, "you" is the member name its owner linked you to.
    const isMe = selfName === undefined ? isSelf : (m: string) => sameName(m, selfName);
    return [
      selfName ?? members.find(isSelf) ?? creatorName,
      ...uniqueNames(members.filter((m) => !isMe(m))),
    ];
  };
  const createBill = useCreateBill();
  const updateBill = useUpdateBill();
  const addPhoto = useAddBillPhoto();
  const removePhoto = useRemoveBillPhoto();
  const deleteBill = useDeleteBill();
  const [title, setTitle] = useState(editing?.title ?? "");
  const [amount, setAmount] = useState(editing ? String(editing.totalAmount) : "");
  // Follow the user's app currency (it can load after first render) until they pick one here.
  const [pickedCurrency, setCurrency] = useState<SupportedCurrencyCode | null>(
    editing?.currency && editing.currency in SUPPORTED_CURRENCIES
      ? (editing.currency as SupportedCurrencyCode)
      : null,
  );
  const currency = pickedCurrency ?? preferredCurrency;
  const [group, setGroup] = useState(
    initialGroup ? groupValue(initialGroup) : (editing?.group ?? ""),
  );
  const sharedGroup = groups.find((item) => item.role === "member" && item.id === group);
  const [category, setCategory] = useState<BillCategory>(editing?.category ?? "dining");
  const [mode, setMode] = useState<SplitMode>(editing?.splitMode ?? "equal");
  const [participants, setParticipants] = useState<string[]>(() =>
    editing
      ? [...editing.participants]
      : initialGroup
        ? groupParticipants(initialGroup)
        : [creatorName || "You", "Friend"],
  );
  const [pickedPayer, setPaidBy] = useState(editing?.paidBy ?? (creatorName || "You"));
  const [draft, setDraft] = useState("");
  const [exact, setExact] = useState<Record<string, string>>(() => storedShares(editing, "amount"));
  const [percent, setPercent] = useState<Record<string, string>>(() =>
    storedShares(editing, "percentage"),
  );
  const [storedPhotos, setStoredPhotos] = useState(editing?.photos ?? []);
  const [newPhotos, setNewPhotos] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [savedBill, setSavedBill] = useState<Bill | null>(null);
  // A new bill saved without all its photos: saving again must update it, not add it twice.
  const [unfinishedId, setUnfinishedId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!editing)
      setParticipants((p) => p.map((x, i) => (i === 0 && x === "You" ? creatorName : x)));
  }, [creatorName, editing]);
  // A removed payer falls back to you (or the creator) without an effect round-trip.
  const paidBy = participants.includes(pickedPayer)
    ? pickedPayer
    : (sharedGroup?.selfName ?? participants.find(isSelf) ?? creatorName);
  const total = roundToCurrency(typedNumber(amount) || 0, currency);
  const exactSum = participants.reduce((s, p) => s + (typedNumber(exact[p]) || 0), 0);
  const percentSum = participants.reduce((s, p) => s + (typedNumber(percent[p]) || 0), 0);
  const formError = splitFormError({
    participants,
    paidBy,
    amountUnreadable: !Number.isFinite(typedNumber(amount)),
    total,
    mode,
    exactSum,
    percentSum,
    unreadable: participants.find((p) => {
      const typed = (mode === "exact" ? exact : percent)[p];
      return mode !== "equal" && typed?.trim() && !Number.isFinite(typedNumber(typed));
    }),
    formatAmount: (n) => format(n, currency),
  });
  const splits = useMemo(
    () =>
      computeBillSplits({
        totalAmount: total,
        currency,
        participants,
        paidBy,
        splitMode: mode,
        customAmounts:
          mode === "exact"
            ? Object.fromEntries(Object.entries(exact).map(([k, v]) => [k, typedNumber(v)]))
            : undefined,
        customPercentages:
          mode === "percentage"
            ? Object.fromEntries(Object.entries(percent).map(([k, v]) => [k, typedNumber(v)]))
            : undefined,
      }),
    [total, currency, participants, paidBy, mode, exact, percent],
  );
  // While unequal shares don't add up, the engine smears the gap across people; preview what was typed.
  const shareOf = (p: string) => {
    if (mode === "equal" || !formError) return splits.find((s) => s.participant === p)?.amount ?? 0;
    const typed = typedNumber((mode === "exact" ? exact : percent)[p]) || 0;
    return mode === "exact" ? typed : roundToCurrency((total * typed) / 100, currency);
  };
  const switchTo = (next: "exact" | "percentage") => {
    if (next === mode) return;
    setError("");
    setMode(next);
    const toPct = next === "percentage";
    const converted = convertShares({
      toPct,
      source: toPct ? exact : percent,
      participants,
      total,
      currency,
      complete: !formError,
    });
    if (converted) (toPct ? setPercent : setExact)(converted);
  };
  const add = () => {
    const n = draft.trim();
    if (!n) return;
    setError("");
    if (participants.some((p) => sameName(p, n))) setError("Participant already exists.");
    else setParticipants((p) => [...p, n]);
    setDraft("");
  };
  const remove = (name: string) => {
    setError("");
    setParticipants((p) => p.filter((x) => x !== name));
    const drop = (x: Record<string, string>) =>
      Object.fromEntries(Object.entries(x).filter(([key]) => key !== name));
    setExact(drop);
    setPercent(drop);
  };
  const pickGroup = (value: string) => {
    setGroup(value);
    const selected = groups.find((item) => groupValue(item) === value);
    if (selected) {
      const next = groupParticipants(selected);
      setParticipants(next);
      setPaidBy(next[0]);
      setExact({});
      setPercent({});
    } else if (sharedGroup?.selfName) {
      // Your name in their group means nothing outside it; back to your own.
      const { selfName } = sharedGroup;
      const rename = (name: string) => (sameName(name, selfName) ? creatorName : name);
      const renameKeys = (shares: Record<string, string>) =>
        Object.fromEntries(Object.entries(shares).map(([name, share]) => [rename(name), share]));
      setParticipants((names) => uniqueNames(names.map(rename)));
      setPaidBy(rename(paidBy));
      setExact(renameKeys);
      setPercent(renameKeys);
    }
  };
  const setShare = (name: string, value: string) => {
    setError("");
    (mode === "exact" ? setExact : setPercent)((x) => ({ ...x, [name]: value }));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSavedBill(null);
    if (formError) {
      setError(formError);
      return;
    }
    const parsed = createBillSchema.safeParse({
      title,
      totalAmount: total,
      currency,
      paidBy,
      participants,
      splitMode: mode,
      splits,
      group: sharedGroup?.name ?? (group.trim() || null),
      sharedGroupId: sharedGroup?.id,
      category,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Check the split details.");
      return;
    }
    const reopened = editing ? sharesReopened(editing, { ...parsed.data, splits }) : [];
    if (
      reopened.length > 0 &&
      !window.confirm(
        `Saving this marks these shares as unpaid again: ${reopened.join(", ")}. Save anyway?`,
      )
    )
      return;
    try {
      setError("");
      setPending(true);
      const existingId = editing?.id ?? unfinishedId;
      let bill = existingId
        ? await updateBill.mutateAsync({ billId: existingId, input: parsed.data })
        : await createBill.mutateAsync(parsed.data);
      // Photos go up after the bill exists; a failed one leaves the bill saved and says so.
      // Photos picked meanwhile stay in the form.
      const dropSent = (sent: string[]) =>
        setNewPhotos((photos) => photos.filter((photo) => !sent.includes(photo)));
      for (const [index, dataUrl] of newPhotos.entries()) {
        try {
          bill = await addPhoto.mutateAsync({ billId: bill.id, dataUrl });
        } catch (c) {
          dropSent(newPhotos.slice(0, index));
          setStoredPhotos(bill.photos ?? []);
          setUnfinishedId(bill.id);
          setSavedBill(bill);
          setError(
            `Bill saved, but a photo didn't upload: ${c instanceof Error ? c.message : "try again"}.`,
          );
          return;
        }
      }
      setUnfinishedId(null);
      dropSent(newPhotos);
      if (editing) setStoredPhotos(bill.photos ?? []);
      else {
        // Ready for the next bill; left filled in, a second press would add this one again.
        setTitle("");
        setAmount("");
        setExact({});
        setPercent({});
        setStoredPhotos([]);
      }
      setSavedBill(bill);
      // Only now: leaving the page on an earlier toast would drop photos still uploading.
      showToast(editing ? "Bill updated" : "Bill added");
    } catch (c) {
      setError(c instanceof Error ? c.message : "Could not save this split.");
    } finally {
      setPending(false);
    }
  };
  const removeBill = () => {
    if (!editing || !window.confirm(`Delete "${editing.title}"? This can't be undone.`)) return;
    setError("");
    deleteBill.mutate(editing.id, {
      onSuccess: () => window.history.back(),
      onError: (c) => setError(c.message),
    });
  };
  const symbol = SUPPORTED_CURRENCIES[currency].symbol;
  const saving = createBill.isPending || updateBill.isPending || pending;
  return (
    <main className="split-page">
      <form noValidate onSubmit={submit}>
        <SplitHeader
          symbol={symbol}
          editing={Boolean(editing)}
          onBack={() => void (editing ? window.history.back() : navigate({ to: "/" }))}
        />
        <BillDetailsCard
          currency={currency}
          onCurrency={setCurrency}
          amount={amount}
          onAmount={setAmount}
          title={title}
          onTitle={setTitle}
          group={group}
          onGroup={pickGroup}
          groups={groups}
          category={category}
          onCategory={setCategory}
        />
        <BillPhotoPicker
          billId={editing?.id}
          stored={storedPhotos}
          onRemoveStored={(photoId) => {
            if (!editing) return;
            setError("");
            removePhoto.mutate(
              { billId: editing.id, photoId },
              {
                onSuccess: (bill) => setStoredPhotos(bill.photos ?? []),
                onError: (c) => setError(c.message),
              },
            );
          }}
          added={newPhotos}
          onAdded={setNewPhotos}
        />
        <PayerModeCard
          participants={participants}
          paidBy={paidBy}
          onPayer={setPaidBy}
          totalText={
            formError ? format(total, currency) : `Matches ${format(total, currency)} · 100%`
          }
          matches={!formError}
          mode={mode}
          onMode={setMode}
          onSplitBy={switchTo}
          symbol={symbol}
        />
        <ParticipantsSection
          participants={participants}
          paidBy={paidBy}
          mode={mode}
          remainingText={remainingText(mode, total, exactSum, percentSum, (n) =>
            format(n, currency),
          )}
          draft={draft}
          onDraft={setDraft}
          onAdd={add}
          values={mode === "exact" ? exact : percent}
          onShare={setShare}
          shareOf={shareOf}
          total={total}
          formatAmount={(n) => format(n, currency)}
          onRemove={remove}
        />
        {editing && <PaidBackSection bill={editing} format={format} />}
        <div className="sr-only">
          <label>
            Paid by
            <select aria-label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {participants.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <section aria-label="Live split">
            <span>{format(total, currency)}</span>
            {splits.map((s) => (
              <div key={s.participant}>
                <span>{s.participant}</span> <span>{format(shareOf(s.participant), currency)}</span>
              </div>
            ))}
          </section>
        </div>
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
          error={error}
          formError={amount ? formError : ""}
          mode={mode}
          symbol={symbol}
          count={participants.length}
          total={total}
          formatAmount={(n) => format(n, currency)}
          saving={saving}
          disabled={saving || Boolean(formError)}
          editing={Boolean(editing)}
        />
      </form>
    </main>
  );
}

type FormatAmount = (amount: number) => string;

/** Who has paid their share but would owe again after this edit. */
function sharesReopened(before: Bill, after: Parameters<typeof carrySettled>[1]): string[] {
  const paid = (before.splits ?? []).filter(
    (split) => split.settled && split.amount > 0 && split.participant !== before.paidBy,
  );
  return carrySettled(before, after)
    .filter(
      ({ participant, settled, amount }) =>
        !settled &&
        amount > 0 &&
        participant !== after.paidBy &&
        paid.some((split) => split.participant === participant),
    )
    .map(({ participant }) => participant);
}

function splitFormError(input: {
  participants: string[];
  paidBy: string;
  amountUnreadable: boolean;
  total: number;
  mode: SplitMode;
  exactSum: number;
  percentSum: number;
  /** Someone whose typed share isn't a number; the sums count it as zero. */
  unreadable: string | undefined;
  formatAmount: FormatAmount;
}): string {
  const { participants, paidBy, total, mode, exactSum, percentSum } = input;
  if (!participants.length) return "Add at least one participant.";
  if (!participants.includes(paidBy)) return "Choose a payer.";
  if (input.amountUnreadable) return "Enter the amount as a plain number, like 1234.50.";
  if (total <= 0) return "Amount must be greater than zero.";
  if (input.unreadable) return `Enter ${input.unreadable}'s share as a number.`;
  if (mode === "exact" && Math.round(exactSum * 100) !== Math.round(total * 100))
    return `Exact amounts must total ${input.formatAmount(total)}.`;
  if (mode === "percentage" && !isFullPercentage(percentSum))
    return `Percentages must total 100% (currently ${percentSum || 0}%).`;
  return "";
}

// Carry typed shares across Amount <-> Percent so the user doesn't retype them.
function convertShares(input: {
  toPct: boolean;
  source: Record<string, string>;
  participants: string[];
  total: number;
  currency: SupportedCurrencyCode;
  /** The source split added up, so the converted one must too. */
  complete: boolean;
}): Record<string, string> | null {
  const { toPct, source, total, currency } = input;
  const filled = input.participants.filter(
    (p) => source[p]?.trim() && Number.isFinite(typedNumber(source[p])),
  );
  if (total <= 0 || !filled.length) return null;
  if (input.complete) {
    // The split engine shares out the rounding, so nobody ends up below zero. A percentage has
    // two decimals, like dollars.
    const weights = Object.fromEntries(filled.map((p) => [p, typedNumber(source[p])]));
    const shares = computeBillSplits({
      totalAmount: toPct ? 100 : total,
      currency: toPct ? "USD" : currency,
      participants: filled,
      paidBy: filled[0],
      splitMode: "percentage",
      customPercentages: weights,
    });
    return Object.fromEntries(shares.map((s) => [s.participant, String(s.amount)]));
  }
  const round = (n: number) => (toPct ? Math.round(n * 100) / 100 : roundToCurrency(n, currency));
  const convert = (n: number) => round(toPct ? (n / total) * 100 : (total * n) / 100);
  return Object.fromEntries(filled.map((p) => [p, String(convert(typedNumber(source[p])))]));
}

function remainingText(
  mode: SplitMode,
  total: number,
  exactSum: number,
  percentSum: number,
  formatAmount: FormatAmount,
): string {
  if (mode === "equal") return "Auto-calculated equally";
  if (mode === "exact") return `${formatAmount(total - exactSum)} left`;
  return `${Math.round((100 - percentSum) * 100) / 100}% left`;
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
      <div className="payer-chips">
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
  total,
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
  total: number;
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
          <span className="member-share">
            {total ? Math.round((shareOf(p) / total) * 1000) / 10 : 0}%
          </span>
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
