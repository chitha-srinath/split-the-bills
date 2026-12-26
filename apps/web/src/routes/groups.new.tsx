import { sameName, uniqueNames, type GroupCategory } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  House,
  MoreVertical,
  Plus,
  X,
  ShoppingBag,
  Users,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { InitialsAvatar } from "../components/initials-avatar";
import { authClient } from "../lib/auth-client";
import {
  friendsQueryOptions,
  groupsQueryOptions,
  profileQueryOptions,
  useCreateGroup,
} from "../lib/api-client";
import { useSelfAliases } from "../hooks/use-self-aliases";

export const Route = createFileRoute("/groups/new")({
  component: CreateGroupPage,
});

const omit = (record: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

// One icon per GroupCategory; `satisfies` fails the build if a category is added without one.
const categories = {
  Home: House,
  Dining: Utensils,
  Groceries: ShoppingBag,
  Friends: Users,
} satisfies Record<GroupCategory, LucideIcon>;

/** The API's own limit. */
const MAX_MEMBERS = 100;

function CreateGroupPage() {
  const { data: session } = authClient.useSession();
  const { creatorName, isSelf } = useSelfAliases();
  const groups = useQuery(groupsQueryOptions(session?.user.id));
  const friends = useQuery(friendsQueryOptions(session?.user.id));
  const friendList = friends.data?.friends ?? [];
  const profile = useQuery(profileQueryOptions(session?.user.id));
  const myPhoto = profile.data?.avatar ?? session?.user.image;
  // Members are names, so two friends with one display name would collapse into one entry;
  // give each a distinct member name so the friend the user picks is the one linked. The same
  // goes for a friend who shares your own name, or whose name reads like someone's @handle.
  const memberName = (f: (typeof friendList)[number]) =>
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
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<GroupCategory>("Home");
  const [draft, setDraft] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  // Member name to friend's user id: friends added below, and names tied to one ("Link to friend…").
  const [links, setLinks] = useState<Record<string, string>>({});
  const [linking, setLinking] = useState<string | null>(null);
  const [entryError, setEntryError] = useState("");
  const memberInput = useRef<HTMLInputElement>(null);
  const selected = uniqueNames([creatorName, ...members]);
  const isSelected = (name: string) => selected.some((member) => sameName(member, name));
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
    if (linking === member) setLinking(null);
    setEntryError("");
  }
  function submit(event: FormEvent) {
    event.preventDefault();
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
        // Linked friends get read access to the group and a notification.
        memberLinks: selected.flatMap((member) => {
          const userId = linkFor(member);
          return userId ? [{ name: member, userId }] : [];
        }),
      },
      {
        onSuccess: (group) => {
          void navigate({
            to: "/groups/$groupId",
            params: { groupId: group.id },
          });
        },
      },
    );
  }
  const disabled = create.isPending || !name.trim();
  const submitLabel = create.isPending ? "Creating…" : "Create group";
  const memberCount = `${selected.length} ${selected.length === 1 ? "member" : "members"}`;
  // Beside whichever Create button is on screen.
  const createError = (className: string) =>
    create.error && (
      <p role="alert" className={`text-sm text-destructive ${className}`}>
        {create.error.message}
      </p>
    );
  return (
    <main className="mx-auto max-w-5xl pb-24">
      <form onSubmit={submit} className="space-y-6 lg:space-y-4">
        <header className="flex items-center gap-4 lg:gap-3">
          <Link
            to="/"
            aria-label="Back to groups"
            className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-container"
          >
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-xl font-bold tracking-tight md:text-2xl">
              Create group
              <span className="max-lg:hidden"> &amp; add users</span>
            </h1>
            <p className="text-xs font-medium text-muted-foreground md:text-sm md:font-normal">
              <span className="md:hidden">Name &amp; add members</span>
              <span className="max-md:hidden lg:hidden">Name your group and add all members</span>
              <span className="max-lg:hidden">
                Set the group name and pick everyone who splits bills here
              </span>
            </p>
          </div>
          <button
            disabled={disabled}
            className="min-h-11 shrink-0 rounded-full bg-primary px-6 text-sm lg:min-h-10 lg:px-4 font-semibold text-primary-foreground shadow-card-rest disabled:opacity-50 max-md:hidden"
          >
            {submitLabel}
          </button>
        </header>
        {createError("max-md:hidden")}
        <div className="grid grid-cols-1 items-start gap-6 lg:gap-4">
          <section className="space-y-4 rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated lg:space-y-3 lg:p-4">
            <label className="grid gap-1 text-xs font-medium text-muted-foreground">
              Group name
              <input
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Weekend Coffee"
                className="min-h-12 w-full rounded-2xl border border-input bg-surface-container-low px-4 font-display text-base font-semibold text-foreground"
              />
            </label>
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-muted-foreground">
                <span className="lg:hidden">Group type</span>
                <span className="max-lg:hidden">Category</span>
              </legend>
              <div className="flex flex-wrap gap-1">
                {(Object.keys(categories) as GroupCategory[]).map((value) => {
                  const Icon = categories[value];
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={category === value}
                      onClick={() => setCategory(value)}
                      className={`inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-xs font-semibold ${category === value ? "bg-primary text-primary-foreground shadow-card-rest" : "bg-surface-container"}`}
                    >
                      <Icon size={15} aria-hidden="true" className="lg:hidden" />
                      {value}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </section>
          {/* Stitch: the Members heading sits above an unboxed section; only the chip input is a card. */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold">Members</h2>
              <span className="text-xs font-semibold text-success">{selected.length} added</span>
            </div>
            <div className="space-y-3 rounded-3xl border border-border/45 bg-card p-4 shadow-card-rest">
              <ul className="flex flex-wrap gap-2" aria-label="Members">
                {selected.map((member) => {
                  const linkedFriend = friendList.find((f) => f.userId === linkFor(member));
                  const custom = member !== creatorName && !friendFor(member);
                  return (
                    <li
                      key={member}
                      className={`flex max-w-full min-h-9 min-w-0 items-center gap-1.5 rounded-full border py-0.5 pr-0.5 pl-1 ${custom ? "border-dashed border-border bg-surface-container-low" : "border-border/40 bg-surface-container"}`}
                    >
                      <InitialsAvatar
                        name={member}
                        photo={member === creatorName ? myPhoto : linkedFriend?.avatar}
                        className="size-6 text-[10px]"
                      />
                      <span className="min-w-0 pr-1">
                        <span className="block truncate text-xs font-semibold">
                          {member === creatorName ? "You" : member}
                        </span>
                        {custom && linkedFriend && (
                          <span className="block truncate text-xs text-success">
                            {linkedFriend.handle ?? linkedFriend.name} · has access
                          </span>
                        )}
                      </span>
                      {custom && friendList.length > 0 && (
                        <button
                          type="button"
                          aria-label={`Link ${member} to a friend`}
                          aria-expanded={linking === member}
                          onClick={() => setLinking(linking === member ? null : member)}
                          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-container"
                        >
                          <MoreVertical size={16} aria-hidden="true" />
                        </button>
                      )}
                      {member !== creatorName && (
                        <button
                          type="button"
                          aria-label={`Remove ${member}`}
                          onClick={() => removeMember(member)}
                          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-container"
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {linking && (
                <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-surface-container-low p-3 md:items-center">
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold md:flex-row md:items-center md:gap-2">
                    <span className="min-w-0 wrap-anywhere">Link {linking} to friend…</span>
                    <select
                      value={links[linking] ?? ""}
                      onChange={(e) =>
                        setLinks((current) =>
                          e.target.value
                            ? { ...current, [linking]: e.target.value }
                            : omit(current, linking),
                        )
                      }
                      className="min-h-11 min-w-0 flex-1 rounded-2xl border border-input bg-card px-3 text-sm font-normal"
                    >
                      <option value="">Not linked</option>
                      {friendList
                        .filter((f) => f.userId === links[linking] || !usedFriendIds.has(f.userId))
                        .map((f) => (
                          <option key={f.userId} value={f.userId}>
                            {f.name}
                            {f.handle ? ` (${f.handle})` : ""}
                          </option>
                        ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => setLinking(null)}
                    className="min-h-11 rounded-full px-4 text-xs font-semibold text-primary"
                  >
                    Done
                  </button>
                </div>
              )}
              <div className="flex gap-1">
                <input
                  ref={memberInput}
                  aria-label="Member name"
                  maxLength={100}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setEntryError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addMember(draft.trim());
                    }
                  }}
                  placeholder="Type a name or search friends..."
                  className="min-h-11 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring rounded-xl border border-input px-3"
                />
                <button
                  type="button"
                  onClick={() => addMember(draft.trim())}
                  className="flex items-center gap-1 rounded-full border border-border/45 bg-surface-container-high px-4 text-xs font-semibold"
                >
                  <Plus size={14} aria-hidden="true" /> Add
                </button>
              </div>
            </div>
            {entryError && (
              <p role="alert" className="text-sm text-destructive">
                {entryError}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Friends you add can see this group, add bills to it, and get notified.
            </p>
            {friends.isError && !friends.data && (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
                Could not load your friends.
                <button
                  type="button"
                  disabled={friends.isFetching}
                  onClick={() => void friends.refetch()}
                  className="min-h-11 rounded-full px-3 font-semibold text-primary disabled:opacity-60"
                >
                  Try again
                </button>
              </div>
            )}
            {friendsToAdd.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-display text-base font-semibold">Friends</h3>
                <ul className="grid gap-2 md:grid-cols-2">
                  {friendsToAdd.map((friend) => (
                    <li
                      key={friend.userId}
                      className="flex min-w-0 items-center gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-3 shadow-card-rest"
                    >
                      <InitialsAvatar
                        name={friend.name}
                        photo={friend.avatar}
                        className="size-10 text-xs lg:size-9"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display font-semibold">
                          {friend.name}
                        </span>
                        {friend.handle && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {friend.handle}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        aria-label={`Add ${friend.name}${friend.handle ? ` (${friend.handle})` : ""}`}
                        onClick={() => addMember(friend.name, friend)}
                        className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"
                      >
                        <Plus size={18} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {pastMembers.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-medium text-muted-foreground">
                  From your other groups
                </h3>
                <div className="flex flex-wrap gap-2">
                  {pastMembers.map((member) => (
                    <button
                      key={member}
                      type="button"
                      onClick={() => addMember(member)}
                      className="inline-flex min-h-9 max-w-full items-center gap-1 rounded-full bg-surface-container px-3 text-xs font-semibold"
                    >
                      <Plus size={14} aria-hidden="true" className="shrink-0" />
                      <span className="truncate">{member}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
        {/* Sticky offsets count from inside the shell scroller's pb-20, so 4.5rem nav − 5rem padding. */}
        <div className="sticky bottom-[calc(env(safe-area-inset-bottom)-0.5rem)] -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/35 bg-card/95 px-4 py-4 shadow-dock backdrop-blur-md md:hidden">
          {createError("basis-full")}
          <span>
            <span className="block text-xs font-medium text-muted-foreground">Ready to split</span>
            <span className="font-display font-semibold">{memberCount}</span>
          </span>
          <button
            disabled={disabled}
            className="min-h-12 rounded-full bg-primary px-6 font-semibold text-primary-foreground disabled:opacity-50"
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </main>
  );
}
