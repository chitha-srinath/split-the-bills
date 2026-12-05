import { computeItemizedSplits, createBillSchema, type BillLineItem } from "@bill-splitter/core";
import { createFileRoute } from "@tanstack/react-router";
import { type FormEvent, useMemo, useState } from "react";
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
  const { convertAndFormat } = useCurrency();
  const createBill = useCreateBill();
  const [receipt, setReceipt] = useState<ParsedReceipt>(() =>
    parseReceiptPreset("ichiran-shibuya"),
  );
  const [participants] = useState([creatorName, "Friend"]);
  const [active, setActive] = useState(creatorName);
  const [assignments, setAssignments] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      parseReceiptPreset("ichiran-shibuya").items.map((item) => [item.id, [creatorName, "Friend"]]),
    ),
  );
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const items: BillLineItem[] = receipt.items.map((item) => ({
    ...item,
    participants: assignments[item.id] ?? [],
  }));
  const itemized = useMemo(
    () => computeItemizedSplits({ totalAmount: receipt.total, currency: receipt.currency, items }),
    [items, receipt.currency, receipt.total],
  );
  const yourShare = itemized.splits
    .filter((split) => isSelf(split.participant))
    .reduce((sum, split) => sum + split.amount, 0);

  const choosePreset = (key: string) => {
    const next = parseReceiptPreset(key);
    setReceipt(next);
    setAssignments(
      Object.fromEntries(next.items.map((item) => [item.id, [creatorName, "Friend"]])),
    );
  };
  const toggle = (itemId: string) =>
    setAssignments((current) => {
      const assigned = current[itemId] ?? [];
      return {
        ...current,
        [itemId]: assigned.includes(active)
          ? assigned.filter((name) => name !== active)
          : [...assigned, active],
      };
    });
  const upload = (file?: File) => {
    if (!file) return;
    const next = parseUploadedReceipt(file);
    setReceipt(next);
    setAssignments(
      Object.fromEntries(next.items.map((item) => [item.id, [creatorName, "Friend"]])),
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    if (items.some((item) => item.participants.length === 0)) {
      setError("Assign every item before saving.");
      return;
    }
    const parsed = createBillSchema.safeParse({
      title: receipt.merchant,
      totalAmount: itemized.roundedTotal,
      currency: receipt.currency,
      paidBy: participants[0],
      participants,
      splitMode: "exact",
      splits: itemized.splits,
      category: "dining",
      items,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the receipt.");
      return;
    }
    setError("");
    try {
      await createBill.mutateAsync(parsed.data);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save receipt.");
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 pb-24 md:p-8">
      <header>
        <p className="text-sm font-semibold text-primary">Smart receipt</p>
        <h1 className="text-3xl font-bold">Scan and assign</h1>
      </header>
      <form className="grid gap-6 lg:grid-cols-[18rem_1fr]" onSubmit={submit}>
        <aside className="space-y-4 rounded-3xl bg-card p-4">
          <img alt="Illustrated receipt preview" className="w-full" src={receiptPreview} />
          <label className="grid gap-2">
            Sample receipt
            <select
              className="min-h-11 rounded-xl border px-3"
              defaultValue="ichiran-shibuya"
              onChange={(e) => choosePreset(e.target.value)}
            >
              <option value="ichiran-shibuya">Ichiran Shibuya</option>
              <option value="subway-usd">Subway</option>
              <option value="cafe-krw">Seoul Cafe</option>
            </select>
          </label>
          <label className="grid gap-2">
            Upload receipt
            <input
              accept="image/*"
              className="min-h-11"
              onChange={(e) => upload(e.target.files?.[0])}
              type="file"
            />
          </label>
        </aside>
        <section className="space-y-5 rounded-3xl bg-card p-5">
          <div>
            <h2 className="text-xl font-bold">{receipt.merchant}</h2>
            <AmountText>
              {new Intl.NumberFormat(undefined, {
                style: "currency",
                currency: receipt.currency,
              }).format(receipt.total)}
            </AmountText>
          </div>
          <div className="flex flex-wrap gap-2" aria-label="Active participant">
            {participants.map((person) => (
              <button
                className="min-h-11 rounded-full border px-4 data-[active=true]:bg-primary data-[active=true]:text-primary-foreground"
                data-active={active === person}
                key={person}
                onClick={() => setActive(person)}
                type="button"
              >
                {person}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {receipt.items.map((item) => (
              <button
                className="flex min-h-14 w-full items-center justify-between rounded-2xl border p-3 text-left"
                key={item.id}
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
                  <AmountText>
                    {new Intl.NumberFormat(undefined, {
                      style: "currency",
                      currency: receipt.currency,
                    }).format(item.amount)}
                  </AmountText>
                  <small className="block">{convertAndFormat(item.amount, receipt.currency)}</small>
                </span>
              </button>
            ))}
          </div>
          <div className="flex justify-between rounded-2xl bg-muted p-4">
            <strong>Your share</strong>
            <AmountText>
              {new Intl.NumberFormat(undefined, {
                style: "currency",
                currency: receipt.currency,
              }).format(yourShare)}
            </AmountText>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {saved && <p role="status">Receipt saved.</p>}
          <button
            className="min-h-11 w-full rounded-full bg-primary text-primary-foreground disabled:opacity-50"
            disabled={createBill.isPending}
            type="submit"
          >
            {createBill.isPending ? "Saving…" : "Confirm itemized split"}
          </button>
        </section>
      </form>
    </main>
  );
}
