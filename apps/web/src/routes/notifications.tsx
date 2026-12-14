import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import { NotificationList } from "../components/notification-list";
import { notificationsQueryOptions, useMarkNotificationsRead } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/notifications")({ component: NotificationsPage });

/** Stitch "Notifications (Mobile/Tablet)": the full-page list the bell opens on smaller screens. */
function NotificationsPage() {
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const query = useQuery(notificationsQueryOptions(session?.user?.id));
  const markRead = useMarkNotificationsRead();
  const items = query.data?.notifications ?? [];
  const unread = query.data?.unreadCount ?? 0;

  // Leaving the page counts as reading what it showed, like closing the dropdown.
  const seen = useRef({ upTo: undefined as string | undefined, unread: 0, mark: markRead.mutate });
  const upTo = items[0]?.createdAt;
  const mark = markRead.mutate;
  useEffect(() => {
    seen.current = { upTo, unread, mark };
  }, [upTo, unread, mark]);
  useEffect(
    () => () => {
      const { upTo, unread: left, mark } = seen.current;
      if (upTo && left > 0) mark({ before: upTo });
    },
    [],
  );

  return (
    <main className="mx-auto max-w-3xl space-y-4 pb-24">
      <header className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Back"
          onClick={() => router.history.back()}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-container"
        >
          <ArrowLeft aria-hidden="true" size={20} />
        </button>
        <h1 className="flex-1 font-display text-2xl font-bold tracking-tight md:text-3xl">
          Notifications
        </h1>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => markRead.mutate({})}
            className="min-h-9 rounded-full bg-surface-container px-4 text-xs font-semibold text-primary"
          >
            Mark all as read
          </button>
        )}
      </header>
      {query.isPending ? (
        <p role="status">Loading notifications…</p>
      ) : query.isError ? (
        <p role="alert" className="rounded-2xl bg-destructive/10 p-6 text-destructive">
          Could not load notifications.
        </p>
      ) : (
        <NotificationList items={items} />
      )}
    </main>
  );
}
