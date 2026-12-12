import {
  SUPPORTED_CURRENCIES,
  computeItemizedSplits,
  createBillSchema,
  type Bill,
  type BillLineItem,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AmountText } from "../components/amount-text";
import { ShareBillSheet } from "../components/share-bill-sheet";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { profileQueryOptions, useCreateBill } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/scan")({ component: ScanPage });

interface DraftItem {
  id: string;
  name: string;
  /** Kept as typed text so an empty field stays empty instead of showing 0. */
  amount: string;
}

let lastItemId = 0;
function blankItem(): DraftItem {
  lastItemId += 1;
  return { id: `item-${lastItemId}`, name: "", amount: "" };
}

const CURRENCY_CODES = Object.keys(SUPPORTED_CURRENCIES) as SupportedCurrencyCode[];
const FIELD = "grid gap-1 text-sm font-semibold";
const CONTROL = "min-h-11 w-full rounded-xl border bg-background px-3 text-base font-normal";

export function ScanPage() {
  const { creatorName, isSelf } = useSelfAliases();
  const { currency: preferredCurrency, convertAndFormat, format } = useCurrency();
  const createBill = useCreateBill();
  const { data: session } = authClient.useSession();
  const { data: profile } = useQuery(profileQueryOptions(session?.user?.id));
  // Same default as the stored profile: proportional until the user turns it off.
  const proportionalTaxTip = profile?.autoSplitTaxTip ?? true;
  const [merchant, setMerchant] = useState("");
  // Follow the user's app currency (it can load after first render) until they pick one here.
  const [pickedCurrency, setPickedCurrency] = useState<SupportedCurrencyCode | null>(null);
  const currency = pickedCurrency ?? preferredCurrency;
  const [draftItems, setDraftItems] = useState<DraftItem[]>(() => [blankItem()]);
  const [focusItemId, setFocusItemId] = useState<string | null>(null);
  const [participants, setParticipants] = useState([creatorName, "Friend"]);
  const [paidBy, setPaidBy] = useState(creatorName);
  const [group, setGroup] = useState("");
  const [category, setCategory] = useState("dining");
  const [active, setActive] = useState(creatorName);
  const [assignments, setAssignments] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(draftItems.map((item) => [item.id, [creatorName, "Friend"]])),
  );
  const [error, setError] = useState("");
  const [savedBill, setSavedBill] = useState<Bill | null>(null);
  const [pending, setPending] = useState(false);
  const [tax, setTax] = useState(0);
  const [tip, setTip] = useState(0);
  // The session can load after first render ("You" -> real name); rename the creator everywhere
  // their name is stored, or items assigned to the old name silently lose them.
  const previousCreator = useRef(creatorName);
  useEffect(() => {
    const old = previousCreator.current;
    previousCreator.current = creatorName;
    if (old === creatorName) return;
    const rename = (name: string) => (name === old ? creatorName : name);
    setParticipants((p) => p.map(rename));
    setAssignments((current) =>
      Object.fromEntries(Object.entries(current).map(([id, names]) => [id, names.map(rename)])),
    );
    setActive(rename);
    setPaidBy(rename);
  }, [creatorName]);
  useEffect(() => {
    setPaidBy((p) => (participants.includes(p) ? p : creatorName));
  }, [creatorName, participants]);

  const participantSet = new Set(participants);
  const items: BillLineItem[] = draftItems.map((item) => ({
    id: item.id,
    name: item.name.trim(),
    amount: Number(item.amount) || 0,
    participants: (assignments[item.id] ?? []).filter((name) => participantSet.has(name)),
  }));
  const itemized = useMemo(() => {
    const itemsTotal = items.reduce((sum, item) => sum + item.amount, 0);
    const calculated = computeItemizedSplits({
      totalAmount: proportionalTaxTip ? itemsTotal + tax + tip : itemsTotal,
      equalExtra: proportionalTaxTip ? 0 : tax + tip,
      currency,
      items,
    });
    const present = new Set(calculated.splits.map((split) => split.participant));
    return {
      ...calculated,
      splits: [
        ...calculated.splits,
        ...participants
          .filter((participant) => !present.has(participant))
          .map((participant) => ({ participant, amount: 0, settled: false })),
      ],
    };
  }, [items, participants, currency, tax, tip, proportionalTaxTip]);
  const yourShare = itemized.splits
    .filter((split) => isSelf(split.participant))
    .reduce((sum, split) => sum + split.amount, 0);
  const noItemsYet = draftItems.every((item) => !item.name.trim() && !item.amount);

  const updateItem = (id: string, change: Partial<DraftItem>) => {
    setError("");
    setDraftItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...change } : item)),
    );
  };
  const addItem = () => {
    const item = blankItem();
    setDraftItems((current) => [...current, item]);
    setAssignments((current) => ({ ...current, [item.id]: participants }));
    setFocusItemId(item.id);
  };
  const removeItem = (id: string) => {
    setDraftItems((current) => current.filter((item) => item.id !== id));
    setAssignments((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };
  const addPerson = (input: HTMLInputElement | null) => {
    const name = input?.value.trim();
    if (name && !participants.some((p) => p.toLowerCase() === name.toLowerCase())) {
      setParticipants((p) => [...p, name]);
      if (input) input.value = "";
    }
  };
  const removePerson = (person: string) => {
    setParticipants((x) => x.filter((y) => y !== person));
    setAssignments((current) =>
      Object.fromEntries(
        Object.entries(current).map(([itemId, names]) => [
          itemId,
          names.filter((name) => name !== person),
        ]),
      ),
    );
    if (active === person) setActive(creatorName);
    if (paidBy === person) setPaidBy(creatorName);
  };
  const toggle = (itemId: string) => {
    setError("");
    setAssignments((current) => {
      const assigned = current[itemId] ?? [];
      return {
        ...current,
        [itemId]: assigned.includes(active)
          ? assigned.filter((name) => name !== active)
          : [...assigned, active],
      };
    });
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSavedBill(null);
    if (!participants.length) {
      setError("Add at least one participant.");
      return;
    }
    if (items.some((item) => !item.name || item.amount <= 0)) {
      setError("Give every item a name and an amount.");
      return;
    }
    if (items.some((item) => item.participants.length === 0)) {
      setError("Assign every item before saving.");
      return;
    }
    const parsed = createBillSchema.safeParse({
      title: merchant,
      totalAmount: itemized.roundedTotal,
      currency,
      paidBy,
      participants,
      splitMode: "exact",
      splits: itemized.splits,
      category,
      items,
      group: group.trim() || null,
    });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.path[0] === "title"
          ? "Add the merchant name."
          : (parsed.error.issues[0]?.message ?? "Check the receipt."),
      );
      return;
    }
    setError("");
    try {
      setPending(true);
      setSavedBill(await createBill.mutateAsync(parsed.data));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save receipt.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 pb-24 md:p-8">
      <header>
        <h1 className="text-3xl font-bold">Itemized split</h1>
        <p className="text-muted-foreground">
          Add each item from your receipt, then tap a person and the items they had.
        </p>
      </header>
      <form onSubmit={submit}>
        <section className="space-y-6 rounded-3xl bg-card p-5">
          <ReceiptDetails
            merchant={merchant}
            onMerchant={setMerchant}
            currency={currency}
            onCurrency={setPickedCurrency}
            tax={tax}
            onTax={setTax}
            tip={tip}
            onTip={setTip}
            totalText={format(itemized.roundedTotal, currency)}
            convertedTotal={
              currency !== preferredCurrency
                ? convertAndFormat(itemized.roundedTotal, currency)
                : null
            }
          />
          <PeoplePicker
            participants={participants}
            active={active}
            onActive={setActive}
            onAdd={addPerson}
            onRemove={removePerson}
          />
          <BillMeta
            participants={participants}
            paidBy={paidBy}
            onPayer={setPaidBy}
            group={group}
            onGroup={setGroup}
            category={category}
            onCategory={setCategory}
          />
          <div className="space-y-2" aria-label="Receipt items" role="group">
            {noItemsYet && (
              <p className="text-muted-foreground">Add the first item from your receipt.</p>
            )}
            {draftItems.map((item, index) => (
              <ItemRow
                key={item.id}
                item={item}
                index={index}
                canRemove={draftItems.length > 1}
                justAdded={item.id === focusItemId}
                assigned={assignments[item.id] ?? []}
                active={active}
                formatAmount={(n) => format(n, currency)}
                convertAmount={
                  currency !== preferredCurrency ? (n) => convertAndFormat(n, currency) : null
                }
                onUpdate={updateItem}
                onRemove={removeItem}
                onToggle={toggle}
              />
            ))}
            <button
              type="button"
              onClick={addItem}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border px-4 font-bold"
            >
              <Plus size={18} aria-hidden="true" />
              Add item
            </button>
          </div>
          <ShareSummary
            yourShare={format(yourShare, currency)}
            splits={itemized.splits.map((split) => ({
              participant: split.participant,
              amount: format(split.amount, currency),
            }))}
          />
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {savedBill && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="status">Receipt saved.</p>
              <ShareBillSheet bill={savedBill} />
            </div>
          )}
          <button
            aria-label="Confirm itemized split"
            className="min-h-11 w-full rounded-full bg-primary text-primary-foreground disabled:opacity-50"
            disabled={createBill.isPending || pending}
            type="submit"
          >
            {createBill.isPending || pending ? "Saving…" : "Split & send"}
          </button>
        </section>
      </form>
    </main>
  );
}

