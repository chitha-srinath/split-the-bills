import type { FriendEntry } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@bill-splitter/ui/components/dropdown-menu";
import { Mail, MoreHorizontal, UserMinus, Users, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { PENDING_INVITE_KEY } from "../lib/pending-invite";
import { safeLocal } from "../lib/safe-storage";
import { AddFriendSheet } from "../components/add-friend-sheet";
import { PageBell } from "../components/notification-bell";
import { InitialsAvatar } from "../components/initials-avatar";
import { ErrorState } from "../components/state-views";
import {
  ApiError,
  friendsQueryOptions,
  groupsQueryOptions,
  inviteQueryOptions,
  useAcceptFriend,
  useAddFriend,
  useClaimInvite,
  useRemoveFriend,
  requestErrorText,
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
  const navigate = useNavigate();
  // Polled like the bell, so a request it announces shows up here too.
  const friends = useQuery({
    ...friendsQueryOptions(session?.user?.id),
    refetchInterval: 30_000,
  });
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
  // A failed refresh keeps the list already on screen.
  if (!friends.data)
    return (
      <ErrorState
        title="Could not load your friends"
        retrying={friends.isFetching}
        onRetry={() => void friends.refetch()}
      />
    );
  const { friends: accepted, incoming, outgoing, invited } = friends.data;
  const busy = accept.isPending || remove.isPending;
  const answerError = accept.error ?? remove.error;
  /** Each action starts clean, so the last one's result doesn't stay on screen. */
  const clearResults = () => {
    setMessage("");
    add.reset();
    accept.reset();
    remove.reset();
  };
  const acceptRequest = (id: string) => {
    clearResults();
    accept.mutate(id);
  };
  const removeEntry = (id: string) => {
    clearResults();
    remove.mutate(id);
  };
  const empty = accepted.length === 0 && incoming.length === 0;

  return (
    <main className="mx-auto max-w-5xl space-y-6 pb-24 md:space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold tracking-tight">Friends</h1>
        <div className="flex shrink-0 items-center gap-2">
          {/* The empty card has its own button; this sheet stays mounted because ?add= opens it. */}
          <AddFriendSheet
            initialQuery={addQuery}
            // Otherwise a reload would open the scanned profile again.
            onClose={() => {
              if (addQuery) void navigate({ to: "/friends", search: {}, replace: true });
            }}
            triggerClassName={
              empty
                ? "hidden"
                : "inline-flex min-h-10 items-center gap-1 rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground shadow-card-rest md:min-h-11 md:text-sm md:font-semibold"
            }
          />
          <PageBell />
        </div>
      </header>
      {(message || add.error) && (
        <p role="status" className={`text-sm ${add.error ? "text-destructive" : "text-success"}`}>
          {add.error?.message ?? message}
        </p>
      )}

      {answerError && (
        <p role="alert" className="text-sm text-destructive">
          {requestErrorText(answerError)}
        </p>
      )}

      <PendingInvite />

      {incoming.length > 0 && (
        <Section title={`Requests (${incoming.length})`}>
          {incoming.map((entry) => (
            <Person key={entry.id} entry={entry} raised>
              <button
                disabled={busy}
                onClick={() => acceptRequest(entry.id)}
                className="min-h-10 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                Accept
              </button>
              <button
                disabled={busy}
                onClick={() => removeEntry(entry.id)}
                className="min-h-10 rounded-full px-3 text-xs font-semibold text-muted-foreground hover:bg-surface-container disabled:opacity-50"
              >
                Decline
              </button>
            </Person>
          ))}
        </Section>
      )}

      {empty ? (
        <section className="flex min-h-[50dvh] items-center justify-center">
          <div className="flex w-full flex-col items-center gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-8 text-center shadow-card-rest md:max-w-md">
            <span className="grid size-12 place-items-center rounded-full bg-surface-container-highest text-muted-foreground">
              <Users size={24} aria-hidden="true" />
            </span>
            <h2 className="text-base text-balance">Add friends to split bills with them</h2>
            <AddFriendSheet
              showIcon={false}
              triggerClassName="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-card-rest"
            />
          </div>
        </section>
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
                      className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-container-high"
                    >
                      <MoreHorizontal size={18} aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-max">
                      <DropdownMenuItem
                        disabled={busy}
                        variant="destructive"
                        className="min-h-11 gap-2"
                        onClick={() => {
                          if (
                            confirm(
                              `Remove ${entry.name} from your friends? You'll also stop sharing groups with each other.${
                                !groups.data || shared > 0
                                  ? " Unpaid money in a shared group will then show only for the group's owner, so settle up first."
                                  : ""
                              }`,
                            )
                          )
                            removeEntry(entry.id);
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
                onClick={() => removeEntry(entry.id)}
              />
            </Person>
          ))}
          {invited.map((invite) => (
            <div key={invite.id} className={card}>
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-container-high text-muted-foreground">
                <Mail size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm wrap-anywhere">{invite.email}</span>
                <span className="mt-1 inline-block rounded-full bg-surface-container-high px-2 py-1 text-xs font-medium text-muted-foreground">
                  Pending
                </span>
              </span>
              <button
                disabled={add.isPending}
                onClick={() => {
                  clearResults();
                  add.mutate(invite.email, {
                    onSuccess: () => setMessage(`Invite re-sent to ${invite.email}.`),
                  });
                }}
                className="min-h-10 rounded-full px-2 text-xs font-medium text-primary"
              >
                Resend
              </button>
              <RemoveButton
                label={`Cancel invite to ${invite.email}`}
                disabled={busy}
                onClick={() => removeEntry(invite.id)}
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
  const [token, setToken] = useState(() => safeLocal.get(PENDING_INVITE_KEY));
  const invite = useQuery(inviteQueryOptions(token));
  const claim = useClaimInvite();
  if (!token || invite.isPending) return null;
  const forget = () => {
    safeLocal.remove(PENDING_INVITE_KEY);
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
  if (invite.isError) {
    // Only a 404 means the invite is gone; offline or a server error says nothing about it.
    const gone = invite.error instanceof ApiError && invite.error.status === 404;
    return (
      <div role="status" className={card}>
        <span className="min-w-0 flex-1 text-sm">
          {gone
            ? "This invite link has expired or was already used."
            : "Couldn't check your friend invite."}
        </span>
        {!gone && (
          <button
            disabled={invite.isFetching}
            onClick={() => void invite.refetch()}
            className="min-h-10 rounded-full px-3 text-xs font-semibold text-primary disabled:opacity-50"
          >
            Try again
          </button>
        )}
        {dismiss}
      </div>
    );
  }
  const { fromName, fromHandle, fromAvatar } = invite.data;
  return (
    <section aria-label="Friend invite" className={card}>
      <InitialsAvatar name={fromName} photo={fromAvatar} className="size-10 text-xs" />
      <span className="min-w-0 flex-1 text-sm break-words">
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
  /** Three columns on wide desktops, as Stitch lays out friends and invites. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-base font-semibold">{title}</h2>
      <div className={`grid gap-2 md:grid-cols-2 md:gap-3 ${wide ? "xl:grid-cols-3" : ""}`}>
        {children}
      </div>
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
      <InitialsAvatar name={entry.name} photo={entry.avatar} className="size-10 text-xs" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-base font-semibold">{entry.name}</span>
        {/* A long handle is cut before the note is. */}
        <span className="flex text-xs whitespace-pre text-muted-foreground">
          <span className="truncate">{entry.handle}</span>
          {note && <span className="shrink-0">{entry.handle ? ` · ${note}` : note}</span>}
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
