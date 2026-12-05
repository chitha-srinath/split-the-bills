import {
  BILL_CATEGORIES,
  SUPPORTED_CURRENCIES,
  computeBillSplits,
  createBillSchema,
  roundToCurrency,
  type BillCategory,
  type SplitMode,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useMemo, useState } from "react";
import { AmountText } from "../components/amount-text";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { useCreateBill } from "../lib/api-client";

export const Route = createFileRoute("/split")({ component: SplitPage });

export function SplitPage() {
  const { creatorName } = useSelfAliases();
  const createBill = useCreateBill();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<SupportedCurrencyCode>("USD");
  const [group, setGroup] = useState("");
  const [category, setCategory] = useState<BillCategory>("dining");
  const [mode, setMode] = useState<SplitMode>("equal");
  const [participants, setParticipants] = useState<string[]>([creatorName, "Friend"]);
  const [draftParticipant, setDraftParticipant] = useState("");
  const [values, setValues] = useState<Record<string, number>>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const total = roundToCurrency(Number(amount) || 0, currency);
  const splits = useMemo(
    () =>
      computeBillSplits({
        totalAmount: total,
        currency,
        participants,
        paidBy: participants[0] ?? "",
        splitMode: mode,
        customAmounts: mode === "exact" ? values : undefined,
        customPercentages: mode === "percentage" ? values : undefined,
      }),
    [currency, mode, participants, total, values],
  );

  const addParticipant = () => {
    const next = draftParticipant.trim();
    if (next && !participants.includes(next)) setParticipants((current) => [...current, next]);
    setDraftParticipant("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const payload = {
      title,
      totalAmount: total,
      currency,
      paidBy: participants[0] ?? "",
      participants,
      splitMode: mode,
      splits,
      group: group || null,
      category,
    };
    const parsed = createBillSchema.safeParse(payload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the split details.");
      return;
    }
    setError("");
    try {
      await createBill.mutateAsync(parsed.data);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this split.");
    }
  };

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 pb-24 md:p-8">
      <header>
        <p className="text-sm font-semibold text-primary">New expense</p>
        <h1 className="text-3xl font-bold">Split a bill</h1>
      </header>
      <form className="space-y-5 rounded-3xl bg-card p-5 shadow-sm" onSubmit={submit}>
        <label className="grid gap-2">
          Description
          <input
            className="min-h-11 rounded-xl border px-3"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
          <label className="grid gap-2">
            Amount
            <input
              aria-label="Amount"
              className="min-h-11 rounded-xl border px-3"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="grid gap-2">
            Currency
            <select
              className="min-h-11 rounded-xl border px-3"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as SupportedCurrencyCode)}
            >
              {Object.keys(SUPPORTED_CURRENCIES).map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-2">
            Group (optional)
            <input
              className="min-h-11 rounded-xl border px-3"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            />
          </label>
          <label className="grid gap-2">
            Category
            <select
              className="min-h-11 rounded-xl border px-3"
              value={category}
              onChange={(e) => setCategory(e.target.value as BillCategory)}
            >
              {BILL_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="space-y-2">
          <legend className="font-semibold">Split mode</legend>
          <div className="flex flex-wrap gap-2">
            {(["equal", "exact", "percentage"] as const).map((value) => (
              <button
                className="min-h-11 rounded-full border px-4 data-[active=true]:bg-primary data-[active=true]:text-primary-foreground"
                data-active={mode === value}
                key={value}
                onClick={() => setMode(value)}
                type="button"
              >
                {value === "percentage" ? "Percent" : value[0].toUpperCase() + value.slice(1)}
              </button>
            ))}
          </div>
        </fieldset>
        <section className="space-y-3">
          <h2 className="font-semibold">Participants</h2>
          <div className="flex gap-2">
            <input
              aria-label="Add participant"
              className="min-h-11 flex-1 rounded-xl border px-3"
              value={draftParticipant}
              onChange={(e) => setDraftParticipant(e.target.value)}
            />
            <button
              className="min-h-11 rounded-xl border px-4"
              onClick={addParticipant}
              type="button"
            >
              Add
            </button>
          </div>
          {participants.map((person, index) => (
            <div className="flex items-center gap-3" key={person}>
              <span className="flex-1">
                {person}
                {index === 0 ? " · payer" : ""}
              </span>
              {mode !== "equal" && (
                <input
                  aria-label={`${person} ${mode === "exact" ? "amount" : "percentage"}`}
                  className="min-h-11 w-28 rounded-xl border px-3"
                  inputMode="decimal"
                  onChange={(e) =>
                    setValues((current) => ({ ...current, [person]: Number(e.target.value) || 0 }))
                  }
                />
              )}
              {participants.length > 1 && (
                <button
                  aria-label={`Remove ${person}`}
                  className="min-h-11 px-3"
                  onClick={() =>
                    setParticipants((current) => current.filter((value) => value !== person))
                  }
                  type="button"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </section>
        <section aria-live="polite" className="rounded-2xl bg-muted p-4">
          <h2 className="font-semibold">Live split</h2>
          {splits.map((split) => (
            <div className="flex justify-between" key={split.participant}>
              <span>{split.participant}</span>
              <AmountText>
                {new Intl.NumberFormat(undefined, { style: "currency", currency }).format(
                  split.amount,
                )}
              </AmountText>
            </div>
          ))}
        </section>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {saved && <p role="status">Split saved.</p>}
        <button
          className="min-h-11 w-full rounded-full bg-primary px-5 text-primary-foreground disabled:opacity-50"
          disabled={createBill.isPending}
          type="submit"
        >
          {createBill.isPending ? "Saving…" : "Save split"}
        </button>
      </form>
    </main>
  );
}
