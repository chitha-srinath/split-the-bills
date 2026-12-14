import { toGroupId, type GroupSummary } from "@bill-splitter/core";
import { Link } from "@tanstack/react-router";
import { House, ShoppingBag, Users, Utensils } from "lucide-react";
import { shortAge } from "../lib/time";
import { AmountText } from "./amount-text";
import { InitialsAvatar } from "./initials-avatar";

const icons = { Home: House, Dining: Utensils, Groceries: ShoppingBag, Friends: Users };

export function GroupCard({
  group,
  format,
  showAge = false,
}: {
  group: GroupSummary;
  format: (amount: number) => string;
  /** Show how long ago the last bill was added ("2h"), as on the All Groups screen. */
  showAge?: boolean;
}) {
  const Icon = (group.category && icons[group.category]) || Users;
  const net = group.netBalanceDisplay;
  const settled = net === 0 && group.billCount > 0;
  // You owe here: how long the balance has been open, from the newest bill.
  const due = net < 0 && group.lastActivityAt ? `Due ${shortAge(group.lastActivityAt)}` : null;
  return (
    <Link
      to="/groups/$groupId"
      params={{ groupId: group.id || toGroupId(group.name) }}
      className="flex min-w-0 flex-col justify-between gap-4 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest transition-colors hover:bg-surface-container-lowest md:p-6 lg:gap-3 lg:p-4"
    >
      <div className="flex w-full items-center justify-between gap-1">
        <span
          className={`rounded-full px-2 py-1 text-xs font-medium ${net < 0 ? "bg-primary/15 text-primary" : "bg-success/15 text-success"}`}
        >
          {due ??
            (settled
              ? "Settled"
              : `${group.billCount} ${group.billCount === 1 ? "item" : "items"}`)}
        </span>
        <Icon size={20} className="text-muted-foreground" aria-hidden="true" />
      </div>
      <div>
        <h3 className="break-words font-display text-base font-semibold md:text-xl md:font-bold lg:text-base lg:font-semibold">
          {group.name}
        </h3>
        <AmountText
          className={`mt-1 block text-sm font-semibold md:text-xl ${net > 0 ? "text-success" : net < 0 ? "text-primary" : "text-muted-foreground"}`}
        >
          {net > 0 ? "+" : ""}
          {format(net)}
        </AmountText>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex -space-x-1">
          {(group.members ?? []).slice(0, 4).map((member) => (
            <InitialsAvatar key={member} name={member} className="size-8 text-xs lg:size-7" />
          ))}
        </div>
        {showAge && group.lastActivityAt && (
          <time
            dateTime={group.lastActivityAt}
            className="text-xs font-medium text-muted-foreground"
          >
            {shortAge(group.lastActivityAt)}
          </time>
        )}
      </div>
      {group.role === "member" && (
        <p className="truncate text-xs text-muted-foreground">
          Owned by {group.ownerName ?? "a friend"}
        </p>
      )}
    </Link>
  );
}
