import { sameName, uniqueNames, type FriendEntry, type GroupCategory } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Plus, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { View, type TextInputInstance } from "react-native";
import { groupIcons } from "../../components/bits";
import { PageHeader } from "../../components/header";
import {
  Avatar,
  Button,
  Card,
  Chips,
  ErrorText,
  Field,
  IconButton,
  Input,
  Label,
  Row,
  Screen,
  Select,
  T,
  Title,
} from "../../components/ui";
import { useSelfAliases } from "../../hooks/use-self-aliases";
import {
  friendsQueryOptions,
  groupsQueryOptions,
  profileQueryOptions,
  useCreateGroup,
} from "../../lib/api";
import { useUser } from "../../lib/auth-client";

/** The API's own limit. */
const MAX_MEMBERS = 100;
const CATEGORIES = Object.keys(groupIcons) as GroupCategory[];

const omit = (record: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

export default function CreateGroupPage() {
  const router = useRouter();
  const user = useUser();
  const { creatorName, isSelf } = useSelfAliases();
  const groups = useQuery(groupsQueryOptions(user?.id));
  const friends = useQuery(friendsQueryOptions(user?.id));
  const profile = useQuery(profileQueryOptions(user?.id));
  const friendList = friends.data?.friends ?? [];
  // Members are names, so two friends with one display name would collapse into one entry;
  // give each a distinct member name so the friend the user picks is the one linked. The same
  // goes for a friend who shares your own name, or whose name reads like someone's @handle.
  const memberName = (f: FriendEntry) =>
    isSelf(f.name) ||
    f.name.startsWith("@") ||
    friendList.some((o) => sameName(o.name, f.name) && o.userId !== f.userId)
      ? `${f.name} (${f.handle ?? f.userId})`
      : f.name;
  /** The friend a member name stands for, however its capitals were typed, or their @handle. */
  const friendFor = (name: string) =>
    friendList.find((f) => f.handle && sameName(f.handle, name)) ??
    friendList.find((f) => sameName(memberName(f), name));
  const create = useCreateGroup();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<GroupCategory>("Home");
  const [draft, setDraft] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  // Member name to friend's user id: friends added below, and names tied to one.
  const [links, setLinks] = useState<Record<string, string>>({});
  const [entryError, setEntryError] = useState("");
  const memberInput = useRef<TextInputInstance>(null);
  const selected = uniqueNames([creatorName, ...members]);
  const isSelected = (member: string) => selected.some((other) => sameName(other, member));
  const linkFor = (member: string) =>
    links[member] ?? (member === creatorName ? undefined : friendFor(member)?.userId);
  const usedFriendIds = new Set(selected.map(linkFor).filter(Boolean));
  // The member field doubles as friend search: typing narrows the suggestions below it.
  const query = draft.trim().toLowerCase();
  const friendsToAdd = friendList.filter(
    (friend) =>
      !isSelected(memberName(friend)) &&
      !usedFriendIds.has(friend.userId) &&
      (!query || `${friend.name} ${friend.handle ?? ""}`.toLowerCase().includes(query)),
  );
  // People from your other groups who aren't friends: quick to re-add, but they get no access.
  const pastMembers = uniqueNames((groups.data ?? []).flatMap((group) => group.members)).filter(
    (member) => !isSelected(member) && !friendFor(member) && !isSelf(member),
  );

  function addMember(typed: string, friend = friendFor(typed)) {
    const member = friend ? memberName(friend) : typed;
    if (!member) return setEntryError("Enter a member name.");
    if (!friend && isSelf(member)) return setEntryError("You're already added.");
    if (isSelected(member) || (friend && usedFriendIds.has(friend.userId)))
      return setEntryError("This member is already added.");
    if (selected.length >= MAX_MEMBERS)
      return setEntryError(`A group can have up to ${MAX_MEMBERS} members.`);
    setMembers([...members, member]);
    if (friend) setLinks((current) => ({ ...current, [member]: friend.userId }));
    setDraft("");
    setEntryError("");
  }
  function removeMember(member: string) {
    setMembers(members.filter((other) => other !== member));
    setLinks((current) => omit(current, member));
    setEntryError("");
  }
  function submit() {
    if (!name.trim() || create.isPending) return;
    if (draft.trim()) {
      setEntryError(`Add "${draft.trim()}" to the group, or clear the box.`);
      memberInput.current?.focus();
      return;
    }
    create.mutate(
      {
        name: name.trim(),
        category,
        members: selected,
        // Linked friends get access to the group and a notification.
        memberLinks: selected.flatMap((member) => {
          const userId = linkFor(member);
          return userId ? [{ name: member, userId }] : [];
        }),
      },
      { onSuccess: (group) => router.replace(`/groups/${group.id}`) },
    );
  }

  return (
    <>
      <PageHeader title="Create group" subtitle="Name & add members" />
      <Screen
        footer={
          <>
            <ErrorText>{entryError || create.error?.message}</ErrorText>
            <Button
              kind="primary"
              busy={create.isPending}
              disabled={!name.trim()}
              label={
                create.isPending
                  ? "Creating…"
                  : `Create group · ${selected.length} ${selected.length === 1 ? "member" : "members"}`
              }
              onPress={submit}
            />
          </>
        }
      >
        <Card tone="card">
          <Field
            label="Group name"
            placeholder="e.g. Weekend Coffee"
            maxLength={100}
            value={name}
            onChangeText={setName}
          />
          <Label>Group type</Label>
          <Chips
            label="Group type"
            value={category}
            options={CATEGORIES.map((value) => ({ value, label: value, icon: groupIcons[value] }))}
            onChange={setCategory}
          />
        </Card>

        <Row between>
          <Title>Members</Title>
          <T size={12} weight="600" color="success">
            {selected.length} added
          </T>
        </Row>
        <Card tone="card">
          {selected.map((member) => {
            const you = member === creatorName;
            const linked = friendList.find((f) => f.userId === linkFor(member));
            // A typed name that isn't a friend's: it can be tied to one, who then gets access.
            const custom = !you && !friendFor(member);
            return (
              <View key={member} style={{ gap: 6 }}>
                <Row gap={12}>
                  <Avatar
                    name={member}
                    photo={you ? (profile.data?.avatar ?? user?.image) : linked?.avatar}
                    size={36}
                  />
                  <View style={{ flex: 1 }}>
                    <T weight="600">{you ? "You" : member}</T>
                    {linked && (
                      <T size={12} color="success">
                        {linked.handle ?? linked.name} · has access
                      </T>
                    )}
                  </View>
                  {!you && (
                    <IconButton
                      icon={X}
                      label={`Remove ${member}`}
                      onPress={() => removeMember(member)}
                    />
                  )}
                </Row>
                {custom && friendList.length > 0 && (
                  <Row>
                    <Select
                      label={`Link ${member} to a friend`}
                      value={links[member] ?? ""}
                      options={[
                        { value: "", label: "Not linked" },
                        ...friendList
                          .filter((f) => f.userId === links[member] || !usedFriendIds.has(f.userId))
                          .map((f) => ({
                            value: f.userId,
                            label: f.handle ? `${f.name} (${f.handle})` : f.name,
                          })),
                      ]}
                      onChange={(id) =>
                        setLinks((current) =>
                          id ? { ...current, [member]: id } : omit(current, member),
                        )
                      }
                    />
                  </Row>
                )}
              </View>
            );
          })}
          <Row>
            <Input
              ref={memberInput}
              accessibilityLabel="Member name"
              placeholder="Type a name or search friends…"
              maxLength={100}
              value={draft}
              onChangeText={(text) => {
                setDraft(text);
                setEntryError("");
              }}
              submitBehavior="submit"
              onSubmitEditing={() => addMember(draft.trim())}
              style={{ flex: 1 }}
            />
            <Button icon={Plus} label="Add" onPress={() => addMember(draft.trim())} />
          </Row>
          <T size={12} color="mutedForeground">
            Friends you add can see this group, add bills to it, and get notified.
          </T>
        </Card>

        {friends.isError && !friends.data && (
          <>
            <ErrorText>Could not load your friends.</ErrorText>
            <Button
              label="Try again"
              busy={friends.isFetching}
              onPress={() => void friends.refetch()}
            />
          </>
        )}
        {friendsToAdd.length > 0 && <Title size={16}>Friends</Title>}
        {friendsToAdd.map((friend) => (
          <Card key={friend.userId} style={{ padding: 12 }}>
            <Row gap={12}>
              <Avatar name={friend.name} photo={friend.avatar} />
              <View style={{ flex: 1 }}>
                <T font="display" weight="600" size={16} numberOfLines={1}>
                  {friend.name}
                </T>
                {friend.handle && (
                  <T size={12} color="mutedForeground" numberOfLines={1}>
                    {friend.handle}
                  </T>
                )}
              </View>
              <IconButton
                icon={Plus}
                tone="primary"
                color="primaryForeground"
                label={`Add ${friend.name}${friend.handle ? ` (${friend.handle})` : ""}`}
                onPress={() => addMember(friend.name, friend)}
              />
            </Row>
          </Card>
        ))}
        {pastMembers.length > 0 && (
          <>
            <Label>From your other groups</Label>
            <Row wrap>
              {pastMembers.map((member) => (
                <Button
                  key={member}
                  small
                  icon={Plus}
                  label={member}
                  accessibilityLabel={`Add ${member}`}
                  onPress={() => addMember(member)}
                />
              ))}
            </Row>
          </>
        )}
      </Screen>
    </>
  );
}
