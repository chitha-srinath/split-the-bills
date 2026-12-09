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
import { authClient } from "../lib/auth-client";
import { groupsQueryOptions, useCreateGroup } from "../lib/api-client";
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
  const create = useCreateGroup();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<GroupCategory>("Home");
  const [draft, setDraft] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [custom, setCustom] = useState<string[]>([]);
  const [entryError, setEntryError] = useState("");
  const selected = [...new Set([creatorName, ...members])];
  const candidates = [
    ...new Set([...selected, ...custom, ...(groups.data ?? []).flatMap((group) => group.members)]),
  ].filter((member) => member === creatorName || !isSelf(member)); // other self aliases (e.g. "Aarav" for @aarav) are already "You"
  function addMember() {
    const member = draft.trim();
    if (!member || selected.includes(member)) {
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
      { name: name.trim(), category, members: selected },
      {
        onSuccess: (group) => {
          void navigate({ to: "/groups/$groupId", params: { groupId: group.id } });
        },
      },
    );
  }
  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24">
      <header className="flex items-center gap-4">
        <Link
          to="/"
          aria-label="Back to groups"
          className="grid size-11 place-items-center rounded-full bg-card"
        >
          <ArrowLeft />
        </Link>
        <div>
          <h1 className="text-3xl font-black">Create group</h1>
          <p className="text-muted-foreground">Name your group and add members.</p>
        </div>
      </header>
      <form
        onSubmit={submit}
        className="grid items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
      >
        <section className="space-y-5 rounded-3xl bg-card p-5 md:p-6">
          <label className="grid gap-2 font-bold">
            Group name
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Flat 4B Roomies"
              className="min-h-12 w-full rounded-2xl bg-muted px-4 font-normal"
            />
          </label>
          <fieldset>
            <legend className="mb-3 font-bold">Group type</legend>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(categories) as GroupCategory[]).map((value) => {
                const Icon = categories[value];
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={category === value}
                    onClick={() => setCategory(value)}
                    className={`flex min-h-12 items-center justify-center gap-2 rounded-2xl text-sm font-bold ${category === value ? "bg-primary text-primary-foreground" : "bg-muted"}`}
                  >
                    <Icon size={17} />
                    {value}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </section>
        <section className="space-y-4 rounded-3xl bg-card p-5 md:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Add users</h2>
            <span className="rounded-full bg-accent px-3 py-1 text-sm">
              {selected.length} selected
            </span>
          </div>
          <div className="flex gap-2">
            <input
              aria-label="Member name"
              maxLength={100}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addMember();
                }
              }}
              placeholder="Member name"
              className="min-h-11 min-w-0 flex-1 rounded-2xl bg-muted px-4"
            />
            <button
              type="button"
              onClick={addMember}
              className="flex items-center gap-1 rounded-full bg-secondary px-4 font-bold"
            >
              <Plus size={16} /> Add
            </button>
          </div>
          {entryError && <p role="alert">{entryError}</p>}
          <div className="grid gap-2 lg:grid-cols-2">
            {candidates.map((member) => (
              <button
                key={member}
                type="button"
                aria-pressed={selected.includes(member)}
                disabled={member === creatorName}
                onClick={() =>
                  setMembers(
                    selected.includes(member)
                      ? members.filter((other) => other !== member)
                      : [...members, member],
                  )
                }
                className="flex min-w-0 items-center gap-3 rounded-2xl bg-muted p-3 text-left"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-container font-bold">
                  {member.slice(0, 2).toUpperCase()}
                </span>
                <b className="flex-1 truncate">
                  {member === creatorName ? `You (${member})` : member}
                </b>
                {selected.includes(member) && <Check size={18} className="text-primary" />}
              </button>
            ))}
          </div>
        </section>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-card p-5 md:col-span-2">
          <span className="font-bold">
            Ready to split · {selected.length} {selected.length === 1 ? "member" : "members"}
          </span>
          <button
            disabled={create.isPending || !name.trim() || Boolean(draft.trim())}
            className="min-h-12 rounded-full bg-primary px-6 font-bold text-primary-foreground disabled:opacity-50"
          >
            {create.isPending ? "Creating…" : "Create group"}
          </button>
          {create.error && (
            <p role="alert" className="w-full text-destructive">
              {create.error.message}
            </p>
          )}
        </div>
      </form>
    </main>
  );
}
