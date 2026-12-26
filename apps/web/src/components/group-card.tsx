import { toGroupId, type GroupSummary } from "@bill-splitter/core";
import { Link } from "@tanstack/react-router";
import { House, ShoppingBag, Users, Utensils } from "lucide-react";
import { shortAge } from "../lib/time";
import { AmountText, FittedAmount } from "./amount-text";
import { InitialsAvatar } from "./initials-avatar";

const icons = {
  Home: House,
  Dining: Utensils,
  Groceries: ShoppingBag,
  Friends: Users,
};

/** Has bills, and you neither owe nor are owed on any of them. */
export const isSettled = (group: GroupSummary) =>
  group.billCount > 0 && group.netBalanceDisplay === 0 && !group.hasOpenDebts;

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
  // You owe here: how long the balance has been open, from the newest bill.
  const due = net < 0 && group.lastActivityAt ? `Due ${shortAge(group.lastActivityAt)}` : null;
  // Home keeps a settled group's plain item count; only All Groups calls it settled.
  const evenStatus =
    showAge && net === 0 && group.billCount > 0
      ? isSettled(group)
        ? "Settled"
        : "Not settled"
      : null;
  const status = due ?? evenStatus;
  const age = showAge && group.lastActivityAt ? shortAge(group.lastActivityAt) : null;
  const items = `${group.billCount} ${group.billCount === 1 ? "item" : "items"}`;
  const tone = net > 0 ? "text-success" : net < 0 ? "text-primary" : "text-muted-foreground";
  const href = {
    to: "/groups/$groupId",
    params: { groupId: group.id || toGroupId(group.name) },
  } as const;
  const cardClass =
    "@container flex min-w-0 flex-col justify-between rounded-3xl border border-border/40 bg-surface-container-low p-3 shadow-card-rest transition-colors hover:bg-surface-container-lowest md:p-4";
  // Stitch "Shared with you" card: owner on top, your side of the balance beside the members.
  if (group.role === "member") {
    const owner = group.ownerName ?? "a friend";
    return (
      <Link {...href} className={`${cardClass} gap-3`}>
        <div className="flex w-full items-center justify-between gap-1">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <InitialsAvatar name={owner} photo={group.ownerPhoto} className="size-6 text-[10px]" />
            <span className="truncate">Owned by {owner}</span>
          </span>
          <Icon size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />
        </div>
        {/* The members move below an amount too long to share the line. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 basis-[min-content]">
            <h3 className="break-words font-display text-base font-semibold">{group.name}</h3>
            <AmountText className={`mt-1 block text-sm font-semibold lg:text-xl ${tone}`}>
              {net < 0 ? "You owe " : net > 0 ? "Owed " : evenStatus && `${evenStatus} `}
              <FittedAmount>{format(Math.abs(net))}</FittedAmount>
            </AmountText>
          </div>
          <MemberStack group={group} />
        </div>
      </Link>
    );
  }
  return (
    <Link {...href} className={`${cardClass} gap-3`}>
      <div className="flex w-full items-center justify-between gap-1">
        <span
          className={`rounded-full px-2 py-1 text-xs font-medium ${net < 0 ? "bg-primary/15 text-primary" : net > 0 ? "bg-success/15 text-success" : "bg-surface-container-high text-muted-foreground"}`}
        >
          {status ? (
            <>
              {/* Stitch All Groups, tablet and web: "5 items · Due 3d". */}
              {showAge && <span className="max-md:hidden">{items} · </span>}
              {status}
            </>
          ) : (
            items
          )}
        </span>
        <Icon size={20} className="text-muted-foreground" aria-hidden="true" />
      </div>
      <div>
        <h3 className="break-words font-display text-base font-semibold">{group.name}</h3>
        <AmountText className={`mt-1 block text-sm font-semibold lg:text-xl ${tone}`}>
          <FittedAmount>{(net > 0 ? "+" : "") + format(net)}</FittedAmount>
        </AmountText>
      </div>
      <div className="flex items-center justify-between gap-2">
        <MemberStack group={group} />
        {age && (
          <time
            dateTime={group.lastActivityAt}
            className="text-xs font-medium text-muted-foreground"
          >
            {age}
            {age !== "now" && <span className="max-md:hidden"> ago</span>}
          </time>
        )}
      </div>
    </Link>
  );
}

function MemberStack({ group }: { group: GroupSummary }) {
  const members = group.members ?? [];
  const shown = members.length > 4 ? 3 : 4;
  return (
    <div className="flex shrink-0 -space-x-1">
      {members.slice(0, shown).map((member, i) => (
        <InitialsAvatar
          key={member}
          name={member}
          photo={group.memberPhotos?.[i]}
          className="size-7 text-xs"
        />
      ))}
      {members.length > shown && (
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-container-highest text-[10px] font-semibold text-muted-foreground ring-2 ring-card">
          +{members.length - shown}
          <span className="sr-only"> more members</span>
        </span>
      )}
    </div>
  );
}
