import { sameName, type FriendLookup, type GroupSummary } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Ellipsis, Info, LogOut, Search, UserPlus } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { useSelfAliases } from "../hooks/use-self-aliases";
import {
  friendLookupQueryOptions,
  friendsQueryOptions,
  useAddFriend,
  useLinkGroupMember,
  useUnlinkGroupMember,
} from "../lib/api";
import { useUser } from "../lib/auth-client";
import { useColors } from "../theme";
import {
  Avatar,
  Button,
  Card,
  confirm,
  ErrorText,
  IconButton,
  Input,
  Pill,
  Row,
  Select,
  Sheet,
  StatusText,
  T,
} from "./ui";

/** Find someone by @handle or email, then send a request or an emailed invite. */
export function AddFriendButton({
  kind = "tonal",
  small,
  grow,
  plain,
  style,
}: Pick<Parameters<typeof Button>[0], "kind" | "small" | "grow" | "style"> & {
  /** No icon. */
  plain?: boolean;
}) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  // Looked up on submit, not per keystroke: each lookup spends the hourly friend-lookup budget.
  const [query, setQuery] = useState("");
  const lookup = useQuery({ ...friendLookupQueryOptions(query), enabled: open });
  const add = useAddFriend();
  const [done, setDone] = useState("");
  const [problem, setProblem] = useState("");

  function search() {
    setDone("");
    add.reset();
    const next = draft.trim();
    if (next.length < 2) return setProblem("Enter an @handle or an email.");
    setProblem("");
    if (next === query) void lookup.refetch();
    else setQuery(next);
  }
  const send = () =>
    add.mutate(query, {
      onSuccess: (result) =>
        setDone(
          result.status === "invited"
            ? `We emailed ${query} an invite.`
            : result.status === "accepted"
              ? `You're now friends with ${result.friend.name}.`
              : `Friend request sent to ${result.friend.name}.`,
        ),
    });
  function close() {
    setOpen(false);
    setDraft("");
    setQuery("");
    setDone("");
    setProblem("");
    add.reset();
  }

  return (
    <>
      <Button
        kind={kind}
        small={small}
        grow={grow}
        style={style}
        icon={plain ? undefined : UserPlus}
        label="Add friend"
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} onClose={close} title="Add a friend">
        <View>
          <Input
            accessibilityLabel="Friend's @handle or email"
            placeholder="@handle or email"
            style={{ paddingLeft: 40, paddingRight: 96 }}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={search}
            returnKeyType="search"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            maxLength={254}
          />
          <View pointerEvents="none" style={{ position: "absolute", left: 12, top: 14 }}>
            <Search size={18} color={c.mutedForeground} />
          </View>
          {/* Stitch shows no button; a small one inside the box helps people who miss the search key. */}
          <Button
            small
            kind="text"
            label="Look up"
            busy={lookup.isFetching}
            style={{ position: "absolute", right: 4, top: 7, paddingHorizontal: 12 }}
            onPress={search}
          />
        </View>
        <ErrorText>{problem || (lookup.isError && lookup.error.message)}</ErrorText>
        {lookup.data && !lookup.isFetching && (
          <LookupResult
            lookup={lookup.data}
            query={query}
            done={Boolean(done)}
            busy={add.isPending}
            onSend={send}
          />
        )}
        <StatusText>{done}</StatusText>
        <ErrorText>{add.error?.message}</ErrorText>
      </Sheet>
    </>
  );
}

