import type { AppNotification, NotificationType } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRing,
  CircleCheck,
  FilePenLine,
  ReceiptText,
  RotateCcw,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  friendsQueryOptions,
  requestErrorText,
  useAcceptFriend,
  useRemoveFriend,
} from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { notificationText } from "../lib/notification-text";
import { timeAgo } from "../lib/time";

const ICONS: Record<NotificationType, LucideIcon> = {
  friend_request: UserPlus,
  friend_accepted: UserCheck,
  added_to_group: Users,
  removed_from_group: UserMinus,
  bill_added: ReceiptText,
  bill_updated: FilePenLine,
  bill_settled: CircleCheck,
  payment_reminder: BellRing,
};

/** Rows for the Stitch notifications page and web dropdown, with inline friend-request actions. */
export function NotificationList({
  items,
  onOpen,
  dense = false,
}: {
  items: AppNotification[];
  /** Called after a row navigates, e.g. to close the dropdown. */
  onOpen?: () => void;
  /** Divided rows with no card chrome, for the web dropdown. */
  dense?: boolean;
}) {
  const navigate = useNavigate();
  const { data: session } = authClient.useSession();
  const friends = useQuery(friendsQueryOptions(session?.user?.id));
  const accept = useAcceptFriend();
  const decline = useRemoveFriend();
  const pending = new Set(friends.data?.incoming.map((entry) => entry.id));
  const busy = accept.isPending || decline.isPending;
  const failed = [accept, decline].find((answer) => answer.isError);
  const answerWith = (answer: typeof accept | typeof decline, id: string) => {
    accept.reset();
    decline.reset();
    answer.mutate(id);
  };

  if (items.length === 0)
    return <p className="px-4 py-6 text-sm text-muted-foreground">You're all caught up.</p>;

  return (
    <ul className={dense ? "divide-y divide-border/25" : "grid gap-2"}>
      {items.map((item) => {
        const Icon = item.data.reopened ? RotateCcw : ICONS[item.type];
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
              : { to: item.type === "removed_from_group" ? "/groups" : "/friends" },
          );
        };
        return (
          <li
            key={item.id}
            className={
              dense
                ? `flex gap-2 p-3 ${item.read ? "" : "bg-surface-variant/35"}`
                : `flex gap-3 rounded-3xl border p-3 ${item.read ? "border-border/35 bg-surface-container-low" : "border-border/45 bg-surface-variant/35"}`
            }
          >
            <span
              className={`grid shrink-0 place-items-center rounded-full ${dense ? "size-9" : "size-10"} ${item.read ? "bg-surface-container text-muted-foreground" : "bg-card text-primary"}`}
            >
              <Icon aria-hidden="true" size={dense ? 18 : 20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  onClick={open}
                  className={`flex-1 text-left text-sm wrap-anywhere ${item.read ? "text-muted-foreground" : "text-foreground"}`}
                >
                  {notificationText(item)}
                  {!item.read && <span className="sr-only"> (unread)</span>}
                </button>
                <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
                  {!item.read && (
                    <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                  )}
                  {timeAgo(item.createdAt)}
                </span>
              </div>
              {requestId && (
                <div className="mt-1 flex gap-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => answerWith(accept, requestId)}
                    className="min-h-9 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground shadow-card-rest disabled:opacity-60"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => answerWith(decline, requestId)}
                    className="min-h-9 rounded-full px-3 text-xs font-medium text-muted-foreground hover:bg-surface-container disabled:opacity-60"
                  >
                    Decline
                  </button>
                </div>
              )}
              {failed?.error && item.data.friendshipId === failed.variables && (
                <p role="alert" className="mt-1 text-xs text-destructive">
                  {requestErrorText(failed.error)}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
