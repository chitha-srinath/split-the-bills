import { type FormEvent, useEffect, useState } from "react";
import { Check, ClipboardCopy, Loader2 } from "lucide-react";

import {
  APP_NAME,
  SUPPORTED_CURRENCIES,
  computeBillSplits,
  detectDefaultCurrency,
  formatCurrency,
  formatSplitForChat,
} from "@bill-splitter/core";
import { Button } from "@bill-splitter/ui/components/button";
import { Input } from "@bill-splitter/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@bill-splitter/ui/components/select";
import { Tabs, TabsList, TabsTrigger } from "@bill-splitter/ui/components/tabs";

import { ParticipantChipInput } from "./ParticipantChipInput";

type SplitMode = "equal" | "exact" | "percentage";

interface SplitCalculatorProps {
  mode: "sandbox" | "create";
  /** called when create mode successfully posts a bill */
  onCreated?: (bill: unknown) => void;
  onClose?: () => void;
}

const CURRENCY_CODES = Object.keys(SUPPORTED_CURRENCIES) as (keyof typeof SUPPORTED_CURRENCIES)[];

export function SplitCalculator({ mode, onCreated, onClose }: SplitCalculatorProps) {
  const [title, setTitle] = useState("");
  const [totalAmount, setTotalAmount] = useState<number | "">("");
  const [currency, setCurrency] = useState(() => detectDefaultCurrency());
  const [splitMode, setSplitMode] = useState<SplitMode>("equal");
  const [participants, setParticipants] = useState<string[]>([]);
  const [paidBy, setPaidBy] = useState("");
  const [group, setGroup] = useState("");
  const [exactAmounts, setExactAmounts] = useState<Record<string, number>>({});
  const [percentages, setPercentages] = useState<Record<string, number>>({});
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Keep paidBy in sync with participants
  useEffect(() => {
    if (participants.length > 0 && !participants.includes(paidBy)) {
      setPaidBy(participants[0]);
    }
    if (participants.length === 0) {
      setPaidBy("");
    }
  }, [participants, paidBy]);

  const totalNum = typeof totalAmount === "number" ? totalAmount : 0;

  // Compute live splits
  const liveSplits =
    participants.length > 0 && totalNum > 0
      ? computeBillSplits({
          totalAmount: totalNum,
          currency,
          participants,
          paidBy: paidBy || participants[0] || "",
          splitMode,
          splits: participants.map((p) => ({
            participant: p,
            amount: splitMode === "exact" ? (exactAmounts[p] ?? 0) : 0,
            percentage: splitMode === "percentage" ? (percentages[p] ?? 0) : undefined,
            settled: false,
          })),
          customAmounts: splitMode === "exact" ? exactAmounts : undefined,
          customPercentages: splitMode === "percentage" ? percentages : undefined,
        })
      : [];

  // Remaining unallocated (exact mode)
  const exactAllocated = Object.values(exactAmounts).reduce((sum, v) => sum + v, 0);
  const exactRemaining = totalNum - exactAllocated;

  // Percentage sum
  const percentageSum = Object.values(percentages).reduce((sum, v) => sum + v, 0);

  async function handleCopy() {
    if (!title || totalNum <= 0 || participants.length === 0) return;
    const chatText = formatSplitForChat({
      title,
      totalAmount: totalNum,
      currency,
      paidBy: paidBy || participants[0] || "",
      splits: liveSplits,
      group: group || null,
    });
    try {
      await navigator.clipboard.writeText(chatText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback: ignore
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (mode !== "create") return;
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/bills", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          totalAmount: totalNum,
          currency,
          participants,
          paidBy: paidBy || participants[0],
          splitMode,
          splits: liveSplits.map(({ participant, amount, percentage }) => ({
            participant,
            amount,
            ...(percentage !== undefined ? { percentage } : {}),
            settled: false,
          })),
          group: group.trim() || undefined,
        }),
      });
      if (!response.ok) {
        const body = (await response.json()) as { error?: string };
        setError(body.error ?? "Could not create bill.");
        return;
      }
      const bill = await response.json();
      onCreated?.(bill);
      onClose?.();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const isValid =
    title.trim().length > 0 && totalNum > 0 && participants.length > 0 && paidBy !== "";

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-5"
      noValidate
      aria-label="Split calculator"
    >
      {/* Title */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-muted-foreground" htmlFor="split-title">
          Title
        </label>
        <Input
          id="split-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Dinner, Trip, Groceries…"
          className="min-h-11"
          required
        />
      </div>

      {/* Amount + Currency */}
      <div className="flex gap-3">
        <div className="flex-1 space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground" htmlFor="split-amount">
            Total amount
          </label>
          <Input
            id="split-amount"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            value={totalAmount}
            onChange={(e) => setTotalAmount(e.target.value === "" ? "" : Number(e.target.value))}
            placeholder="0.00"
            className="min-h-11"
            required
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground" htmlFor="split-currency">
            Currency
          </label>
          <Select
            value={currency}
            onValueChange={(val: string | null) => {
              if (val) setCurrency(val);
            }}
          >
            <SelectTrigger id="split-currency" className="min-h-11" aria-label="Currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCY_CODES.map((code) => (
                <SelectItem key={code} value={code}>
                  {code} ({SUPPORTED_CURRENCIES[code].symbol})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Participants */}
      <ParticipantChipInput value={participants} onChange={setParticipants} />

      {/* Paid by */}
      {participants.length > 0 && (
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground" htmlFor="split-paidby">
            Paid by
          </label>
          <Select
            value={paidBy}
            onValueChange={(val: string | null) => {
              if (val) setPaidBy(val);
            }}
          >
            <SelectTrigger id="split-paidby" className="min-h-11 w-full" aria-label="Paid by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {participants.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Split mode tabs */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-muted-foreground">Split method</label>
        <Tabs value={splitMode} onValueChange={(val: string) => setSplitMode(val as SplitMode)}>
          <TabsList className="h-auto min-h-11 w-full p-1">
            <TabsTrigger value="equal" className="min-h-10 flex-1">
              Equal
            </TabsTrigger>
            <TabsTrigger value="exact" className="min-h-10 flex-1">
              Exact
            </TabsTrigger>
            <TabsTrigger value="percentage" className="min-h-10 flex-1">
              Percentage
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Exact / Percentage inputs */}
      {splitMode === "exact" && participants.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
            <span>Custom amounts</span>
            <span
              className={`tabular-nums ${exactRemaining < -0.01 ? "text-destructive" : exactRemaining > 0.01 ? "text-warning" : "text-success"}`}
            >
              Remaining: {formatCurrency(exactRemaining, currency)}
            </span>
          </div>
          {participants.map((p) => (
            <div key={p} className="flex items-center gap-2">
              <span className="w-20 truncate text-xs font-semibold">{p}</span>
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={exactAmounts[p] ?? ""}
                onChange={(e) =>
                  setExactAmounts((prev) => ({
                    ...prev,
                    [p]: e.target.value === "" ? 0 : Number(e.target.value),
                  }))
                }
                placeholder="0.00"
                className="min-h-11 flex-1"
                aria-label={`Amount for ${p}`}
              />
            </div>
          ))}
        </div>
      )}

      {splitMode === "percentage" && participants.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
            <span>Percentages</span>
            <span
              className={`tabular-nums ${Math.abs(percentageSum - 100) > 0.01 ? "text-destructive" : "text-success"}`}
            >
              Total: {percentageSum.toFixed(1)}%
            </span>
          </div>
          {participants.map((p) => (
            <div key={p} className="flex items-center gap-2">
              <span className="w-20 truncate text-xs font-semibold">{p}</span>
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.1"
                value={percentages[p] ?? ""}
                onChange={(e) =>
                  setPercentages((prev) => ({
                    ...prev,
                    [p]: e.target.value === "" ? 0 : Number(e.target.value),
                  }))
                }
                placeholder="0"
                className="min-h-11 flex-1"
                aria-label={`Percentage for ${p}`}
              />
              <span className="text-xs text-muted-foreground">%</span>
            </div>
          ))}
        </div>
      )}

      {/* Optional group */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-muted-foreground" htmlFor="split-group">
          Group <span className="font-normal opacity-60">(optional)</span>
        </label>
        <Input
          id="split-group"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
          placeholder="Trip, Household…"
          className="min-h-11"
          maxLength={60}
        />
      </div>

      {/* Live preview */}
      {liveSplits.length > 0 && (
        <div className="rounded-xl border border-border/60 bg-muted/40 p-4 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Live split preview
          </p>
          {liveSplits.map((split) => (
            <div key={split.participant} className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">{split.participant}</span>
              <span className="tabular-nums text-sm font-black text-primary">
                {formatCurrency(split.amount, currency)}
              </span>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p
          className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive"
          role="alert"
        >
          {error}
        </p>
      )}

      {/* Actions */}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="touch"
          className="flex-1"
          disabled={!isValid}
          onClick={() => void handleCopy()}
          aria-label="Copy split for chat"
        >
          {copied ? (
            <>
              <Check className="size-4 text-success" />
              Copied!
            </>
          ) : (
            <>
              <ClipboardCopy className="size-4" />
              Copy split for chat
            </>
          )}
        </Button>

        {mode === "create" && (
          <Button type="submit" size="touch" className="flex-1" disabled={!isValid || submitting}>
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              `Save to ${APP_NAME}`
            )}
          </Button>
        )}
      </div>
    </form>
  );
}