function LookupResult({
  lookup,
  query,
  done,
  busy,
  onSend,
}: {
  lookup: FriendLookup;
  query: string;
  done: boolean;
  busy: boolean;
  onSend: () => void;
}) {
  const action = (label: string) =>
    done ? null : <Button tiny kind="primary" label={label} busy={busy} onPress={onSend} />;
  if (lookup.status === "not_found") return <T>No one on Splinzu has the handle {query}.</T>;
  if (lookup.status === "self") return <T>That&apos;s you.</T>;
  // Never says whether this email has an account; the sender learns it only once they accept.
  if (!("person" in lookup))
    return (
      <Card style={{ padding: 12, boxShadow: undefined }}>
        <Row>
          <View style={{ flex: 1 }}>
            <T weight="600">{query}</T>
            <T size={13} color="mutedForeground">
              We&apos;ll send a friend request, or an invite if they&apos;re not on Splinzu yet.
            </T>
          </View>
          {action("Send")}
        </Row>
      </Card>
    );
  const { person, status } = lookup;
  if (status === "friends")
    return (
      <Card style={{ padding: 12, boxShadow: undefined }}>
        <Row between>
          <T color="mutedForeground" style={{ flexShrink: 1 }}>
            You&apos;re already friends with {person.name.split(" ")[0]}
          </T>
          <Pill color="mutedForeground" label="Friends" />
        </Row>
      </Card>
    );
  return (
    <Card style={{ padding: 12, boxShadow: undefined }}>
      <Row gap={8}>
        <Avatar name={person.name} photo={person.avatar} />
        <View style={{ flex: 1 }}>
          <T font="display" weight="600" size={16}>
            {person.name}
          </T>
          {person.handle && (
            <T size={12} color="mutedForeground">
              {person.handle}
            </T>
          )}
        </View>
        {status === "requested" ? (
          <Pill color="mutedForeground" label="Request sent" />
        ) : (
          action(status === "incoming" ? "Accept request" : "Send request")
        )}
      </Row>
    </Card>
  );
}

/** Owner view: gives friends access to this group, as a new or existing member, and takes it away. */
export function GroupMembersButton({ group }: { group: GroupSummary }) {
  const router = useRouter();
  const user = useUser();
  const { isSelf } = useSelfAliases();
  const [open, setOpen] = useState(false);
  const [friendId, setFriendId] = useState("");
  // null until the user picks; "" means a new member.
  const [pickedName, setPickedName] = useState<string | null>(null);
  const friends = useQuery(friendsQueryOptions(open ? user?.id : undefined));
  const link = useLinkGroupMember();
  const unlink = useUnlinkGroupMember();
  const links = group.memberLinks ?? [];
  const available = (friends.data?.friends ?? []).filter(
    (friend) => !links.some((l) => l.userId === friend.userId),
  );
  // Names already tied to an account can't stand for this friend.
  const isTaken = (name: string) => isSelf(name) || links.some((l) => sameName(l.name, name));
  const freeMembers = group.members.filter((name) => !isTaken(name));
  const friend = available.find((f) => f.userId === friendId);
  const memberName =
    pickedName ?? freeMembers.find((name) => friend && sameName(name, friend.name)) ?? "";

  function show() {
    setFriendId("");
    setPickedName(null);
    link.reset();
    unlink.reset();
    setOpen(true);
  }
  function addFriend() {
    if (!friend) return;
    const newName = isTaken(friend.name)
      ? `${friend.name} (${friend.handle ?? friend.userId})`
      : friend.name;
    link.mutate(
      { groupId: group.id, userId: friend.userId, name: memberName || newName },
      { onSuccess: () => setOpen(false) },
    );
  }
  async function removeFriend(member: { name: string; userId: string }) {
    const sure = await confirm(
      `Remove ${member.name} from ${group.name}?`,
      "They'll be notified and lose access to its bills, and you take over any they added. Their name stays on the bills.",
      "Remove",
      true,
    );
    if (sure) unlink.mutate({ groupId: group.id, userId: member.userId });
  }
  return (
    <>
      <IconButton small icon={UserPlus} label="Add friend to group" onPress={show} />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={`Add a friend to ${group.name}`}
        description="They can see every bill in this group and add their own."
      >
        {friends.isError ? (
          <ErrorText>Could not load your friends: {friends.error.message}</ErrorText>
        ) : !friends.data ? (
          <T color="mutedForeground">Loading your friends…</T>
        ) : available.length === 0 ? (
          <>
            <T>
              {friends.data.friends.length ? "All your friends are in this group. " : ""}
              Add friends to share this group with them.
            </T>
            <Button
              label="Add friends"
              onPress={() => {
                setOpen(false);
                router.navigate("/friends");
              }}
            />
          </>
        ) : (
          <>
            <Select
              label="Friend"
              value={friendId}
              options={[
                { value: "", label: "Choose a friend…" },
                ...available.map((f) => ({
                  value: f.userId,
                  label: f.handle ? `${f.name} (${f.handle})` : f.name,
                })),
              ]}
              onChange={(id) => {
                setFriendId(id);
                setPickedName(null);
              }}
            />
            {friend && freeMembers.length > 0 && (
              <Select
                label="Who are they in this group?"
                value={memberName}
                options={[
                  { value: "", label: "A new member" },
                  ...freeMembers.map((name) => ({ value: name, label: name })),
                ]}
                onChange={setPickedName}
              />
            )}
            <Button
              kind="primary"
              label={link.isPending ? "Adding…" : "Add to group"}
              disabled={!friend}
              busy={link.isPending}
              onPress={addFriend}
            />
            <ErrorText>{link.error?.message}</ErrorText>
          </>
        )}
        {links.length > 0 && (
          <>
            <T font="display" weight="600" size={16} accessibilityRole="header">
              Friends in this group
            </T>
            {links.map((member) => (
              <Row key={member.userId} gap={12}>
                <Avatar
                  name={member.name}
                  photo={friends.data?.friends.find((f) => f.userId === member.userId)?.avatar}
                />
                <T weight="600" style={{ flex: 1 }}>
                  {member.name}
                </T>
                <Button
                  small
                  kind="danger"
                  label="Remove"
                  accessibilityLabel={`Remove from group: ${member.name}`}
                  disabled={unlink.isPending}
                  onPress={() => void removeFriend(member)}
                />
              </Row>
            ))}
            <ErrorText>{unlink.error?.message}</ErrorText>
          </>
        )}
      </Sheet>
    </>
  );
}

