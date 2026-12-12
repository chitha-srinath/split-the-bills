import type { GroupCategory } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  House,
  Plus,
  ShoppingBag,
  Users,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { InitialsAvatar } from "../components/initials-avatar";
import { authClient } from "../lib/auth-client";
import { friendsQueryOptions, groupsQueryOptions, useCreateGroup } from "../lib/api-client";
import { useSelfAliases } from "../hooks/use-self-aliases";

export const Route = createFileRoute("/groups/new")({ component: CreateGroupPage });

// One icon per GroupCategory; `satisfies` fails the build if a category is added without one.
const categories = {
  Home: House,
  Dining: Utensils,
  Groceries: ShoppingBag,
  Friends: Users,
} satisfies Record<GroupCategory, LucideIcon>;

function CreateGroupPage() {
  const { data: session } = authClient.useSession();
  const { creatorName, isSelf } = useSelfAliases();
  const groups = useQuery(groupsQueryOptions(session?.user.id));
  const friends = useQuery(friendsQueryOptions(session?.user.id));
  const friendList = friends.data?.friends ?? [];
  // Members are names, so two friends with one display name would collapse into one entry;
  // give each a distinct member name so the friend the user picks is the one linked.
  const memberName = (f: (typeof friendList)[number]) =>
    friendList.some((o) => o.name === f.name && o.userId !== f.userId)
      ? `${f.name} (${f.handle ?? f.userId})`
      : f.name;
  const friendByName = new Map(friendList.map((f) => [memberName(f), f]));
  const create = useCreateGroup();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<GroupCategory>("Home");
  const [draft, setDraft] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [custom, setCustom] = useState<string[]>([]);
  const [entryError, setEntryError] = useState("");
  const selectedSet = new Set([creatorName, ...members]);
  const selected = [...selectedSet];
  const candidates = [
    ...new Set([
      ...selected,
      ...friendByName.keys(),
      ...custom,
      ...(groups.data ?? []).flatMap((group) => group.members),
    ]),
  ].filter((member) => member === creatorName || !isSelf(member)); // other self aliases (e.g. "Aarav" for @aarav) are already "You"
  function addMember() {
    const member = draft.trim();
    if (!member || selectedSet.has(member)) {
      setEntryError(member ? "This member is already selected." : "Enter a member name.");
      return;
    }
    setMembers([...members, member]);
    setCustom([...new Set([...custom, member])]);
    setDraft("");
    setEntryError("");
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || draft.trim() || create.isPending) return;
    create.mutate(
      {
        name: name.trim(),
        category,
        members: selected,
        // Selected friends get read access to the group and a notification.
        memberLinks: selected.flatMap((member) => {
          const friend = member === creatorName ? undefined : friendByName.get(member);
          return friend ? [{ name: member, userId: friend.userId }] : [];
        }),
      },
      {
        onSuccess: (group) => {
          void navigate({ to: "/groups/$groupId", params: { groupId: group.id } });
        },
      },
    );
  }
  const disabled = create.isPending || !name.trim() || Boolean(draft.trim());
  const submitLabel = create.isPending ? "Creating…" : "Create group";
  const memberCount = `${selected.length} ${selected.length === 1 ? "member" : "members"}`;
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
            <h1 className="font-display text-xl font-bold tracking-tight md:text-4xl lg:text-2xl">
              Create group<span className="max-lg:hidden"> &amp; add users</span>
            </h1>
            <p className="text-xs font-medium text-muted-foreground md:text-sm md:font-normal">
              <span className="lg:hidden">Name your group and add all members</span>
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
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-4">
          <section className="space-y-4 rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated lg:space-y-3 lg:p-4">
            <label className="grid gap-1 text-xs font-medium text-muted-foreground">
              Group name
              <input
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Flat 4B Roomies"
                className="min-h-12 w-full rounded-2xl border border-border/45 bg-surface-container-low px-4 font-display text-base font-semibold text-foreground"
              />
            </label>
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-muted-foreground">Category</legend>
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
                      <Icon size={15} aria-hidden="true" />
                      {value}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </section>
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold">Add users</h2>
              <span className="text-xs font-semibold text-success">{selected.length} selected</span>
            </div>
            <div className="flex gap-1">
              <input
                aria-label="Member name"
                maxLength={100}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addMember();
                  }
                }}
                placeholder="Add user name"
                className="min-h-11 min-w-0 flex-1 rounded-2xl border border-border/45 bg-card px-4 text-sm shadow-card-rest"
              />
              <button
                type="button"
                onClick={addMember}
                className="flex items-center gap-1 rounded-full border border-border/45 bg-surface-container-high px-4 text-xs font-semibold shadow-card-rest"
              >
                <Plus size={14} /> Add user
              </button>
            </div>
            {entryError && <p role="alert">{entryError}</p>}
            <div className="grid gap-2 md:grid-cols-2">
              {candidates.map((member) => {
                const isSelected = selectedSet.has(member);
                return (
                  <button
                    key={member}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={member === creatorName}
                    onClick={() =>
                      setMembers(
                        isSelected
                          ? members.filter((other) => other !== member)
                          : [...members, member],
                      )
                    }
                    className="flex min-w-0 items-center gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-3 text-left shadow-card-rest lg:gap-2"
                  >
                    <InitialsAvatar name={member} className="size-10 text-xs lg:size-9" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display font-semibold">
                        {member === creatorName ? `You (${member})` : member}
                      </span>
                      {member !== creatorName && friendByName.has(member) && (
                        <span className="block truncate text-xs text-success">
                          Friend
                          {friendByName.get(member)!.handle
                            ? ` · ${friendByName.get(member)!.handle}`
                            : ""}{" "}
                          · can view this group
                        </span>
                      )}
                    </span>
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-full ${isSelected ? "bg-primary text-primary-foreground shadow-card-rest" : "border border-border bg-card"}`}
                    >
                      {isSelected && <Check size={16} aria-hidden="true" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/35 bg-card/95 px-4 py-4 shadow-dock backdrop-blur-md md:hidden">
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
        {create.error && (
          <p role="alert" className="w-full text-destructive">
            {create.error.message}
          </p>
        )}
      </form>
    </main>
  );
}
