import {
  BILL_CATEGORIES,
  SUPPORTED_CURRENCIES,
  billCategorySchema,
  computeBillSplits,
  createBillSchema,
  roundToCurrency,
  type Bill,
  type BillCategory,
  type GroupSummary,
  type SplitMode,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, RefreshCw, UserRoundPlus, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { useCurrency } from "../hooks/use-currency";
import { authClient } from "../lib/auth-client";
import { groupsQueryOptions, useCreateBill } from "../lib/api-client";
import { ShareBillSheet } from "../components/share-bill-sheet";

export const Route = createFileRoute("/split")({
  validateSearch: (search: Record<string, unknown>): { groupId?: string } =>
    typeof search.groupId === "string" ? { groupId: search.groupId } : {},
  component: SplitRoute,
});

function SplitRoute() {
  const { groupId } = Route.useSearch();
  const { data: session } = authClient.useSession();
  const groups = useQuery(groupsQueryOptions(session?.user?.id));
  if (groupId && groups.isLoading) return <p role="status">Loading group…</p>;
  const selected = groups.data?.find((group) => group.id === groupId && group.role !== "member");
  if (groupId && !selected) return <p role="alert">Could not load the selected group.</p>;
  return <SplitPage key={groupId ?? ""} groups={groups.data} initialGroup={selected} />;
}

export function SplitPage({
  groups = [],
  initialGroup,
}: {
  groups?: GroupSummary[];
  initialGroup?: GroupSummary;
}) {
  const navigate = useNavigate();
  // Bills belong to the group's owner; a member's bill would land in a private copy of the group.
  const ownGroups = groups.filter((group) => group.role !== "member");
  const { creatorName, isSelf } = useSelfAliases();
  const { currency: preferredCurrency, format } = useCurrency();
  // A group may already list you under another alias (e.g. your handle); keep its name, don't add yourself twice.
  const groupParticipants = (members: string[]) => [
    members.find(isSelf) ?? creatorName,
    ...new Set(members.filter((m) => !isSelf(m))),
  ];
  const createBill = useCreateBill();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  // Follow the user's app currency (it can load after first render) until they pick one here.
  const [pickedCurrency, setCurrency] = useState<SupportedCurrencyCode | null>(null);
  const currency = pickedCurrency ?? preferredCurrency;
  const [group, setGroup] = useState(initialGroup?.name ?? "");
  const [category, setCategory] = useState<BillCategory>("dining");
  const [mode, setMode] = useState<SplitMode>("equal");
  const [participants, setParticipants] = useState<string[]>(() =>
    initialGroup ? groupParticipants(initialGroup.members) : [creatorName || "You", "Friend"],
  );
  const [paidBy, setPaidBy] = useState(creatorName || "You");
  const [draft, setDraft] = useState("");
  const [exact, setExact] = useState<Record<string, string>>({});
  const [percent, setPercent] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [savedBill, setSavedBill] = useState<Bill | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    setParticipants((p) => p.map((x, i) => (i === 0 && x === "You" ? creatorName : x)));
  }, [creatorName]);
  useEffect(() => {
    setPaidBy((p) => (participants.includes(p) ? p : (participants.find(isSelf) ?? creatorName)));
  }, [creatorName, participants, isSelf]);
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
  // While unequal shares don't add up, the engine smears the gap across people; preview what was typed.
  const shareOf = (p: string) => {
    if (mode === "equal" || !formError) return splits.find((s) => s.participant === p)?.amount ?? 0;
    const typed = Number((mode === "exact" ? exact : percent)[p]) || 0;
    return mode === "exact" ? typed : roundToCurrency((total * typed) / 100, currency);
  };
  // Carry typed shares across Amount <-> Percent so the user doesn't retype them.
  const switchTo = (next: "exact" | "percentage") => {
    if (next === mode) return;
    setError("");
    setMode(next);
    const toPct = next === "percentage";
    const source = toPct ? exact : percent;
    const filled = participants.filter(
      (p) => source[p]?.trim() && Number.isFinite(Number(source[p])),
    );
    if (total <= 0 || !filled.length) return;
    const round = (n: number) => (toPct ? Math.round(n * 100) / 100 : roundToCurrency(n, currency));
    const target = toPct ? 100 : total;
    const converted = Object.fromEntries(
      filled.map((p) => [
        p,
        round(toPct ? (Number(source[p]) / total) * 100 : (total * Number(source[p])) / 100),
      ]),
    );
    // Rounding can leave a remainder; if the source split was complete, give it to the last member.
    if (!formError) {
      const last = filled[filled.length - 1];
      converted[last] = round(target - filled.slice(0, -1).reduce((s, p) => s + converted[p], 0));
    }
    const strings = Object.fromEntries(Object.entries(converted).map(([k, v]) => [k, String(v)]));
    (toPct ? setPercent : setExact)(strings);
  };
  const add = () => {
    const n = draft.trim();
    if (!n) return;
    setError("");
    if (participants.some((p) => p.toLowerCase() === n.toLowerCase()))
      setError("Participant already exists.");
    else setParticipants((p) => [...p, n]);
    setDraft("");
  };
  // paidBy falls back to the creator through the effect above when the payer is removed.
  const remove = (name: string) => {
    setError("");
    setParticipants((p) => p.filter((x) => x !== name));
    const drop = (x: Record<string, string>) =>
      Object.fromEntries(Object.entries(x).filter(([key]) => key !== name));
    setExact(drop);
    setPercent(drop);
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
      setSavedBill(await createBill.mutateAsync(parsed.data));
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
          <button type="button" aria-label="Back" onClick={() => void navigate({ to: "/" })}>
            <ArrowLeft size={20} />
          </button>
          <div>
            <h1>
              <span className="md:hidden">New expense</span>
              <span className="max-md:hidden">Add bill &amp; split</span>
            </h1>
            <p>
              <span className="md:hidden">Split a bill</span>
              <span className="max-md:hidden lg:hidden">
                Split equally or unequally by percentage (%) or amount ($)
              </span>
              <span className="max-lg:hidden">
                Select who paid and split equally or unequally with % and $ beside each member
              </span>
            </p>
          </div>
        </header>
        <section className="split-card amount-card">
          <div className="split-label-row">
            <span>Amount</span>
            <label className="currency-pill">
              <RefreshCw size={15} />
              <select
                aria-label="Currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as SupportedCurrencyCode)}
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
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="split-field">
            <span>Description</span>
            <input
              aria-label="Description"
              placeholder="What was it for?"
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
                  onChange={(e) => {
                    setGroup(e.target.value);
                    const selected = ownGroups.find((item) => item.name === e.target.value);
                    if (selected) {
                      const next = groupParticipants(selected.members);
                      setParticipants(next);
                      setPaidBy(next[0]);
                      setExact({});
                      setPercent({});
                    }
                  }}
                >
                  <option value="">No group</option>
                  {ownGroups.map((item) => (
                    <option key={item.id} value={item.name}>
                      {item.name}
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
            <h2>Who paid</h2>
            <span className="payer-pill">Paid by {paidBy}</span>
          </div>
          <div className="payer-chips">
            {participants.map((name) => (
              <button
                type="button"
                aria-pressed={name === paidBy}
                onClick={() => setPaidBy(name)}
                key={name}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="split-label-row">
            <h2>Split type</h2>
            <span>
              {formError ? format(total, currency) : `Matches ${format(total, currency)} · 100%`}
            </span>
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
                  onClick={() => !on && setMode(v === "Equal" ? "equal" : "exact")}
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
                  onClick={() => switchTo(v)}
                >
                  {v === "exact"
                    ? `Amount (${SUPPORTED_CURRENCIES[currency].symbol})`
                    : "Percentage (%)"}
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="participants-section">
          <div className="participants-heading">
            <h2>Members ({participants.length})</h2>
            <span>
              {mode === "equal"
                ? "Auto-calculated equally"
                : mode === "exact"
                  ? `${format(total - exactSum, currency)} left`
                  : `${Math.round((100 - percentSum) * 100) / 100}% left`}
            </span>
          </div>
          <div className="add-participant">
            <input
              aria-label="Add participant"
              value={draft}
              placeholder="Member name"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  add();
                }
              }}
            />
            <button type="button" onClick={add}>
              <UserRoundPlus size={16} /> Add
            </button>
          </div>
          {participants.map((p, i) => (
            <div className="participant-row" key={p}>
              <div className={`avatar avatar-${i}`}>
                {p
                  .split(" ")
                  .map((x) => x[0])
                  .join("")}
              </div>
              <div className="participant-name">
                <strong>{p}</strong>
                <span>{p === paidBy ? "Paid" : "Owes"}</span>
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
              <span className="member-share">
                {total ? Math.round((shareOf(p) / total) * 1000) / 10 : 0}%
              </span>
              <span className="participant-amount">{format(shareOf(p), currency)}</span>
              <button
                type="button"
                aria-label={`Remove ${p}`}
                className="grid size-11 place-items-center rounded-full text-muted-foreground"
                onClick={() => remove(p)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ))}
        </section>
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
        {(formError || error) && (
          <p
            className="split-error"
            role={error || (mode !== "equal" && formError) ? "alert" : undefined}
          >
            {error || formError}
          </p>
        )}
        {savedBill && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="status">Split saved.</p>
            <ShareBillSheet bill={savedBill} />
          </div>
        )}
        <footer className="split-dock">
          <div>
            <p>
              {mode === "equal"
                ? "Equal split"
                : mode === "exact"
                  ? `Unequal · Amount (${SUPPORTED_CURRENCIES[currency].symbol})`
                  : "Unequal · Percentage (%)"}{" "}
              · {participants.length} {participants.length === 1 ? "member" : "members"}
            </p>
            <strong>
              {mode === "equal"
                ? `${format(total / participants.length, currency)} each (${Math.round(1000 / participants.length) / 10}%)`
                : `${format(total, currency)} total`}
            </strong>
          </div>
          <button disabled={createBill.isPending || pending || Boolean(formError)} type="submit">
            {createBill.isPending || pending ? "Saving…" : "Save bill"}
          </button>
        </footer>
      </form>
    </main>
  );
}
