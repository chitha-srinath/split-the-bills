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

/**
 * Stitch: phones and tablets open the Notifications page; wide screens get a dropdown.
 * `variant` picks one, since the shell renders the bell in both its mobile header and side rail.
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
  const triggerClass = `relative rounded-full border border-border/40 shadow-card-rest ${className}`;
  const badge = (
    <>
      <Bell className="size-5" aria-hidden="true" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground"
        >
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </>
  );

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
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // Opening the list counts as reading it, up to the newest item shown when it opened:
        // anything a poll adds while open stays unread.
        if (next) seenUpTo.current = items[0]?.createdAt;
        else if (unread > 0 && seenUpTo.current) markRead.mutate({ before: seenUpTo.current });
      }}
    >
      <PopoverTrigger
        render={
          <Button variant="tonal" size="icon-touch" aria-label={label} className={triggerClass} />
        }
      >
        {badge}
      </PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-96 p-3">
        <div className="mb-3 flex items-center justify-between px-1">
          <PopoverTitle className="font-display text-base font-bold">Notifications</PopoverTitle>
          {unread > 0 && (
            <span className="text-xs font-semibold text-primary">{unread} unread</span>
          )}
        </div>
        <NotificationList items={items} onOpen={() => setOpen(false)} />
        {unread > 0 && (
          <button
            type="button"
            onClick={() => markRead.mutate({})}
            className="mt-3 w-full rounded-full py-2 text-xs font-semibold text-primary hover:bg-surface-container"
          >
            Mark all as read
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
