import { Button } from "@bill-splitter/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@bill-splitter/ui/components/popover";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useRef, useState } from "react";
import { notificationsQueryOptions, useMarkNotificationsRead } from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { NotificationList } from "./notification-list";
import { ErrorState } from "./state-views";

/**
 * Stitch: phones and tablets open the Notifications page; wide screens get a dropdown.
 * `variant` picks one; PageBell renders the right one per breakpoint in a page header.
 */
export function NotificationBell({
  className = "",
  variant = "dropdown",
}: {
  className?: string;
  variant?: "dropdown" | "link";
}) {
  const { data: session } = authClient.useSession();
  const query = useQuery(notificationsQueryOptions(session?.user?.id));
  const markRead = useMarkNotificationsRead();
  const [open, setOpen] = useState(false);
  const seenUpTo = useRef<string | undefined>(undefined);
  const unread = query.data?.unreadCount ?? 0;
  const items = query.data?.notifications ?? [];
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  const triggerClass = `relative rounded-full border border-border/45 ${className}`;
  const badge = (
    <>
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-xs font-medium text-destructive-foreground tabular-nums"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </>
  );

  function changeOpen(next: boolean) {
    setOpen(next);
    // Opening the list counts as reading it, up to the newest item shown when it opened:
    // anything a poll adds while open stays unread.
    if (next) seenUpTo.current = items[0]?.createdAt;
    else if (unread > 0 && seenUpTo.current) markRead.mutate({ before: seenUpTo.current });
  }

  if (variant === "link")
    return (
      <Button
        variant="tonal"
        size="icon-touch"
        aria-label={label}
        className={triggerClass}
        // Renders an <a>, so Base UI must not expect (and warn about) a native <button>.
        nativeButton={false}
        render={<Link to="/notifications" />}
      >
        {badge}
      </Button>
    );

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger
        render={
          <Button variant="tonal" size="icon-touch" aria-label={label} className={triggerClass} />
        }
      >
        {badge}
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        className="w-96 rounded-3xl border border-border/45 bg-card p-0 shadow-card-elevated ring-0"
      >
        <div className="flex items-center justify-between border-b border-border/30 px-4 py-3">
          <PopoverTitle className="font-display text-base font-semibold">
            Notifications
          </PopoverTitle>
          {unread > 0 && <span className="text-xs font-medium text-primary">{unread} unread</span>}
        </div>
        {query.isError && !query.data ? (
          <ErrorState
            title="Could not load notifications"
            retrying={query.isFetching}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <NotificationList items={items} onOpen={() => changeOpen(false)} dense />
        )}
        {unread > 0 && (
          <div className="border-t border-border/30 bg-surface-container-low px-4 py-2 text-center">
            <button
              type="button"
              onClick={() => markRead.mutate({})}
              className="min-h-9 rounded-full px-3 text-xs font-medium text-primary hover:bg-surface-container"
            >
              Mark all as read
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Stitch moved the bell from the side rail into each page header, beside the page's actions.
 * Phones keep the bell in the shell's top bar, so this one starts at tablet width.
 */
export function PageBell() {
  return (
    <>
      <NotificationBell variant="link" className="max-md:hidden lg:hidden" />
      <NotificationBell variant="dropdown" className="max-lg:hidden" />
    </>
  );
}
