import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import { NotificationList } from "../components/notification-list";
import { ErrorState } from "../components/state-views";
import { useGoBack } from "../hooks/use-go-back";
import { notificationsQueryOptions, useMarkNotificationsRead } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/notifications")({ component: NotificationsPage });

/** Stitch "Notifications (Mobile/Tablet)": the full-page list the bell opens on smaller screens. */
function NotificationsPage() {
  const goBack = useGoBack();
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
      <header className="flex items-center gap-2 border-b border-border/30 pb-3 md:gap-3 md:border-0 md:pb-0">
        <button
          type="button"
          aria-label="Back"
          onClick={goBack}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-container md:border md:border-border/40 md:shadow-card-rest"
        >
          <ArrowLeft aria-hidden="true" size={18} />
        </button>
        <h1 className="flex-1 font-display text-xl font-bold tracking-tight md:text-2xl">
          Notifications
        </h1>
        {unread > 0 && (
          <button
            type="button"
            onClick={() => markRead.mutate({})}
            className="min-h-9 rounded-full px-2 text-xs font-medium text-primary md:bg-surface-container md:px-3"
          >
            Mark all as read
          </button>
        )}
      </header>
      {/* A failed background check keeps the list already shown. */}
      {query.data ? (
        <NotificationList items={items} />
      ) : query.isError ? (
        <ErrorState
          title="Could not load notifications"
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <p role="status">Loading notifications…</p>
      )}
    </main>
  );
}
