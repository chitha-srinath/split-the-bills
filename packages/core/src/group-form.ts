// Like api-client.ts: what createGroupForm was given does not exist at the top of the file.
"use no memo";

import type * as React from "react";
import { groupMembers } from "./group-members.js";
import type { CreateGroupInput, FriendEntry, GroupCategory } from "./types.js";

const omit = (record: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

/** What differs between the website and the phone app. */
export interface GroupFormPlatform<Group> {
  /** The app's own React. Imported here it could be a second copy, whose hooks don't work. */
  react: Pick<typeof React, "useState">;
  useCreateGroup: () => {
    mutate: (input: CreateGroupInput, options: { onSuccess: (group: Group) => void }) => void;
    isPending: boolean;
    error: Error | null;
  };
}

export interface GroupFormOptions<Group> {
  friends: readonly FriendEntry[];
  /** The user's groups, whose members are offered too. */
  groups: readonly { members: string[] }[];
  creatorName: string;
  isSelf: (name: string) => boolean;
  /** Puts the cursor in the member field, for a name typed there but not added. */
  focusMember: () => void;
  onCreated: (group: Group) => void;
}

/** The "Create group" form's state and how it is saved. Each app draws its own screen around it. */
export function createGroupForm<Group>({ react, useCreateGroup }: GroupFormPlatform<Group>) {
  const { useState } = react;

  return function useGroupForm({
    friends,
    groups,
    creatorName,
    isSelf,
    focusMember,
    onCreated,
  }: GroupFormOptions<Group>) {
    const create = useCreateGroup();
    const [name, setName] = useState("");
    const [category, setCategory] = useState<GroupCategory>("Home");
    const [draft, setDraft] = useState("");
    const [members, setMembers] = useState<string[]>([]);
    // Member name to friend's user id: friends picked from the list, and names tied to one by hand.
    const [links, setLinks] = useState<Record<string, string>>({});
    /** The typed member whose friend picker is open. */
    const [linking, setLinking] = useState<string | null>(null);
    const [entryError, setEntryError] = useState("");
    const { resolve, friendsToAdd, pastMembers, ...group } = groupMembers({
      friends,
      creatorName,
      isSelf,
      members,
      links,
    });

    return {
      ...group,
      friendsToAdd: friendsToAdd(draft),
      pastMembers: pastMembers(groups),
      name,
      setName,
      category,
      setCategory,
      draft,
      typeMember(text: string) {
        setDraft(text);
        setEntryError("");
      },
      linking,
      setLinking,
      /** The friend picker's choice for the member it is open for. */
      linkedId: linking ? (links[linking] ?? "") : "",
      linkChoices: linking
        ? friends.filter((f) => f.userId === links[linking] || !group.usedFriendIds.has(f.userId))
        : [],
      linkTo(friendId: string) {
        if (!linking) return;
        setLinks((current) =>
          friendId ? { ...current, [linking]: friendId } : omit(current, linking),
        );
      },
      addMember(typed: string, friend?: FriendEntry) {
        const added = resolve(typed, friend);
        if (added.error !== undefined) return setEntryError(added.error);
        const { member, friendId } = added;
        setMembers([...members, member]);
        if (friendId) setLinks((current) => ({ ...current, [member]: friendId }));
        setDraft("");
        setEntryError("");
      },
      removeMember(member: string) {
        setMembers(members.filter((other) => other !== member));
        setLinks((current) => omit(current, member));
        if (linking === member) setLinking(null);
        setEntryError("");
      },
      submit() {
        if (!name.trim() || create.isPending) return;
        if (draft.trim()) {
          setEntryError(`Add "${draft.trim()}" to the group, or clear the box.`);
          focusMember();
          return;
        }
        create.mutate(
          { name: name.trim(), category, members: group.selected, memberLinks: group.memberLinks },
          { onSuccess: onCreated },
        );
      },
      entryError,
      saving: create.isPending,
      saveError: create.error?.message,
    };
  };
}
