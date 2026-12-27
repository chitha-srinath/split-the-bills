import type { FriendEntry } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { Ellipsis, Mail, Users, X } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { AddFriendButton } from "../../components/friends";
import { ErrorState, Loading } from "../../components/states";
import {
  Avatar,
  Button,
  Card,
  ErrorText,
  IconButton,
  IconTile,
  Pill,
  Row,
  Screen,
  Section,
  Sheet,
  StatusText,
  T,
  Title,
  confirm,
} from "../../components/ui";
import {
  friendsQueryOptions,
  groupsQueryOptions,
  requestErrorText,
  useAcceptFriend,
  useAddFriend,
  useRemoveFriend,
} from "../../lib/api";
import { useUser } from "../../lib/auth-client";

export default function FriendsPage() {
  const user = useUser();
  // Polled like the bell, so a request it announces shows up here too.
  const friends = useQuery({ ...friendsQueryOptions(user?.id), refetchInterval: 30_000 });
  const groups = useQuery(groupsQueryOptions(user?.id));
  const invite = useAddFriend();
  const accept = useAcceptFriend();
  const remove = useRemoveFriend();
  const [message, setMessage] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  if (friends.isPending)
    return (
      <Screen>
        <Loading shape="rows" label="Loading your friends…" />
      </Screen>
    );
  // A failed refresh keeps the list already on screen.
  if (!friends.data)
    return (
      <Screen>
        <ErrorState
          title="Could not load your friends"
          retrying={friends.isFetching}
          onRetry={() => void friends.refetch()}
        />
      </Screen>
    );
  const { friends: accepted, incoming, outgoing, invited } = friends.data;
  const busy = accept.isPending || remove.isPending;
  const answerError = accept.error ?? remove.error;
  // Groups you share with a friend: yours they're linked to, plus theirs you're linked to.
  const groupsWith = (userId: string) =>
    (groups.data ?? []).filter((group) =>
      group.role === "member"
        ? group.ownerId === userId
        : group.memberLinks?.some((link) => link.userId === userId),
    ).length;
  /** Each action starts clean, so the last one's result doesn't stay on screen. */
  const clearResults = () => {
    setMessage("");
    invite.reset();
    accept.reset();
    remove.reset();
  };
  const removeEntry = (id: string) => {
    clearResults();
    remove.mutate(id);
  };
  async function removeFriend(entry: FriendEntry) {
    const warning =
      !groups.data || groupsWith(entry.userId) > 0
        ? " Unpaid money in a shared group will then show only for the group's owner, so settle up first."
        : "";
    const sure = await confirm(
      `Remove ${entry.name} from your friends?`,
      `You'll also stop sharing groups with each other.${warning}`,
      "Remove",
      true,
    );
    if (sure) removeEntry(entry.id);
  }
  const empty = accepted.length === 0 && incoming.length === 0;

  return (
    <Screen gap={24} onRefresh={() => Promise.all([friends.refetch(), groups.refetch()])}>
      <Row between>
        <Title size={24}>Friends</Title>
        {!empty && <AddFriendButton small kind="primary" />}
      </Row>
      <StatusText>{message}</StatusText>
      <ErrorText>
        {invite.error?.message ?? (answerError && requestErrorText(answerError))}
      </ErrorText>

      {incoming.length > 0 && (
        <Section title={`Requests (${incoming.length})`}>
          {incoming.map((entry) => (
            <Card key={entry.id} tone="card" style={{ padding: 12 }}>
              <Person entry={entry}>
                <Row gap={4}>
                  <Button
                    tiny
                    kind="primary"
                    label="Accept"
                    accessibilityLabel={`Accept ${entry.name}`}
                    disabled={busy}
                    onPress={() => {
                      clearResults();
                      accept.mutate(entry.id);
                    }}
                  />
                  <Button
                    tiny
                    kind="quiet"
                    label="Decline"
                    accessibilityLabel={`Decline ${entry.name}`}
                    disabled={busy}
                    onPress={() => removeEntry(entry.id)}
                  />
                </Row>
              </Person>
            </Card>
          ))}
        </Section>
      )}

      {empty ? (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Card style={{ alignItems: "center", padding: 32 }}>
            <IconTile round icon={Users} size={48} tone="surfaceVariant" color="mutedForeground" />
            <T size={16} center>
              Add friends to split bills with them
            </T>
            <AddFriendButton plain kind="primary" style={{ minHeight: 36 }} />
          </Card>
        </View>
      ) : (
        <Section title={`Your friends (${accepted.length})`}>
          {accepted.length === 0 && (
            <Card>
              <T>No friends yet. Accept a request above or add someone by @handle or email.</T>
            </Card>
          )}
          {accepted.map((entry) => {
            const shared = groupsWith(entry.userId);
            return (
              <Card key={entry.id} style={{ padding: 12 }}>
                <Person
                  entry={entry}
                  note={groups.data && `In ${shared} ${shared === 1 ? "group" : "groups"}`}
                >
                  <IconButton
                    tiny
                    icon={Ellipsis}
                    label={`Options for ${entry.name}`}
                    tone="containerLow"
                    color="mutedForeground"
                    onPress={() => setOpenId(entry.id)}
                  />
                </Person>
                <Sheet
                  open={openId === entry.id}
                  onClose={() => setOpenId(null)}
                  title={entry.name}
                  description={entry.handle ?? undefined}
                >
                  <Button
                    kind="danger"
                    label="Remove friend"
                    accessibilityLabel={`Remove ${entry.name}`}
                    busy={busy}
                    onPress={() => void removeFriend(entry)}
                  />
                  <ErrorText>{remove.error && requestErrorText(remove.error)}</ErrorText>
                </Sheet>
              </Card>
            );
          })}
        </Section>
      )}

      {outgoing.length + invited.length > 0 && (
        <Section title="Invited">
          {outgoing.map((entry) => (
            <Card key={entry.id} style={{ padding: 12 }}>
              <Person entry={entry} note="Request sent">
                <IconButton
                  tiny
                  icon={X}
                  label={`Cancel request to ${entry.name}`}
                  disabled={busy}
                  onPress={() => removeEntry(entry.id)}
                />
              </Person>
            </Card>
          ))}
          {invited.map(({ id, email }) => (
            <Card key={id} style={{ padding: 12 }}>
              <Row gap={12}>
                <IconTile round icon={Mail} size={40} color="mutedForeground" />
                <View style={{ flex: 1, gap: 4, alignItems: "flex-start" }}>
                  <T numberOfLines={2}>{email}</T>
                  <Pill color="mutedForeground" label="Pending" />
                </View>
                <Button
                  tiny
                  kind="text"
                  label="Resend"
                  accessibilityLabel={`Resend invite to ${email}`}
                  disabled={invite.isPending}
                  onPress={() => {
                    clearResults();
                    invite.mutate(email, {
                      onSuccess: () => setMessage(`Invite re-sent to ${email}.`),
                    });
                  }}
                />
                <IconButton
                  tiny
                  icon={X}
                  label={`Cancel invite to ${email}`}
                  disabled={busy}
                  onPress={() => removeEntry(id)}
                />
              </Row>
            </Card>
          ))}
        </Section>
      )}
    </Screen>
  );
}

const Person = ({
  entry,
  note,
  children,
}: {
  entry: FriendEntry;
  note?: string;
  children?: ReactNode;
}) => (
  <Row gap={12}>
    <Avatar name={entry.name} photo={entry.avatar} />
    <View style={{ flex: 1 }}>
      <T font="display" weight="600" size={16} numberOfLines={1}>
        {entry.name}
      </T>
      <T size={12} color="mutedForeground" numberOfLines={2}>
        {[entry.handle, note].filter(Boolean).join(" · ")}
      </T>
    </View>
    {children}
  </Row>
);