function itemLabel(item: DraftItem, index: number) {
  return item.name.trim() || `item ${index + 1}`;
}

function ReceiptDetails({
  merchant,
  onMerchant,
  currency,
  onCurrency,
  tax,
  onTax,
  tip,
  onTip,
  totalText,
  convertedTotal,
}: {
  merchant: string;
  onMerchant: (value: string) => void;
  currency: SupportedCurrencyCode;
  onCurrency: (code: SupportedCurrencyCode) => void;
  tax: number;
  onTax: (value: number) => void;
  tip: number;
  onTip: (value: number) => void;
  totalText: string;
  convertedTotal: string | null;
}) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={`${FIELD} sm:col-span-3`}>
          Merchant
          <input
            aria-label="Merchant"
            className={CONTROL}
            placeholder="Restaurant or shop"
            value={merchant}
            onChange={(e) => onMerchant(e.target.value)}
          />
        </label>
        <label className={FIELD}>
          Currency
          <select
            aria-label="Currency"
            className={CONTROL}
            value={currency}
            onChange={(e) => onCurrency(e.target.value as SupportedCurrencyCode)}
          >
            {CURRENCY_CODES.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
        <label className={FIELD}>
          Tax
          <input
            aria-label="Tax"
            className={CONTROL}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={tax}
            onChange={(e) => onTax(Number(e.target.value) || 0)}
          />
        </label>
        <label className={FIELD}>
          Tip
          <input
            aria-label="Tip"
            className={CONTROL}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={tip}
            onChange={(e) => onTip(Number(e.target.value) || 0)}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-y py-3">
        <span className="font-semibold">Receipt total</span>
        <span className="text-right">
          <AmountText className="block text-2xl font-black">{totalText}</AmountText>
          {convertedTotal !== null && (
            <small className="text-muted-foreground">{convertedTotal}</small>
          )}
        </span>
      </div>
    </>
  );
}

