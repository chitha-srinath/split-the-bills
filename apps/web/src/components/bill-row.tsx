import { selfOpenShares, type Bill } from "@bill-splitter/core";
import { Link } from "@tanstack/react-router";
import {
  BedDouble,
  Car,
  Pencil,
  Receipt,
  ShoppingBag,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { agoLabel, dayLabel } from "../lib/time";
import { AmountText } from "./amount-text";
import { BillPhotoStrip } from "./bill-photos";
import { ShareBillSheet } from "./share-bill-sheet";

const categoryIcons: Record<string, LucideIcon> = {
  dining: Utensils,
  meal: Utensils,
  transit: Car,
  stays: BedDouble,
  utilities: Zap,
  groceries: ShoppingBag,
};

/** What a bill still owes you (positive) or you still owe on it (negative). */
export function billBalance(bill: Bill, aliases: readonly string[]) {
  return selfOpenShares(bill, aliases).reduce(
    (balance, { split, owedToYou }) => balance + (owedToYou ? split.amount : -split.amount),
    0,
  );
}

/** "Split 4 ways", "By percent", "Exact amounts" — how the bill was divided. */
export function splitLabel(bill: Pick<Bill, "splitMode" | "participants">): string {
  if (bill.splitMode === "percentage") return "By percent";
  if (bill.splitMode === "exact") return "Exact amounts";
  return `Split ${bill.participants.length} ways`;
}

/** A bill in a list, with edit and share for whoever added it. */
export function BillRow({
  bill,
  aliases,
  isSelf,
  formatAmount,
  readOnly,
  canEdit,
}: {
  bill: Bill;
  aliases: readonly string[];
  isSelf: (name: string) => boolean;
  formatAmount: (amount: number, currency: string) => string;
  readOnly: boolean;
  canEdit: boolean;
}) {
  const balance = billBalance(bill, aliases);
  const Icon = categoryIcons[bill.category ?? ""] ?? Receipt;
  return (
    <article className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest lg:p-3">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-surface-container-highest text-muted-foreground lg:size-9">
          <Icon size={20} aria-hidden="true" className="lg:size-[18px]" />
        </span>
        <div className="min-w-0 wrap-anywhere">
          <h3 className="font-display font-semibold">{bill.title}</h3>
          <p className="text-sm text-muted-foreground">
            {bill.paidBy && isSelf(bill.paidBy) ? "You" : (bill.paidBy ?? "Someone")} paid{" "}
            {formatAmount(bill.totalAmount, bill.currency ?? "USD")} · {splitLabel(bill)}
          </p>
        </div>
      </div>
      <div className="ml-auto flex items-center gap-3">
        <div className="text-right">
          <AmountText
            className={`block text-sm font-medium ${balance > 0 ? "text-success" : balance < 0 ? "text-primary" : ""}`}
          >
            {balance > 0 ? "+" : ""}
            {formatAmount(balance, bill.currency ?? "USD")}
          </AmountText>
          <time dateTime={bill.createdAt} className="text-xs font-medium text-muted-foreground">
            {readOnly ? agoLabel(bill.createdAt) : dayLabel(bill.createdAt)}
          </time>
        </div>
        {canEdit && (
          <>
            <Link
              to="/split"
              search={{ billId: bill.id }}
              aria-label={`Edit ${bill.title}`}
              title="Edit bill"
              className="grid size-11 place-items-center rounded-full bg-surface-container-high"
            >
              <Pencil size={16} aria-hidden="true" />
            </Link>
            <ShareBillSheet bill={bill} />
          </>
        )}
      </div>
      {bill.photos?.length ? (
        <div className="basis-full">
          <BillPhotoStrip billId={bill.id} photos={bill.photos} />
        </div>
      ) : null}
    </article>
  );
}
