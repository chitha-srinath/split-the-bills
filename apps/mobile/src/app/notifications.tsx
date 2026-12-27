import {
  notificationText,
  timeAgo,
  type AppNotification,
  type NotificationType,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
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
} from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Pressable, View } from "react-native";
import { PageHeader } from "../components/header";
import { ErrorState, Loading } from "../components/states";
import { Button, Card, ErrorText, IconTile, Row, Screen, T } from "../components/ui";
import {
  friendsQueryOptions,
  notificationsQueryOptions,
  requestErrorText,
  useAcceptFriend,
  useMarkNotificationsRead,
  useRemoveFriend,
} from "../lib/api";
import { useUser } from "../lib/auth-client";
import { tint, useColors } from "../theme";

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

export default function NotificationsPage() {
  const user = useUser();
  const query = useQuery(notificationsQueryOptions(user?.id));
  const markRead = useMarkNotificationsRead();
  const items = query.data?.notifications ?? [];
  const unread = query.data?.unreadCount ?? 0;

  // Leaving the page counts as reading what it showed.
  const upTo = items[0]?.createdAt;
  const mark = markRead.mutate;
  const seen = useRef({ upTo, unread, mark });
  useEffect(() => {
    seen.current = { upTo, unread, mark };
  }, [upTo, unread, mark]);
  useEffect(
    () => () => {
      const last = seen.current;
      if (last.upTo && last.unread > 0) last.mark({ before: last.upTo });
    },
    [],
  );

  return (
    <>
      <PageHeader divider title="Notifications" theme={false}>
        {unread > 0 && (
          <Button
            tiny
            kind="text"
            label="Mark all as read"
            disabled={markRead.isPending}
            onPress={() => markRead.mutate({})}
          />
        )}
      </PageHeader>
      <Screen gap={8} onRefresh={() => query.refetch()}>
        <ErrorText>{markRead.error?.message}</ErrorText>
        {/* A failed background check keeps the list already shown. */}
        {query.data ? (
          <List items={items} />
        ) : query.isError ? (
          <ErrorState
            title="Could not load notifications"
            retrying={query.isFetching}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <Loading shape="rows" label="Loading notifications…" />
        )}
      </Screen>
    </>
  );
}

function List({ items }: { items: AppNotification[] }) {
  const c = useColors();
  const router = useRouter();
  const user = useUser();
  const friends = useQuery(friendsQueryOptions(user?.id));
  const accept = useAcceptFriend();
  const decline = useRemoveFriend();
  const waiting = new Set(friends.data?.incoming.map((entry) => entry.id));
  const busy = accept.isPending || decline.isPending;
  const failed = [accept, decline].find((answer) => answer.isError);
  const answerWith = (answer: typeof accept | typeof decline, id: string) => {
    accept.reset();
    decline.reset();
    answer.mutate(id);
  };

  if (items.length === 0) return <T color="mutedForeground">You&apos;re all caught up.</T>;
  return items.map((item) => {
    const { groupId, friendshipId, reopened } = item.data;
    const requestId =
      item.type === "friend_request" && friendshipId && waiting.has(friendshipId)
        ? friendshipId
        : null;
    const text = notificationText(item);
    return (
      <Card
        key={item.id}
        style={[
          { padding: 12 },
          !item.read && { backgroundColor: tint(c.surfaceVariant, 0.35), boxShadow: undefined },
        ]}
      >
        <Row gap={12} style={{ alignItems: "flex-start" }}>
          <IconTile
            round
            icon={reopened ? RotateCcw : ICONS[item.type]}
            size={40}
            tone={item.read ? "container" : "card"}
            color={item.read ? "mutedForeground" : "primary"}
          />
          <View style={{ flex: 1, gap: 8 }}>
            <Pressable
              // Reaches over the icon and up to the card's edge.
              hitSlop={{ top: 12, bottom: requestId ? 0 : 24, left: 64, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={`${text}, ${timeAgo(item.createdAt)}${item.read ? "" : ", unread"}`}
              onPress={() => {
                if (groupId) router.push(`/groups/${groupId}`);
                else if (item.type === "removed_from_group") router.push("/groups");
                else router.navigate("/friends");
              }}
            >
              <Row gap={12} style={{ alignItems: "flex-start" }}>
                <T style={{ flex: 1 }} color={item.read ? "mutedForeground" : "foreground"}>
                  {text}
                </T>
                <Row gap={4}>
                  {!item.read && (
                    <View
                      style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.primary }}
                    />
                  )}
                  <T size={12} weight="500" color="mutedForeground">
                    {timeAgo(item.createdAt)}
                  </T>
                </Row>
              </Row>
            </Pressable>
            {requestId && (
              <Row gap={4}>
                <Button
                  tiny
                  kind="primary"
                  label="Accept"
                  disabled={busy}
                  onPress={() => answerWith(accept, requestId)}
                />
                <Button
                  tiny
                  kind="quiet"
                  label="Decline"
                  disabled={busy}
                  onPress={() => answerWith(decline, requestId)}
                />
              </Row>
            )}
          </View>
        </Row>
        {failed?.error && friendshipId === failed.variables && (
          <ErrorText>{requestErrorText(failed.error)}</ErrorText>
        )}
      </Card>
    );
  });
}
