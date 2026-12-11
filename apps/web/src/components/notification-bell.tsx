import type { AppNotification } from "@bill-splitter/core";
import { Button } from "@bill-splitter/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@bill-splitter/ui/components/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useRef } from "react";
import { notificationsQueryOptions, useMarkNotificationsRead } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

/** One sentence per notification type. */
export function notificationText({ type, data }: AppNotification): string {
  switch (type) {
    case "friend_request":
      return `${data.fromName} sent you a friend request`;
    case "friend_accepted":
      return `${data.fromName} accepted your friend request`;
    case "added_to_group":
      return `${data.fromName} added you to ${data.groupName}`;
    case "bill_added":
      return `New bill in ${data.groupName}: ${data.billTitle}`;
  }
}

const timeAgo = (iso: string) => {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  return new Date(iso).toLocaleDateString();
};

export function NotificationBell({ className = "" }: { className?: string }) {
  const { data: session } = authClient.useSession();
  const query = useQuery(notificationsQueryOptions(session?.user?.id));
  const markRead = useMarkNotificationsRead();
  const navigate = useNavigate();
  const seenUpTo = useRef<string | undefined>(undefined);
  const unread = query.data?.unreadCount ?? 0;
  const items = query.data?.notifications ?? [];
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        // Opening the list counts as reading it, up to the newest item shown when it opened:
        // anything a poll adds while open stays unread.
        if (open) seenUpTo.current = items[0]?.createdAt;
        else if (unread > 0 && seenUpTo.current) markRead.mutate({ before: seenUpTo.current });
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button
            variant="tonal"
            size="icon-touch"
            aria-label={label}
            className={`relative rounded-full border border-border/40 shadow-card-rest ${className}`}
          />
        }
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-80 overflow-y-auto">
        {/* Base UI requires a menu label to sit inside a group. */}
        <DropdownMenuGroup>
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          {items.length === 0 && (
            <p className="px-2 py-4 text-sm text-muted-foreground">You're all caught up.</p>
          )}
          {items.map((item) => (
            <DropdownMenuItem
              key={item.id}
              className={`min-h-11 items-start gap-2 ${item.read ? "text-muted-foreground" : "bg-primary/5"}`}
              onClick={() =>
                void navigate(
                  item.data.groupId
                    ? { to: "/groups/$groupId", params: { groupId: item.data.groupId } }
                    : { to: "/friends" },
                )
              }
            >
              {!item.read && (
                <span
                  aria-hidden="true"
                  className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                />
              )}
              <span className="flex-1 text-sm">
                {notificationText(item)}
                {!item.read && <span className="sr-only"> (unread)</span>}
              </span>
              <span className="text-xs text-muted-foreground">{timeAgo(item.createdAt)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
