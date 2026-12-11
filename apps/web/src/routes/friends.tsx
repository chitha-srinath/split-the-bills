import type { FriendEntry } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Mail, UserPlus, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { PENDING_INVITE_KEY } from "../components/app-shell";
import { InitialsAvatar } from "../components/initials-avatar";
import {
  friendsQueryOptions,
  inviteQueryOptions,
  useAcceptFriend,
  useAddFriend,
  useClaimInvite,
  useRemoveFriend,
} from "../lib/api-client";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/friends")({ component: FriendsPage });

const card =
  "flex min-w-0 items-center gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-3 shadow-card-rest";

function FriendsPage() {
  const { data: session } = authClient.useSession();
  const friends = useQuery(friendsQueryOptions(session?.user?.id));
  const add = useAddFriend();
  const accept = useAcceptFriend();
  const remove = useRemoveFriend();
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = query.trim();
    if (!value || add.isPending) return;
    setMessage("");
    add.mutate(value, {
      onSuccess: (result) => {
        setQuery("");
        setMessage(
          result.status === "invited"
            ? `${value} isn't on Tabby yet. We emailed them an invite.`
            : result.status === "accepted"
              ? `You're now friends with ${result.friend.name}.`
              : `Friend request sent to ${result.friend.name}.`,
        );
      },
    });
  }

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
    <main className="mx-auto max-w-3xl space-y-6 pb-24 lg:space-y-4">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-4xl lg:text-2xl">
          Friends
        </h1>
        <p className="text-sm text-muted-foreground">
          Friends you add to a group can see its bills and get notified.
        </p>
      </header>

      <PendingInvite />

      <form
        onSubmit={submit}
        className="flex flex-wrap gap-2 rounded-3xl border border-border/45 bg-card p-4 shadow-card-elevated"
      >
        <label className="min-w-0 flex-1 basis-56">
          <span className="sr-only">Friend's @handle or email</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="@handle or email"
            maxLength={254}
            className="min-h-11 w-full rounded-2xl border border-border/45 bg-surface-container-low px-4 text-sm"
          />
        </label>
        <button
          disabled={!query.trim() || add.isPending}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-card-rest disabled:opacity-50"
        >
          <UserPlus size={16} aria-hidden="true" />
          {add.isPending ? "Adding…" : "Add friend"}
        </button>
        {(message || add.error) && (
          <p
            role="status"
            className={`w-full text-sm ${add.error ? "text-destructive" : "text-success"}`}
          >
            {add.error?.message ?? message}
          </p>
        )}
      </form>

      {incoming.length > 0 && (
        <Section title={`Requests (${incoming.length})`}>
          {incoming.map((entry) => (
            <Person key={entry.id} entry={entry}>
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

      <Section title={`Your friends (${accepted.length})`}>
        {accepted.length === 0 ? (
          <p className="rounded-3xl border border-border/40 bg-surface-container-low p-6 text-sm">
            No friends yet. Add someone by their @handle or email to split bills with them.
          </p>
        ) : (
          accepted.map((entry) => (
            <Person key={entry.id} entry={entry}>
              <RemoveButton
                label={`Remove ${entry.name}`}
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      `Remove ${entry.name} from your friends? You'll also stop sharing groups with each other.`,
                    )
                  )
                    remove.mutate(entry.id);
                }}
              />
            </Person>
          ))
        )}
      </Section>

      {(outgoing.length > 0 || invited.length > 0) && (
        <Section title="Pending">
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
                <span className="text-xs text-muted-foreground">Invited · not on Tabby yet</span>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <div className="grid gap-2 md:grid-cols-2">{children}</div>
    </section>
  );
}

function Person({
  entry,
  note,
  children,
}: {
  entry: FriendEntry;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className={card}>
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
