import type { FriendEntry } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@bill-splitter/ui/components/dropdown-menu";
import { Mail, MoreHorizontal, UserMinus, Users, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { PENDING_INVITE_KEY } from "../lib/pending-invite";
import { AddFriendSheet } from "../components/add-friend-sheet";
import { PageBell } from "../components/notification-bell";
import { InitialsAvatar } from "../components/initials-avatar";
import { EmptyState } from "../components/state-views";
import {
  friendsQueryOptions,
  groupsQueryOptions,
  inviteQueryOptions,
  useAcceptFriend,
  useAddFriend,
  useClaimInvite,
  useRemoveFriend,
} from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/friends")({
  // ?add=@handle comes from a profile's Share QR code.
  validateSearch: (search: Record<string, unknown>): { add?: string } =>
    typeof search.add === "string" && /^@?[A-Za-z0-9_]{2,30}$/.test(search.add)
      ? { add: search.add }
      : {},
  component: FriendsPage,
});

const cardBase =
  "flex min-w-0 items-center gap-3 rounded-3xl border border-border/40 p-3 shadow-card-rest";
const card = `${cardBase} bg-surface-container-low`;

function FriendsPage() {
  const { data: session } = authClient.useSession();
  const friends = useQuery(friendsQueryOptions(session?.user?.id));
  const groups = useQuery(groupsQueryOptions(session?.user?.id));
  const { add: addQuery = "" } = Route.useSearch();
  // Groups you share with a friend: yours they're linked to, plus theirs you're linked to.
  const groupsWith = (userId: string) =>
    (groups.data ?? []).filter((group) =>
      group.role === "member"
        ? group.ownerId === userId
        : group.memberLinks?.some((link) => link.userId === userId),
    ).length;
  const add = useAddFriend();
  const [message, setMessage] = useState("");
  const accept = useAcceptFriend();
  const remove = useRemoveFriend();
  if (friends.isPending) return <p role="status">Loading your friends…</p>;
  if (friends.isError)
    return (
      <div role="alert" className="rounded-2xl bg-destructive/10 p-6 text-destructive">
        Could not load your friends.
      </div>
    );
  const { friends: accepted, incoming, outgoing, invited } = friends.data;
  const busy = accept.isPending || remove.isPending;

  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24 lg:space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-4xl lg:text-2xl">
          Friends
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          <AddFriendSheet initialQuery={addQuery} />
          <PageBell />
        </div>
      </header>
      {(message || add.error) && (
        <p role="status" className={`text-sm ${add.error ? "text-destructive" : "text-success"}`}>
          {add.error?.message ?? message}
        </p>
      )}

      <PendingInvite />

      {incoming.length > 0 && (
        <Section title={`Requests (${incoming.length})`}>
          {incoming.map((entry) => (
            <Person key={entry.id} entry={entry} raised>
              <button
                disabled={busy}
                onClick={() => accept.mutate(entry.id)}
                className="min-h-10 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                Accept
              </button>
              <button
                disabled={busy}
                onClick={() => remove.mutate(entry.id)}
                className="min-h-10 rounded-full px-3 text-xs font-semibold text-muted-foreground hover:bg-surface-container disabled:opacity-50"
              >
                Decline
              </button>
            </Person>
          ))}
        </Section>
      )}

      {accepted.length === 0 && incoming.length === 0 ? (
        <EmptyState
          icon={<Users size={32} aria-hidden="true" />}
          title="Add friends to split bills with them"
          body="Find people by their @handle or email. Friends you add to a group can see its bills."
        >
          <AddFriendSheet triggerClassName="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-card-rest" />
        </EmptyState>
      ) : (
        <Section title={`Your friends (${accepted.length})`} wide>
          {accepted.length === 0 ? (
            <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6 text-sm">
              No friends yet. Accept a request above or add someone by @handle or email.
            </p>
          ) : (
            accepted.map((entry) => {
              const shared = groupsWith(entry.userId);
              return (
                <Person
                  key={entry.id}
                  entry={entry}
                  note={
                    groups.data ? `In ${shared} ${shared === 1 ? "group" : "groups"}` : undefined
                  }
                >
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={`Options for ${entry.name}`}
                      className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-container"
                    >
                      <MoreHorizontal size={18} aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        disabled={busy}
                        className="min-h-11 gap-2 text-destructive"
                        onClick={() => {
                          if (
                            confirm(
                              `Remove ${entry.name} from your friends? You'll also stop sharing groups with each other.`,
                            )
                          )
                            remove.mutate(entry.id);
                        }}
                      >
                        <UserMinus size={16} aria-hidden="true" />
                        Remove friend
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </Person>
              );
            })
          )}
        </Section>
      )}

      {(outgoing.length > 0 || invited.length > 0) && (
        <Section title="Invited" wide>
          {outgoing.map((entry) => (
            <Person key={entry.id} entry={entry} note="Request sent">
              <RemoveButton
                label={`Cancel request to ${entry.name}`}
                disabled={busy}
                onClick={() => remove.mutate(entry.id)}
              />
            </Person>
          ))}
          {invited.map((invite) => (
            <div key={invite.id} className={card}>
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-container">
                <Mail size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display font-semibold">{invite.email}</span>
                <span className="mt-1 inline-block rounded-full bg-surface-container-high px-2 py-0.5 text-xs text-muted-foreground">
                  Pending
                </span>
              </span>
              <button
                disabled={add.isPending}
                onClick={() =>
                  add.mutate(invite.email, {
                    onSuccess: () => setMessage(`Invite re-sent to ${invite.email}.`),
                  })
                }
                className="min-h-10 rounded-full px-3 text-xs font-semibold text-primary hover:bg-surface-container"
              >
                Resend
              </button>
              <RemoveButton
                label={`Cancel invite to ${invite.email}`}
                disabled={busy}
                onClick={() => remove.mutate(invite.id)}
              />
            </div>
          ))}
        </Section>
      )}
    </main>
  );
}

