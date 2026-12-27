import type { FriendEntry } from "./types.js";
import { sameName, uniqueNames } from "./utils.js";

/** The API's own limit. */
const MAX_MEMBERS = 100;

/**
 * Who is in a group being created, and which friend each member name gives access to.
 * One copy for web and mobile: a slip here shows the group to the wrong person.
 */
export function groupMembers({
  friends,
  creatorName,
  isSelf,
  members,
  links,
}: {
  friends: readonly FriendEntry[];
  creatorName: string;
  isSelf: (name: string) => boolean;
  /** Names added so far, without the creator. */
  members: readonly string[];
  /** Member name to friend's user id: friends picked, and names tied to one by hand. */
  links: Readonly<Record<string, string>>;
}) {
  // Members are names, so two friends with one display name would collapse into one entry;
  // give each a distinct member name so the friend the user picks is the one linked. The same
  // goes for a friend who shares your own name, or whose name reads like someone's @handle.
  const memberName = (f: FriendEntry) =>
    isSelf(f.name) ||
    f.name.startsWith("@") ||
    friends.some((o) => sameName(o.name, f.name) && o.userId !== f.userId)
      ? `${f.name} (${f.handle ?? f.userId})`
      : f.name;
  /** The friend a member name stands for, however its capitals were typed, or their @handle. */
  const friendFor = (name: string) =>
    friends.find((f) => f.handle && sameName(f.handle, name)) ??
    friends.find((f) => sameName(memberName(f), name));
  const selected = uniqueNames([creatorName, ...members]);
  const isSelected = (name: string) => selected.some((member) => sameName(member, name));
  const linkFor = (member: string) =>
    links[member] ?? (member === creatorName ? undefined : friendFor(member)?.userId);
  const usedFriendIds = new Set(selected.map(linkFor).filter(Boolean));

  return {
    selected,
    friendFor,
    linkFor,
    usedFriendIds,
    /** Linked friends get access to the group and a notification. */
    memberLinks: selected.flatMap((member) => {
      const userId = linkFor(member);
      return userId ? [{ name: member, userId }] : [];
    }),
    /** Friends still to add; the member field doubles as friend search. */
    friendsToAdd(search: string) {
      const query = search.trim().toLowerCase();
      return friends.filter(
        (friend) =>
          !isSelected(memberName(friend)) &&
          !usedFriendIds.has(friend.userId) &&
          (!query || `${friend.name} ${friend.handle ?? ""}`.toLowerCase().includes(query)),
      );
    },
    /** People from your other groups who aren't friends: quick to re-add, but they get no access. */
    pastMembers: (groups: readonly { members: string[] }[]) =>
      uniqueNames(groups.flatMap((group) => group.members)).filter(
        (member) => !isSelected(member) && !friendFor(member) && !isSelf(member),
      ),
    /** The member to add for a typed name or a picked friend, or why it can't be added. */
    resolve(
      typed: string,
      friend = friendFor(typed),
    ): { error: string } | { error?: undefined; member: string; friendId?: string } {
      const member = friend ? memberName(friend) : typed;
      if (!member) return { error: "Enter a member name." };
      if (!friend && isSelf(member)) return { error: "You're already added." };
      if (isSelected(member) || (friend && usedFriendIds.has(friend.userId)))
        return { error: "This member is already added." };
      if (selected.length >= MAX_MEMBERS)
        return { error: `A group can have up to ${MAX_MEMBERS} members.` };
      return { member, friendId: friend?.userId };
    },
  };
}