/** Member view: who runs the group. */
export function SharedGroupBanner({ group }: { group: GroupSummary }) {
  const c = useColors();
  return (
    <Card
      style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, boxShadow: undefined }}
    >
      <Row>
        <Info size={18} color={c.mutedForeground} />
        <T color="mutedForeground" style={{ flex: 1 }}>
          {group.ownerName ?? "A friend"} manages this group. You can add bills and change the ones
          you added.
        </T>
      </Row>
    </Card>
  );
}

/** Member view: the "…" menu. */
export function GroupOptionsButton({ group }: { group: GroupSummary }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton small icon={Ellipsis} label="Group options" onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={group.name}>
        <LeaveGroupButton group={group} />
      </Sheet>
    </>
  );
}

function LeaveGroupButton({ group }: { group: GroupSummary }) {
  const user = useUser();
  const router = useRouter();
  const leave = useUnlinkGroupMember();
  async function ask() {
    const sure = await confirm(
      `Leave ${group.name}?`,
      `You'll lose access to its bills, and ${group.ownerName ?? "the group's owner"} takes over any you added.`,
      "Leave",
      true,
    );
    if (!sure || !user) return;
    // mutateAsync: the refetch after leaving 404s this group and unmounts this button.
    leave
      .mutateAsync({ groupId: group.id, userId: user.id })
      .then(() => router.dismissTo("/groups"))
      .catch(() => {}); // the error renders from leave.error below
  }
  return (
    <>
      <Button
        kind="danger"
        icon={LogOut}
        label="Leave group"
        busy={leave.isPending}
        onPress={() => void ask()}
      />
      <ErrorText>{leave.error?.message}</ErrorText>
    </>
  );
}
