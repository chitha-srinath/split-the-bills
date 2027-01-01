import { createGroupForm, type GroupCategory } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Link2, Plus, X } from "lucide-react-native";
import { useRef, useState } from "react";
import { Pressable, View, type TextInputInstance } from "react-native";
import { groupIcons } from "../../components/bits";
import { PageHeader } from "../../components/header";
import {
  Avatar,
  Button,
  Card,
  Chips,
  ErrorText,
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
import { fonts, tint, useColors } from "../../theme";

const CATEGORIES = Object.keys(groupIcons) as GroupCategory[];

const useGroupForm = createGroupForm({ react: { useState }, useCreateGroup });

export default function CreateGroupPage() {
  const c = useColors();
  const router = useRouter();
  const user = useUser();
  const { creatorName, isSelf } = useSelfAliases();
  const groups = useQuery(groupsQueryOptions(user?.id));
  const friends = useQuery(friendsQueryOptions(user?.id));
  const profile = useQuery(profileQueryOptions(user?.id));
  const friendList = friends.data?.friends ?? [];
  const memberInput = useRef<TextInputInstance>(null);
  const form = useGroupForm({
    friends: friendList,
    groups: groups.data ?? [],
    creatorName,
    isSelf,
    focusMember: () => memberInput.current?.focus(),
    onCreated: (group) => router.replace(`/groups/${group.id}`),
  });
  const { selected, linking } = form;

  return (
    <>
      <PageHeader large title="Create group" subtitle="Name & add members" />
      <Screen
        gap={12}
        footer={
          <>
            <ErrorText>{form.entryError || form.saveError}</ErrorText>
            <Row between>
              <View>
                <T size={12} color="mutedForeground">
                  Ready to split
                </T>
                <T font="display" weight="600" size={16}>
                  {selected.length} {selected.length === 1 ? "member" : "members"}
                </T>
              </View>
              <Button
                kind="primary"
                busy={form.saving}
                disabled={!form.name.trim()}
                label={form.saving ? "Creating…" : "Create group"}
                onPress={form.submit}
              />
            </Row>
          </>
        }
      >
        <Card tone="card" style={{ padding: 24, marginBottom: 12 }}>
          <View style={{ gap: 4 }}>
            <Label>Group name</Label>
            <Input
              accessibilityLabel="Group name"
              placeholder="e.g. Weekend Coffee"
              maxLength={100}
              value={form.name}
              onChangeText={form.setName}
              style={{ minHeight: 48, fontFamily: fonts.display["600"], fontSize: 16 }}
            />
          </View>
          <View style={{ gap: 4 }}>
            <Label>Group type</Label>
            <Chips
              tiny
              flat
              label="Group type"
              value={form.category}
              options={CATEGORIES.map((value) => ({
                value,
                label: value,
                icon: groupIcons[value],
              }))}
              onChange={form.setCategory}
            />
          </View>
        </Card>

        <Row between>
          <Title>Members</Title>
          <T size={12} color="success">
            {selected.length} added
          </T>
        </Row>
        <Card tone="card" style={{ padding: 12, gap: 8 }}>
          <Row wrap gap={4}>
            {selected.map((member) => {
              const you = member === creatorName;
              const linked = friendList.find((f) => f.userId === form.linkFor(member));
              // A typed name that isn't a friend's: it can be tied to one, who then gets access.
              const custom = !you && !form.friendFor(member);
              return (
                <Row
                  key={member}
                  gap={4}
                  style={{
                    maxWidth: "100%",
                    minHeight: 30,
                    padding: 4,
                    paddingRight: 8,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderStyle: custom ? "dashed" : "solid",
                    borderColor: custom ? c.input : tint(c.border, 0.5),
                    backgroundColor: c.container,
                  }}
                >
                  <Avatar
                    name={member}
                    photo={you ? (profile.data?.avatar ?? user?.image) : linked?.avatar}
                    size={20}
                  />
                  <T size={12} numberOfLines={1} style={{ flexShrink: 1 }}>
                    {you ? "You" : member}
                  </T>
                  {custom && linked && (
                    <T size={12} color="success" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {linked.handle ?? linked.name}
                    </T>
                  )}
                  {custom && friendList.length > 0 && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Link ${member} to a friend`}
                      accessibilityState={{ expanded: linking === member }}
                      hitSlop={{ top: 14, bottom: 14, left: 4, right: 4 }}
                      onPress={() => form.setLinking(linking === member ? null : member)}
                      style={{ paddingHorizontal: 4 }}
                    >
                      <Link2 size={16} color={c.mutedForeground} />
                    </Pressable>
                  )}
                  {!you && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${member}`}
                      hitSlop={{ top: 14, bottom: 14, left: 4, right: 10 }}
                      onPress={() => form.removeMember(member)}
                    >
                      <X size={14} color={c.mutedForeground} />
                    </Pressable>
                  )}
                </Row>
              );
            })}
          </Row>
          {linking && (
            <Row>
              <Select
                label={`Link ${linking} to a friend, who then has access`}
                value={form.linkedId}
                options={[
                  { value: "", label: "Not linked" },
                  ...form.linkChoices.map((f) => ({
                    value: f.userId,
                    label: f.handle ? `${f.name} (${f.handle})` : f.name,
                  })),
                ]}
                onChange={(id) => {
                  form.linkTo(id);
                  form.setLinking(null);
                }}
              />
            </Row>
          )}
          <Row>
            <Input
              ref={memberInput}
              accessibilityLabel="Member name"
              placeholder="Type a name or search friends…"
              maxLength={100}
              value={form.draft}
              onChangeText={form.typeMember}
              submitBehavior="submit"
              onSubmitEditing={() => form.addMember(form.draft.trim())}
              style={{
                flex: 1,
                minHeight: 38,
                paddingHorizontal: 12,
                paddingVertical: 8,
                backgroundColor: "transparent",
              }}
            />
            <Button
              small
              icon={Plus}
              label="Add"
              onPress={() => form.addMember(form.draft.trim())}
            />
          </Row>
        </Card>
        <T size={12} color="mutedForeground">
          Friends you add can see this group, add bills to it, and get notified.
        </T>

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
        {form.friendsToAdd.length > 0 && (
          <View style={{ gap: 4 }}>
            <Title size={16} style={{ marginBottom: 4 }}>
              Friends
            </Title>
            {form.friendsToAdd.map((friend) => (
              <Card key={friend.userId} style={{ padding: 12 }}>
                <Row gap={12}>
                  <Avatar name={friend.name} photo={friend.avatar} size={36} />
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
                    tiny
                    icon={Plus}
                    tone="primary"
                    color="primaryForeground"
                    label={`Add ${friend.name}${friend.handle ? ` (${friend.handle})` : ""}`}
                    onPress={() => form.addMember(friend.name, friend)}
                  />
                </Row>
              </Card>
            ))}
          </View>
        )}
        {form.pastMembers.length > 0 && (
          <>
            <Label>From your other groups</Label>
            <Row wrap>
              {form.pastMembers.map((member) => (
                <Button
                  key={member}
                  small
                  icon={Plus}
                  label={member}
                  accessibilityLabel={`Add ${member}`}
                  onPress={() => form.addMember(member)}
                />
              ))}
            </Row>
          </>
        )}
      </Screen>
    </>
  );
}