function PeoplePicker({
  participants,
  active,
  onActive,
  onAdd,
  onRemove,
}: {
  participants: string[];
  active: string;
  onActive: (person: string) => void;
  onAdd: (input: HTMLInputElement | null) => void;
  onRemove: (person: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input
          aria-label="Add participant"
          className={CONTROL}
          placeholder="Add a person"
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onAdd(e.currentTarget);
            }
          }}
        />
        <button
          type="button"
          className="min-h-11 rounded-full border px-4 font-bold"
          onClick={() =>
            onAdd(document.querySelector<HTMLInputElement>('[aria-label="Add participant"]'))
          }
        >
          Add
        </button>
      </div>
      <div role="group" className="flex flex-wrap gap-2" aria-label="Active participant">
        {participants.map((person) => (
          <span key={person} className="inline-flex items-center gap-1">
            <button
              className="min-h-11 rounded-full border px-4 data-[active=true]:bg-primary data-[active=true]:text-primary-foreground"
              data-active={active === person}
              aria-pressed={active === person}
              onClick={() => onActive(person)}
              type="button"
            >
              {person}
            </button>
            <button
              type="button"
              aria-label={`Remove ${person}`}
              className="grid size-11 place-items-center rounded-full text-muted-foreground"
              onClick={() => onRemove(person)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

function BillMeta({
  participants,
  paidBy,
  onPayer,
  group,
  onGroup,
  category,
  onCategory,
}: {
  participants: string[];
  paidBy: string;
  onPayer: (name: string) => void;
  group: string;
  onGroup: (value: string) => void;
  category: string;
  onCategory: (value: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className={FIELD}>
        Payer
        <select
          aria-label="Paid by"
          className={CONTROL}
          value={paidBy}
          onChange={(e) => onPayer(e.target.value)}
        >
          {participants.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <label className={FIELD}>
        Group
        <input
          aria-label="Group"
          className={CONTROL}
          value={group}
          onChange={(e) => onGroup(e.target.value)}
        />
      </label>
      <label className={FIELD}>
        Category
        <select
          aria-label="Category"
          className={CONTROL}
          value={category}
          onChange={(e) => onCategory(e.target.value)}
        >
          <option value="dining">dining</option>
          <option value="meal">meal</option>
        </select>
      </label>
    </div>
  );
}

function ItemRow({
  item,
  index,
  canRemove,
  justAdded,
  assigned,
  active,
  formatAmount,
  convertAmount,
  onUpdate,
  onRemove,
  onToggle,
}: {
  item: DraftItem;
  index: number;
  canRemove: boolean;
  justAdded: boolean;
  assigned: string[];
  active: string;
  formatAmount: (amount: number) => string;
  convertAmount: ((amount: number) => string) | null;
  onUpdate: (id: string, change: Partial<DraftItem>) => void;
  onRemove: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const amount = Number(item.amount) || 0;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        aria-label={`Item ${index + 1} name`}
        placeholder="Item"
        // Only the row the user just added grabs focus, so they can type its name straight away.
        autoFocus={justAdded}
        className="min-h-11 min-w-0 basis-full rounded-xl border px-3 sm:flex-1 sm:basis-auto"
        value={item.name}
        onChange={(e) => onUpdate(item.id, { name: e.target.value })}
      />
      <input
        aria-label={`Item ${index + 1} amount`}
        placeholder="0.00"
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        className="min-h-11 w-28 rounded-xl border px-3"
        value={item.amount}
        onChange={(e) => onUpdate(item.id, { amount: e.target.value })}
      />
      {canRemove && (
        <button
          type="button"
          aria-label={`Remove ${itemLabel(item, index)}`}
          onClick={() => onRemove(item.id)}
          className="grid size-11 place-items-center rounded-full border"
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
      <button
        className="flex min-h-14 w-full items-center justify-between rounded-2xl border p-3 text-left"
        aria-label={`Toggle ${itemLabel(item, index)} assignment`}
        aria-pressed={assigned.includes(active)}
        onClick={() => onToggle(item.id)}
        type="button"
      >
        <span>
          <strong>{item.name.trim() || `Item ${index + 1}`}</strong>
          <small className="block">{assigned.join(", ") || "Unassigned"}</small>
        </span>
        <span className="text-right">
          <AmountText>{formatAmount(amount)}</AmountText>
          {convertAmount && <small className="block">{convertAmount(amount)}</small>}
        </span>
      </button>
    </div>
  );
}

function ShareSummary({
  yourShare,
  splits,
}: {
  yourShare: string;
  splits: { participant: string; amount: string }[];
}) {
  return (
    <>
      <div aria-label="Your share" className="flex justify-between rounded-2xl bg-muted p-4">
        <strong>Your share</strong>
        <AmountText>{yourShare}</AmountText>
      </div>
      <div aria-label="Per-person shares" className="space-y-2">
        {splits.map((split) => (
          <div className="flex justify-between" key={split.participant}>
            <span>{split.participant}</span>
            <AmountText>{split.amount}</AmountText>
          </div>
        ))}
      </div>
    </>
  );
}
