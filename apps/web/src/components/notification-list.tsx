import type { AppNotification, NotificationType } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRing,
  CircleCheck,
  ReceiptText,
  UserCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { friendsQueryOptions, useAcceptFriend, useRemoveFriend } from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { notificationText } from "../lib/notification-text";

const ICONS: Record<NotificationType, LucideIcon> = {
  friend_request: UserPlus,
  friend_accepted: UserCheck,
  added_to_group: Users,
  bill_added: ReceiptText,
  bill_settled: CircleCheck,
  payment_reminder: BellRing,
};

const timeAgo = (iso: string) => {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (minutes < 60 * 48) return "yesterday";
  return new Date(iso).toLocaleDateString();
};

/** Rows for the Stitch notifications page and web dropdown, with inline friend-request actions. */
export function NotificationList({
  items,
  onOpen,
}: {
  items: AppNotification[];
  /** Called after a row navigates, e.g. to close the dropdown. */
  onOpen?: () => void;
}) {
  const navigate = useNavigate();
  const { data: session } = authClient.useSession();
  const friends = useQuery(friendsQueryOptions(session?.user?.id));
  const accept = useAcceptFriend();
  const decline = useRemoveFriend();
  const pending = new Set(friends.data?.incoming.map((entry) => entry.id));
  const busy = accept.isPending || decline.isPending;

  if (items.length === 0)
    return <p className="px-4 py-6 text-sm text-muted-foreground">You're all caught up.</p>;

  return (
    <ul className="grid gap-2">
      {items.map((item) => {
        const Icon = ICONS[item.type];
        const requestId =
          item.type === "friend_request" &&
          item.data.friendshipId &&
          pending.has(item.data.friendshipId)
            ? item.data.friendshipId
            : null;
        const open = () => {
          onOpen?.();
          void navigate(
            item.data.groupId
              ? { to: "/groups/$groupId", params: { groupId: item.data.groupId } }
              : { to: "/friends" },
          );
        };
        return (
          <li
            key={item.id}
            className={`flex gap-3 rounded-2xl border p-3 ${item.read ? "border-border/40 bg-surface-container-low" : "border-primary/15 bg-primary/5"}`}
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-card text-primary shadow-card-rest">
              <Icon aria-hidden="true" size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  onClick={open}
                  className={`flex-1 text-left text-sm ${item.read ? "text-muted-foreground" : "text-foreground"}`}
                >
                  {notificationText(item)}
                  {!item.read && <span className="sr-only"> (unread)</span>}
                </button>
                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground">
                  {!item.read && (
                    <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                  )}
                  {timeAgo(item.createdAt)}
                </span>
              </div>
              {requestId && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => accept.mutate(requestId)}
                    className="min-h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => decline.mutate(requestId)}
                    className="min-h-9 rounded-full px-3 text-xs font-semibold text-muted-foreground hover:bg-surface-container disabled:opacity-60"
                  >
                    Decline
                  </button>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