/** An invite link the user opened: claimed only if they accept it here. */
function PendingInvite() {
  const [token, setToken] = useState(() => localStorage.getItem(PENDING_INVITE_KEY));
  const invite = useQuery(inviteQueryOptions(token));
  const claim = useClaimInvite();
  if (!token || invite.isPending) return null;
  const forget = () => {
    localStorage.removeItem(PENDING_INVITE_KEY);
    setToken(null);
  };
  const dismiss = (
    <button
      disabled={claim.isPending}
      onClick={forget}
      className="min-h-10 rounded-full px-3 text-xs font-semibold text-muted-foreground hover:bg-surface-container disabled:opacity-50"
    >
      Dismiss
    </button>
  );
  if (invite.isError)
    return (
      <div role="status" className={card}>
        <span className="min-w-0 flex-1 text-sm">
          This invite link has expired or was already used.
        </span>
        {dismiss}
      </div>
    );
  const { fromName, fromHandle } = invite.data;
  return (
    <section aria-label="Friend invite" className={card}>
      <InitialsAvatar name={fromName} className="size-10 text-xs" />
      <span className="min-w-0 flex-1 text-sm">
        <span className="font-semibold">{fromName}</span>
        {fromHandle ? ` (${fromHandle})` : ""} invited you to be friends.
        {claim.error && <span className="block text-destructive">{claim.error.message}</span>}
      </span>
      <button
        disabled={claim.isPending}
        onClick={() => claim.mutate(token, { onSuccess: forget })}
        className="min-h-10 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50"
      >
        Accept
      </button>
      {dismiss}
    </section>
  );
}

function Section({
  title,
  wide = false,
  children,
}: {
  title: string;
  /** Three columns on desktop, as Stitch lays out friends and invites. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <div className={`grid gap-2 md:grid-cols-2 ${wide ? "lg:grid-cols-3" : ""}`}>{children}</div>
    </section>
  );
}

function Person({
  entry,
  note,
  raised = false,
  children,
}: {
  entry: FriendEntry;
  note?: string;
  /** Requests sit a step above the friend list, on the lightest surface. */
  raised?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={raised ? `${cardBase} bg-card` : card}>
      <InitialsAvatar name={entry.name} className="size-10 text-xs" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display font-semibold">{entry.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {[entry.handle, note].filter(Boolean).join(" · ")}
        </span>
      </span>
      {children}
    </div>
  );
}

function RemoveButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-container disabled:opacity-50"
    >
      <X size={16} aria-hidden="true" />
    </button>
  );
}
