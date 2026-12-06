import {
  BILL_CATEGORIES,
  SUPPORTED_CURRENCIES,
  billCategorySchema,
  computeBillSplits,
  createBillSchema,
  roundToCurrency,
  type BillCategory,
  type SplitMode,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { AmountText } from "../components/amount-text";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { isSupportedCurrency, useCurrency } from "../hooks/use-currency";
import { useCreateBill } from "../lib/api-client";

export const Route = createFileRoute("/split")({ component: SplitPage });
export function SplitPage() {
  const { creatorName } = useSelfAliases();
  const { format } = useCurrency();
  const createBill = useCreateBill();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<SupportedCurrencyCode>("USD");
  const [group, setGroup] = useState("");
  const [category, setCategory] = useState<BillCategory>("dining");
  const [mode, setMode] = useState<SplitMode>("equal");
  const [participants, setParticipants] = useState<string[]>(() => [
    creatorName || "You",
    "Friend",
  ]);
  const [paidBy, setPaidBy] = useState(creatorName || "You");
  const [draft, setDraft] = useState("");
  const [exact, setExact] = useState<Record<string, string>>({});
  const [percent, setPercent] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    setParticipants((p) => p.map((x, i) => (i === 0 && x === "You" ? creatorName : x)));
  }, [creatorName]);
  useEffect(() => {
    setPaidBy((p) => (participants.includes(p) ? p : creatorName));
  }, [creatorName, participants]);
  const total = roundToCurrency(Number(amount) || 0, currency);
  const exactSum = participants.reduce((s, p) => s + (Number(exact[p]) || 0), 0);
  const percentSum = participants.reduce((s, p) => s + (Number(percent[p]) || 0), 0);
  const formError = !participants.length
    ? "Add at least one participant."
    : !participants.includes(paidBy)
      ? "Choose a payer."
      : total <= 0
        ? "Amount must be greater than zero."
        : mode === "exact" && Math.round(exactSum * 100) !== Math.round(total * 100)
          ? `Exact amounts must total ${format(total, currency)}.`
          : mode === "percentage" && Math.abs(percentSum - 100) > 0.01
            ? `Percentages must total 100% (currently ${percentSum || 0}%).`
            : "";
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
            ? Object.fromEntries(Object.entries(exact).map(([k, v]) => [k, Number(v)]))
            : undefined,
        customPercentages:
          mode === "percentage"
            ? Object.fromEntries(Object.entries(percent).map(([k, v]) => [k, Number(v)]))
            : undefined,
      }),
    [total, currency, participants, paidBy, mode, exact, percent],
  );
  const add = () => {
    const n = draft.trim();
    if (!n) return;
    if (participants.includes(n)) setError("Participant already exists.");
    else setParticipants((p) => [...p, n]);
    setDraft("");
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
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
      group: group.trim() || null,
      category,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Check the split details.");
      return;
    }
    try {
      setError("");
      setPending(true);
      await createBill.mutateAsync(parsed.data);
      setSaved(true);
    } catch (c) {
      setError(c instanceof Error ? c.message : "Could not save this split.");
    } finally {
      setPending(false);
    }
  };
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 pb-24 md:p-8">
      <header>
        <p>New expense</p>
        <h1>Split a bill</h1>
      </header>
      <form noValidate onSubmit={submit}>
        <label>
          Description
          <input
            aria-label="Description"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Amount
          <input aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          Currency
          <select
            aria-label="Currency"
            value={currency}
            onChange={(e) => {
              if (isSupportedCurrency(e.target.value)) setCurrency(e.target.value);
            }}
          >
            {Object.keys(SUPPORTED_CURRENCIES).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label>
          Group (optional)
          <input aria-label="Group" value={group} onChange={(e) => setGroup(e.target.value)} />
        </label>
        <label>
          Category
          <select
            aria-label="Category"
            value={category}
            onChange={(e) => {
              const p = billCategorySchema.safeParse(e.target.value);
              if (p.success) setCategory(p.data);
            }}
          >
            {BILL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Split mode</legend>
          {(["equal", "exact", "percentage"] as const).map((v) => (
            <button type="button" aria-pressed={mode === v} key={v} onClick={() => setMode(v)}>
              {v === "percentage" ? "Percent" : v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </fieldset>
        <label>
          Payer
          <select aria-label="Paid by" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {participants.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <section>
          <h2>Participants</h2>
          <input
            aria-label="Add participant"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
          <button type="button" onClick={add}>
            Add
          </button>
          {participants.map((p) => (
            <div key={p}>
              <span>{p}</span>
              <label>
                Payer{" "}
                <input
                  aria-label={`Payer ${p}`}
                  type="radio"
                  name="paidBy"
                  checked={paidBy === p}
                  onChange={() => setPaidBy(p)}
                />
              </label>
              {mode !== "equal" && (
                <input
                  aria-label={`${p} ${mode === "exact" ? "amount" : "percentage"}`}
                  value={mode === "exact" ? (exact[p] ?? "") : (percent[p] ?? "")}
                  onChange={(e) => {
                    setError("");
                    if (mode === "exact") setExact((x) => ({ ...x, [p]: e.target.value }));
                    else setPercent((x) => ({ ...x, [p]: e.target.value }));
                  }}
                />
              )}
              <button
                type="button"
                aria-label={`Remove ${p}`}
                onClick={() => setParticipants((x) => x.filter((y) => y !== p))}
              >
                Remove
              </button>
            </div>
          ))}
        </section>
        <section aria-label="Live split">
          <h2>Live split</h2>
          <p>
            Total: <span>{format(total, currency)}</span>
          </p>
          {(formError || error) && <p role="alert">{error || formError}</p>}
          {splits.map((s) => (
            <div key={s.participant}>
              {s.participant}{" "}
              <AmountText>
                {mode !== "equal" && formError
                  ? format(
                      Number((mode === "exact" ? exact : percent)[s.participant]) || 0,
                      currency,
                    )
                  : format(s.amount, currency)}
              </AmountText>
            </div>
          ))}
        </section>
        {saved && <p role="status">Split saved.</p>}
        <button disabled={createBill.isPending || pending || Boolean(formError)} type="submit">
          {createBill.isPending || pending ? "Saving…" : "Save split"}
        </button>
      </form>
    </main>
  );
}
