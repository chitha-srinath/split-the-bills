import type { Bill } from "@bill-splitter/core";
import { barY, defineChart } from "@tanstack/charts";
import { Chart } from "@tanstack/charts/react";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { useForm } from "@tanstack/react-form";
import { Link, createFileRoute } from "@tanstack/react-router";
import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Plus,
  ReceiptText,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  WalletCards,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCurrency } from "../hooks/use-currency";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/")({
  component: HomePage,
});

const features = tableFeatures({});

function InteractiveSandbox() {
  const { format, symbol } = useCurrency();
  const [title, setTitle] = useState("Weekend in Goa");
  const [totalAmount, setTotalAmount] = useState<number>(12480);
  const [participants, setParticipants] = useState<string[]>(["Asha", "Ravi", "Maya", "Srinath"]);
  const [newParticipant, setNewParticipant] = useState("");
  const [copied, setCopied] = useState(false);

  const perPerson = participants.length > 0 ? totalAmount / participants.length : 0;

  const handleAddParticipant = () => {
    const trimmed = newParticipant.trim();
    if (trimmed && !participants.includes(trimmed)) {
      setParticipants([...participants, trimmed]);
      setNewParticipant("");
    }
  };

  const handleRemoveParticipant = (name: string) => {
    if (participants.length > 1) {
      setParticipants(participants.filter((p) => p !== name));
    }
  };

  const handleCopy = async () => {
    const text = [
      `🧾 ${title} (${format(totalAmount)})`,
      `👥 Split between ${participants.length} friends — Each pays ${format(perPerson)}:`,
      ...participants.map((p) => `  • ${p}: ${format(perPerson)}`),
      `✨ Split via Splitly`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback
    }
  };

  return (
    <div
      id="sandbox"
      className="bento-card bento-glow mx-auto w-full max-w-xl p-5 sm:p-7 space-y-6"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border/60 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="grid size-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-500">
              <ShieldCheck className="size-4" />
            </span>
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-500">
              Interactive Live Demo
            </span>
          </div>
          <h3 className="text-xl font-black tracking-tight text-gradient">Try a live split</h3>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 text-xs font-bold text-foreground shadow-xs transition-all hover:bg-muted"
        >
          {copied ? (
            <>
              <Check className="size-3.5 text-emerald-500" />
              <span className="text-emerald-500 font-bold">Copied to chat!</span>
            </>
          ) : (
            <>
              <Share2 className="size-3.5" />
              <span>Copy for chat</span>
            </>
          )}
        </button>
      </div>

      {/* Inputs */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground">Expense title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="min-h-10 w-full rounded-xl border border-border/80 bg-background/80 px-3 text-sm font-semibold outline-hidden focus:border-primary"
            placeholder="e.g. Dinner, Trip"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground">Total amount ({symbol})</label>
          <div className="relative flex items-center">
            <span className="absolute left-3 text-xs font-bold text-muted-foreground">
              {symbol}
            </span>
            <input
              type="number"
              min="1"
              value={totalAmount || ""}
              onChange={(e) => setTotalAmount(Math.max(0, Number(e.target.value)))}
              className="min-h-10 w-full rounded-xl border border-border/80 bg-background/80 pl-7 pr-3 text-sm font-black outline-hidden focus:border-primary"
              placeholder="0.00"
            />
          </div>
        </div>
      </div>

      {/* Participant Chips */}
      <div className="space-y-2">
        <label className="text-xs font-bold text-muted-foreground">
          Squad members ({participants.length})
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {participants.map((p, idx) => {
            const colors = [
              "bg-violet-500/15 text-violet-400 border-violet-500/20",
              "bg-cyan-500/15 text-cyan-400 border-cyan-500/20",
              "bg-emerald-500/15 text-emerald-400 border-emerald-500/20",
              "bg-amber-500/15 text-amber-400 border-amber-500/20",
            ];
            const colorClass = colors[idx % colors.length];
            return (
              <span
                key={p}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${colorClass}`}
              >
                <span>{p}</span>
                {participants.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveParticipant(p)}
                    className="opacity-70 hover:opacity-100"
                    aria-label={`Remove ${p}`}
                  >
                    <X className="size-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>

        {/* Add Friend Input */}
        <div className="flex gap-2 pt-1">
          <input
            value={newParticipant}
            onChange={(e) => setNewParticipant(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddParticipant();
              }
            }}
            placeholder="Add friend (e.g. Liam, Chloe)…"
            className="min-h-9 flex-1 rounded-xl border border-border/70 bg-background/60 px-3 text-xs outline-hidden focus:border-primary"
          />
          <button
            type="button"
            onClick={handleAddParticipant}
            disabled={!newParticipant.trim()}
            className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-secondary px-3 text-xs font-bold text-secondary-foreground hover:bg-secondary/80 disabled:opacity-40"
          >
            <Plus className="size-3.5" /> Add
          </button>
        </div>
      </div>

      {/* Split Result Card */}
      <div className="rounded-2xl border border-primary/30 bg-primary/10 p-5 text-foreground space-y-3">
        <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
          <span>Split between {participants.length} friends</span>
          <Users className="size-4 text-primary" />
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold">Each person pays</span>
          <span className="text-3xl font-black text-primary tracking-tight">
            {format(perPerson)}
          </span>
        </div>
        <div className="flex items-center gap-2 pt-2 border-t border-primary/20 text-xs font-bold text-emerald-500">
          <CheckCircle2 className="size-4" />
          <span>Everyone is settled · 0 math headaches</span>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof ReceiptText;
  label: string;
  value: string;
}) {
  return (
    <article className="bento-card flex items-center gap-4 p-5">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary shadow-xs">
        <Icon className="size-6" />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="truncate text-2xl font-black tracking-tight mt-0.5">{value}</p>
      </div>
    </article>
  );
}

function HomePage() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const { format } = useCurrency();
  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadBills = useCallback(async () => {
    if (!session) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const response = await fetch("/api/bills", { credentials: "include" });
    if (!response.ok) {
      setError("Could not load your bills.");
      setLoading(false);
      return;
    }

    const body = (await response.json()) as { bills: Bill[] };
    setBills(body.bills);
    setError("");
    setLoading(false);
  }, [session]);

  useEffect(() => {
    void loadBills();
  }, [loadBills]);

  // Unauthenticated Visitor View: High-conversion B2C landing
  if (!session && !sessionPending) {
    return (
      <div className="space-y-16 pb-12">
        {/* Hero Section */}
        <section className="grid items-center gap-12 py-8 lg:grid-cols-[1.1fr_0.9fr] lg:py-16">
          <div className="max-w-3xl space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1.5 text-xs font-bold text-primary backdrop-blur-md">
              <Sparkles className="size-3.5" />
              Live bill splitting for squads worldwide
            </div>
            <h1 className="text-5xl font-black tracking-tight sm:text-6xl lg:text-7xl text-gradient">
              Split the bill.
              <span className="block text-gradient-primary">Keep the friendship.</span>
            </h1>
            <p className="max-w-xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
              From dinner runs to festival getaways, Splitly calculates fair shares instantly,
              tracks balances, and copies splits to group chats in 1 tap.
            </p>

            <div className="flex flex-col gap-3 sm:flex-row pt-2">
              <Link
                to="/auth"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-primary px-7 text-sm font-bold text-primary-foreground shadow-lg shadow-primary/25 transition-all hover:-translate-y-0.5 hover:bg-primary/90 hover:shadow-primary/40 hover:no-underline"
              >
                Start splitting free
                <ArrowRight className="size-4" />
              </Link>
              <a
                href="#sandbox"
                className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-border/80 bg-card/80 px-6 text-sm font-bold text-foreground transition-all hover:bg-muted hover:no-underline"
              >
                Try a live split
              </a>
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-semibold text-muted-foreground pt-2">
              {["Zero spreadsheets", "Multi-currency ($ € £ ₹ ¥)", "1-tap chat export"].map(
                (item) => (
                  <span className="flex items-center gap-1.5" key={item}>
                    <Check className="size-4 text-emerald-500" /> {item}
                  </span>
                ),
              )}
            </div>
          </div>

          <InteractiveSandbox />
        </section>

        {/* Feature Bento Grid */}
        <section id="how-it-works" className="grid gap-5 sm:grid-cols-3">
          {[
            [
              ReceiptText,
              "Add the expense",
              "Record what was spent in seconds with zero math friction.",
            ],
            [
              Users,
              "Choose your squad",
              "Pick friends and calculate exact equal or custom per-person shares.",
            ],
            [
              BarChart3,
              "Stay in the clear",
              "Share formatted breakdowns directly to WhatsApp or iMessage.",
            ],
          ].map(([Icon, title, copy], index) => {
            const FeatureIcon = Icon as typeof ReceiptText;
            return (
              <article
                className="bento-card p-6 flex flex-col justify-between space-y-4"
                key={title as string}
              >
                <div className="flex items-center justify-between">
                  <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary">
                    <FeatureIcon className="size-5" />
                  </span>
                  <span className="font-mono text-xs font-bold text-muted-foreground">
                    0{index + 1}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold">{title as string}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{copy as string}</p>
                </div>
              </article>
            );
          })}
        </section>
      </div>
    );
  }

  const totalSpent = bills.reduce((total, bill) => total + bill.totalAmount, 0);
  const peopleCount = new Set(bills.flatMap((bill) => bill.participants)).size;

  return (
    <div className="space-y-8 pb-12">
      {/* Workspace Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-primary">Squad Workspace</p>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl text-gradient">
            Good to see you{session?.user.name ? `, ${session.user.name}` : ""}.
          </h1>
          <p className="text-sm text-muted-foreground">
            Here is the live breakdown of your shared spending.
          </p>
        </div>
        <a
          href="#new-bill"
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:bg-primary/90 hover:no-underline"
        >
          <Plus className="size-4" /> Add bill
        </a>
      </div>

      {/* Metrics Row */}
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={WalletCards} label="Total recorded" value={format(totalSpent)} />
        <StatCard icon={ReceiptText} label="Bills created" value={String(bills.length)} />
        <StatCard icon={Users} label="People included" value={String(peopleCount)} />
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-semibold text-destructive">
          {error}
        </div>
      )}

      {/* Form & Visual Spending Bento */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <BillForm
          onCreated={(bill) => {
            setBills((current) => [bill, ...current]);
            setError("");
          }}
          onError={setError}
        />
        <SpendingChart bills={bills} />
      </div>

      <BillsTable bills={bills} loading={loading} />
    </div>
  );
}

function BillForm({
  onCreated,
  onError,
}: {
  onCreated: (bill: Bill) => void;
  onError: (message: string) => void;
}) {
  const { symbol } = useCurrency();
  const [participantInput, setParticipantInput] = useState("");
  const [participantsList, setParticipantsList] = useState<string[]>([]);

  const form = useForm({
    defaultValues: { title: "", totalAmount: 0 },
    onSubmit: async ({ value, formApi }) => {
      if (participantsList.length === 0) {
        onError("Please add at least one participant.");
        return;
      }

      const response = await fetch("/api/bills", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: value.title.trim(),
          totalAmount: value.totalAmount,
          participants: participantsList,
        }),
      });

      if (!response.ok) {
        onError("Could not create the bill. Check the entered values and try again.");
        return;
      }

      onCreated((await response.json()) as Bill);
      formApi.reset();
      setParticipantsList([]);
      setParticipantInput("");
    },
  });

  const handleAddParticipant = () => {
    const trimmed = participantInput.trim();
    if (trimmed && !participantsList.includes(trimmed)) {
      setParticipantsList([...participantsList, trimmed]);
      setParticipantInput("");
    }
  };

  return (
    <section id="new-bill" className="bento-card scroll-mt-24 p-5 sm:p-6 space-y-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
          <Plus className="size-5" />
        </span>
        <div>
          <h3 className="text-base font-bold">Add a bill</h3>
          <p className="text-xs text-muted-foreground">Split a new shared expense with friends.</p>
        </div>
      </div>

      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field
          name="title"
          validators={{
            onBlur: ({ value }) => (value.trim() ? undefined : "Enter a bill title"),
          }}
        >
          {(field) => (
            <div className="space-y-1">
              <label className="text-xs font-bold text-muted-foreground">Title</label>
              <input
                className="min-h-10 w-full rounded-xl border border-border/80 bg-background/80 px-3 text-sm font-semibold outline-hidden focus:border-primary"
                name={field.name}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="Dinner, Groceries, Hotel…"
                required
              />
              {field.state.meta.errors.length > 0 && (
                <span className="text-[0.7rem] text-destructive">
                  {field.state.meta.errors.join(", ")}
                </span>
              )}
            </div>
          )}
        </form.Field>

        <form.Field
          name="totalAmount"
          validators={{
            onChange: ({ value }) => (value > 0 ? undefined : "Amount must be greater than zero"),
          }}
        >
          {(field) => (
            <div className="space-y-1">
              <label className="text-xs font-bold text-muted-foreground">
                Total amount ({symbol})
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-xs font-bold text-muted-foreground">
                  {symbol}
                </span>
                <input
                  className="min-h-10 w-full rounded-xl border border-border/80 bg-background/80 pl-7 pr-3 text-sm font-black outline-hidden focus:border-primary"
                  name={field.name}
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={field.state.value || ""}
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.valueAsNumber)}
                  placeholder="0.00"
                  required
                />
              </div>
              {field.state.meta.errors.length > 0 && (
                <span className="text-[0.7rem] text-destructive">
                  {field.state.meta.errors.join(", ")}
                </span>
              )}
            </div>
          )}
        </form.Field>

        {/* Participant Chip Input */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground">
            Participants ({participantsList.length})
          </label>
          <div className="flex flex-wrap gap-1.5">
            {participantsList.map((p) => (
              <span
                key={p}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/80 px-2.5 py-0.5 text-xs font-bold"
              >
                {p}
                <button
                  type="button"
                  onClick={() => setParticipantsList(participantsList.filter((x) => x !== p))}
                  className="opacity-70 hover:opacity-100"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={participantInput}
              onChange={(e) => setParticipantInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === ",") {
                  e.preventDefault();
                  handleAddParticipant();
                }
              }}
              placeholder="Add person name (press Enter)…"
              className="min-h-9 flex-1 rounded-xl border border-border/80 bg-background/80 px-3 text-xs outline-hidden focus:border-primary"
            />
            <button
              type="button"
              onClick={handleAddParticipant}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-border bg-card px-3 text-xs font-bold hover:bg-muted"
            >
              <Plus className="size-3" /> Add
            </button>
          </div>
        </div>

        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <button
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-md shadow-primary/20 transition-all hover:bg-primary/90 disabled:opacity-50"
              type="submit"
              disabled={!canSubmit || isSubmitting || participantsList.length === 0}
            >
              {isSubmitting ? "Creating bill…" : "Split bill"}
            </button>
          )}
        </form.Subscribe>
      </form>
    </section>
  );
}

function SpendingChart({ bills }: { bills: Bill[] }) {
  const { format } = useCurrency();
  const data = useMemo(
    () =>
      bills.slice(0, 8).map((bill) => ({
        name: bill.title.length > 12 ? `${bill.title.slice(0, 12)}…` : bill.title,
        amount: bill.totalAmount,
      })),
    [bills],
  );

  const definition = useMemo(
    () =>
      defineChart({
        marks: [
          barY(data, {
            x: "name",
            y: "amount",
            fill: "var(--primary)",
            inset: 2,
          }),
        ],
        scales: {
          x: {
            scale: () => scaleBand<string>().padding(0.18),
          },
          y: {
            scale: scaleLinear,
            nice: true,
            grid: true,
            axis: {
              label: "Amount",
              ticks: { format: (value) => format(value) },
            },
          },
        },
        svgAnimation: true,
        tooltip,
      }),
    [data, format],
  );

  return (
    <section className="bento-card min-w-0 p-5 sm:p-6 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold">Recent spending</h3>
          <p className="text-xs text-muted-foreground">Your eight most recent bills breakdown.</p>
        </div>
        <BarChart3 className="size-4 text-muted-foreground" />
      </div>
      <div className="mt-2 h-64" aria-label="Bar chart of recent bill totals">
        {data.length ? (
          <Chart definition={definition} height={256} ariaLabel="Recent bill totals" />
        ) : (
          <div className="grid h-full place-items-center text-xs text-muted-foreground">
            Add your first bill to see spending insights.
          </div>
        )}
      </div>
    </section>
  );
}

function BillsTable({ bills, loading }: { bills: Bill[]; loading: boolean }) {
  const { format } = useCurrency();

  const columnHelper = createColumnHelper<typeof features, Bill>();
  const tableColumns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.accessor("title", {
          header: "Bill",
          cell: ({ getValue }) => <span className="font-bold text-foreground">{getValue()}</span>,
        }),
        columnHelper.accessor("totalAmount", {
          header: "Total",
          cell: ({ getValue }) => (
            <span className="font-black text-foreground">{format(getValue())}</span>
          ),
        }),
        columnHelper.accessor("participants", {
          header: "People",
          cell: ({ getValue }) => (
            <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/60 px-2.5 py-0.5 text-xs font-semibold">
              <Users className="size-3 text-muted-foreground" /> {getValue().length}
            </span>
          ),
        }),
        columnHelper.accessor("splitAmount", {
          header: "Per person",
          cell: ({ getValue }) => (
            <span className="font-black text-primary">{format(getValue())}</span>
          ),
        }),
      ]),
    [columnHelper, format],
  );

  const table = useTable({ features, columns: tableColumns, data: bills });
  const rows = table.getRowModel().rows;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 52,
    overscan: 6,
    useFlushSync: false,
  });

  return (
    <section className="bento-card overflow-hidden">
      <div className="border-b border-border/60 p-5 flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold">Bill history</h3>
          <p className="text-xs text-muted-foreground">
            {bills.length} {bills.length === 1 ? "bill" : "bills"} recorded in workspace
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[640px]" role="table" aria-label="Bill history">
          <div
            className="grid grid-cols-[2fr_1fr_0.8fr_1fr] border-b border-border/60 bg-muted/40"
            role="row"
          >
            {table.getHeaderGroups()[0]?.headers.map((header) => (
              <div
                className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-muted-foreground"
                role="columnheader"
                key={header.id}
              >
                <table.FlexRender header={header} />
              </div>
            ))}
          </div>

          <div ref={scrollRef} className="max-h-80 overflow-auto" role="rowgroup">
            {loading ? (
              <p className="p-6 text-xs text-muted-foreground">Loading bills…</p>
            ) : rows.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground">No bills recorded yet.</p>
            ) : (
              <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
                {virtualizer.getVirtualItems().map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  return (
                    <div
                      className="absolute left-0 top-0 grid w-full grid-cols-[2fr_1fr_0.8fr_1fr] border-b border-border/40 text-sm transition-colors hover:bg-muted/30"
                      role="row"
                      key={row.id}
                      style={{
                        height: virtualRow.size,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                    >
                      {row.getAllCells().map((cell) => (
                        <div
                          className="flex items-center truncate px-4 py-3.5"
                          role="cell"
                          key={cell.id}
                        >
                          <table.FlexRender cell={cell} />
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
