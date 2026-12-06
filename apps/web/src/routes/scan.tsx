import { computeItemizedSplits, createBillSchema, type BillLineItem } from "@bill-splitter/core";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import receiptPreview from "../assets/receipt-preview.svg";
import { AmountText } from "../components/amount-text";
import { useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { useCreateBill } from "../lib/api-client";
import {
  parseReceiptPreset,
  parseUploadedReceipt,
  type ParsedReceipt,
} from "../lib/receipt-parser";

export const Route = createFileRoute("/scan")({ component: ScanPage });

export function ScanPage() {
  const { creatorName, isSelf } = useSelfAliases();
  const { convertAndFormat, format } = useCurrency();
  const createBill = useCreateBill();
  const [receipt, setReceipt] = useState<ParsedReceipt>(() =>
    parseReceiptPreset("ichiran-shibuya"),
  );
  const [participants, setParticipants] = useState([creatorName, "Friend"]);
  const [paidBy, setPaidBy] = useState(creatorName);
  const [group, setGroup] = useState("");
  const [category, setCategory] = useState("dining");
  const [active, setActive] = useState(creatorName);
  const [assignments, setAssignments] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      parseReceiptPreset("ichiran-shibuya").items.map((item) => [item.id, [creatorName, "Friend"]]),
    ),
  );
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [preset, setPreset] = useState("ichiran-shibuya");
  const [preview, setPreview] = useState<string | null>(null);
  const [tax, setTax] = useState(() => parseReceiptPreset("ichiran-shibuya").tax);
  const [tip, setTip] = useState(() => parseReceiptPreset("ichiran-shibuya").tip);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(() => {
    setParticipants((p) => p.map((x, i) => (i === 0 ? creatorName : x)));
  }, [creatorName]);
  useEffect(() => {
    setPaidBy((p) => (participants.includes(p) ? p : creatorName));
  }, [creatorName, participants]);

  const items: BillLineItem[] = receipt.items.map((item) => ({
    ...item,
    participants: (assignments[item.id] ?? []).filter((name) => participants.includes(name)),
  }));
  const itemized = useMemo(() => {
    const calculated = computeItemizedSplits({
      totalAmount: items.reduce((sum, item) => sum + item.amount, 0) + tax + tip,
      currency: receipt.currency,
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
  }, [items, participants, receipt.currency, receipt.subtotal, tax, tip]);
  const yourShare = itemized.splits
    .filter((split) => isSelf(split.participant))
    .reduce((sum, split) => sum + split.amount, 0);
  const scanError =
    participants.length === 0
      ? "Add at least one participant."
      : items.some((item) => item.participants.length === 0)
        ? "Assign every item before saving; check each participant."
        : "";

  const choosePreset = (key: string) => {
    if (preview) {
      URL.revokeObjectURL(preview);
      setPreview(null);
    }
    setPreset(key);
    const next = parseReceiptPreset(key);
    setReceipt(next);
    setTax(next.tax);
    setTip(next.tip);
    setAssignments(Object.fromEntries(next.items.map((item) => [item.id, participants])));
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
  const upload = (file?: File) => {
    if (!file) return;
    const next = parseUploadedReceipt(file);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : null);
    setReceipt(next);
    setTax(next.tax);
    setTip(next.tip);
    setAssignments(Object.fromEntries(next.items.map((item) => [item.id, participants])));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    if (!participants.length) {
      setError("Add at least one participant.");
      return;
    }
    if (items.some((item) => item.participants.length === 0)) {
      setError("Assign every item before saving.");
      return;
    }
    const parsed = createBillSchema.safeParse({
      title: receipt.merchant,
      totalAmount: itemized.roundedTotal,
      currency: receipt.currency,
      paidBy,
      participants,
      splitMode: "exact",
      splits: itemized.splits,
      category,
      items,
      group: group.trim() || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the receipt.");
      return;
    }
    setError("");
    try {
      setPending(true);
      await createBill.mutateAsync(parsed.data);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save receipt.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 pb-24 md:p-8">
      <header>
        <p className="text-sm font-semibold text-primary">Receipt scan</p>
        <h1 className="text-3xl font-bold">Receipt Scan &amp; Itemized Split</h1>
      </header>
      <form className="grid gap-6 lg:grid-cols-[18rem_1fr]" onSubmit={submit}>
        <aside className="space-y-4 rounded-3xl bg-card p-4">
          <img
            alt={preview ? "Uploaded receipt preview" : "Illustrated receipt preview"}
            className="w-full"
            src={preview || receiptPreview}
          />
          <label className="grid gap-2">
            Receipt source
            <select
              aria-label="Sample receipt"
              className="min-h-11 rounded-xl border px-3"
              value={preset}
              onChange={(e) => choosePreset(e.target.value)}
            >
              <option value="ichiran-shibuya">Ichiran Shibuya</option>
              <option value="subway-usd">Subway</option>
              <option value="cafe-krw">Seoul Cafe</option>
            </select>
          </label>
          <label className="grid gap-2">
            Upload an image
            <input
              accept="image/*"
              aria-label="Upload receipt"
              className="min-h-11"
              onChange={(e) => upload(e.target.files?.[0])}
              type="file"
            />
          </label>
        </aside>
        <section className="space-y-5 rounded-3xl bg-card p-5">
          <div>
            <label>
              Merchant
              <input
                aria-label="Merchant"
                value={receipt.merchant}
                onChange={(e) => setReceipt((r) => ({ ...r, merchant: e.target.value }))}
              />
            </label>
            <AmountText>{format(itemized.roundedTotal, receipt.currency)}</AmountText>
            <small>{convertAndFormat(itemized.roundedTotal, receipt.currency)}</small>
            <label>
              Tax
              <input
                aria-label="Tax"
                type="number"
                value={tax}
                onChange={(e) => setTax(Number(e.target.value) || 0)}
              />
            </label>
            <label>
              Tip
              <input
                aria-label="Tip"
                type="number"
                value={tip}
                onChange={(e) => setTip(Number(e.target.value) || 0)}
              />
            </label>
          </div>
          <div role="group" className="flex flex-wrap gap-2" aria-label="Active participant">
            {participants.map((person) => (
              <button
                className="min-h-11 rounded-full border px-4 data-[active=true]:bg-primary data-[active=true]:text-primary-foreground"
                data-active={active === person}
                aria-pressed={active === person}
                key={person}
                onClick={() => setActive(person)}
                type="button"
              >
                {person}
              </button>
            ))}
          </div>
          <div>
            <label>
              Payer
              <select
                aria-label="Paid by"
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
              >
                {participants.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Group
              <input aria-label="Group" value={group} onChange={(e) => setGroup(e.target.value)} />
            </label>
            <label>
              Category
              <select
                aria-label="Category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="dining">dining</option>
                <option value="meal">meal</option>
              </select>
            </label>
          </div>
          <div>
            <input
              aria-label="Add participant"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const n = e.currentTarget.value.trim();
                  if (n && !participants.includes(n)) {
                    setParticipants((p) => [...p, n]);
                    e.currentTarget.value = "";
                  }
                }
              }}
            />
            <button
              type="button"
              onClick={() => {
                const el = document.querySelector<HTMLInputElement>(
                  '[aria-label="Add participant"]',
                );
                const n = el?.value.trim();
                if (n && !participants.includes(n)) {
                  setParticipants((p) => [...p, n]);
                  if (el) el.value = "";
                }
              }}
            >
              Add
            </button>
            {participants.map((p) => (
              <button
                type="button"
                aria-label={`Remove ${p}`}
                key={p}
                onClick={() => {
                  setParticipants((x) => x.filter((y) => y !== p));
                  setAssignments((current) =>
                    Object.fromEntries(
                      Object.entries(current).map(([itemId, names]) => [
                        itemId,
                        names.filter((name) => name !== p),
                      ]),
                    ),
                  );
                  if (active === p) setActive(creatorName);
                  if (paidBy === p) setPaidBy(creatorName);
                }}
              >
                Remove {p}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {receipt.items.map((item) => (
              <div key={item.id} className="flex gap-2">
                <input
                  aria-label={`${item.name} name`}
                  value={item.name}
                  onChange={(e) =>
                    setReceipt((r) => ({
                      ...r,
                      items: r.items.map((i) =>
                        i.id === item.id ? { ...i, name: e.target.value } : i,
                      ),
                    }))
                  }
                />
                <input
                  aria-label={`${item.name} amount`}
                  value={item.amount}
                  onChange={(e) =>
                    setReceipt((r) => ({
                      ...r,
                      items: r.items.map((i) =>
                        i.id === item.id ? { ...i, amount: Number(e.target.value) || 0 } : i,
                      ),
                    }))
                  }
                />
                <button
                  className="flex min-h-14 w-full items-center justify-between rounded-2xl border p-3 text-left"
                  key={item.id}
                  aria-label={`Toggle ${item.name} assignment`}
                  aria-pressed={(assignments[item.id] ?? []).includes(active)}
                  onClick={() => toggle(item.id)}
                  type="button"
                >
                  <span>
                    <strong>{item.name}</strong>
                    <small className="block">
                      {(assignments[item.id] ?? []).join(", ") || "Unassigned"}
                    </small>
                  </span>
                  <span className="text-right">
                    <AmountText>{format(item.amount, receipt.currency)}</AmountText>
                    <small className="block">
                      {convertAndFormat(item.amount, receipt.currency)}
                    </small>
                  </span>
                </button>
              </div>
            ))}
          </div>
          <div aria-label="Your share" className="flex justify-between rounded-2xl bg-muted p-4">
            <strong>Your share</strong>
            <AmountText>{format(yourShare, receipt.currency)}</AmountText>
          </div>
          <div aria-label="Per-person shares" className="space-y-2">
            {itemized.splits.map((split) => (
              <div className="flex justify-between" key={split.participant}>
                <span>{split.participant}</span>
                <AmountText>{format(split.amount, receipt.currency)}</AmountText>
              </div>
            ))}
          </div>
          {(error || scanError) && (
            <p role="alert" className="text-destructive">
              {scanError || error}
            </p>
          )}
          {saved && <p role="status">Receipt saved.</p>}
          <button
            aria-label="Confirm itemized split"
            className="min-h-11 w-full rounded-full bg-primary text-primary-foreground disabled:opacity-50"
            disabled={createBill.isPending || pending || Boolean(scanError)}
            type="submit"
          >
            {createBill.isPending || pending ? "Saving…" : "Split & send"}
          </button>
        </section>
      </form>
    </main>
  );
}
