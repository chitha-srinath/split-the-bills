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
import { ArrowLeft, ChevronDown, Moon, Plus, RefreshCw, UserRoundPlus } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { useCurrency } from "../hooks/use-currency";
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
    <main className="split-page">
      <form noValidate onSubmit={submit}>
        <header className="split-header">
          <button type="button" aria-label="Back">
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1>New expense</h1>
            <p>Split a bill</p>
          </div>
          <button type="button" aria-label="Toggle dark mode">
            <Moon size={18} />
          </button>
        </header>
        <section className="split-card amount-card">
          <div className="split-label-row">
            <span>Amount</span>
            <button
              type="button"
              className="currency-pill"
              onClick={() => setCurrency(currency === "USD" ? "EUR" : "USD")}
            >
              <RefreshCw size={15} /> {currency} ({SUPPORTED_CURRENCIES[currency].symbol})
            </button>
          </div>
          <label className="amount-input">
            <span>{SUPPORTED_CURRENCIES[currency].symbol}</span>
            <input aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="split-field">
            <span>Description</span>
            <input
              aria-label="Description"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="split-grid">
            <label className="split-field">
              <span>Group (optional)</span>
              <div className="select-wrap">
                <select
                  aria-label="Squad selector"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                >
                  <option value="">No group</option>
                  <option value="Seoul & Tokyo '26">Seoul &amp; Tokyo '26</option>
                  <option value="Flat 4B Roomies">Flat 4B Roomies</option>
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
                    if (p.success) setCategory(p.data);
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
        <section className="split-card mode-card">
          <div className="split-label-row">
            <h2>Split mode</h2>
            <span className="payer-pill">Payer: {paidBy || "You"}</span>
          </div>
          <div className="mode-tabs">
            {(["equal", "exact", "percentage"] as const).map((v) => (
              <button
                type="button"
                aria-pressed={mode === v}
                className={mode === v ? "active" : ""}
                key={v}
                onClick={() => setMode(v)}
              >
                {v === "percentage" ? "Percent" : v[0].toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
        </section>
        <section className="participants-section">
          <div className="participants-heading">
            <h2>Participants</h2>
            <button type="button" onClick={() => (draft.trim() ? add() : setDraft(" "))}>
              <UserRoundPlus size={15} /> Add
            </button>
          </div>
          <input
            className="sr-only"
            aria-label="Add participant"
            value={draft.trim()}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
          {draft !== "" && (
            <div className="add-participant">
              <input
                autoFocus
                aria-label="Participant name"
                value={draft.trim()}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    add();
                  }
                }}
                placeholder="Name"
              />
              <button type="button" onClick={add}>
                <Plus size={16} />
              </button>
            </div>
          )}
          {participants.map((p, i) => (
            <div className="participant-row" key={p}>
              <div className={`avatar avatar-${i}`}>
                {i === 0
                  ? "AX"
                  : p
                      .split(" ")
                      .map((x) => x[0])
                      .join("")}
              </div>
              <div className="participant-name">
                <strong>{p}</strong>
                <span>{i === 0 ? "Payer" : "Included"}</span>
              </div>
              {mode !== "equal" && (
                <input
                  aria-label={`${p} ${mode === "exact" ? "amount" : "percentage"}`}
                  value={mode === "exact" ? (exact[p] ?? "") : (percent[p] ?? "")}
                  onChange={(e) =>
                    (setError(""), mode === "exact")
                      ? setExact((x) => ({ ...x, [p]: e.target.value }))
                      : setPercent((x) => ({ ...x, [p]: e.target.value }))
                  }
                />
              )}
              <button className="participant-amount" type="button" onClick={() => setPaidBy(p)}>
                {format(
                  splits.find((s) => s.participant === p)?.amount ??
                    total / Math.max(participants.length, 1),
                  currency,
                )}
              </button>
            </div>
          ))}
        </section>
        <div className="sr-only">
          <label>
            Currency
            <select
              aria-label="Currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as SupportedCurrencyCode)}
            >
              {Object.keys(SUPPORTED_CURRENCIES).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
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
                <span>{s.participant}</span>{" "}
                <span>
                  {format(
                    mode !== "equal" && formError
                      ? Number((mode === "exact" ? exact : percent)[s.participant]) || 0
                      : s.amount,
                    currency,
                  )}
                </span>
              </div>
            ))}
          </section>
        </div>
        {(formError || error) && (
          <p
            className="split-error"
            role={error || (mode !== "equal" && formError) ? "alert" : undefined}
          >
            {error || formError}
          </p>
        )}
        {saved && <p role="status">Split saved.</p>}
        <footer className="split-dock">
          <div>
            <p>Live split · {participants.length} people</p>
            <strong>{format(total / Math.max(participants.length, 1), currency)} / person</strong>
          </div>
          <button disabled={createBill.isPending || pending || Boolean(formError)} type="submit">
            {createBill.isPending || pending ? "Saving…" : "Save split"}
          </button>
        </footer>
      </form>
    </main>
  );
}
