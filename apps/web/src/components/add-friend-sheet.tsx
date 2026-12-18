import {
  AdaptiveSheet,
  AdaptiveSheetBody,
  AdaptiveSheetContent,
  AdaptiveSheetHeader,
  AdaptiveSheetTitle,
  AdaptiveSheetTrigger,
} from "@bill-splitter/ui/components/adaptive-sheet";
import type { FriendLookup } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { Search, UserPlus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { friendLookupQueryOptions, useAddFriend } from "../lib/api-client";
import { InitialsAvatar } from "./initials-avatar";

const row =
  "flex min-h-14 items-center gap-3 rounded-2xl border border-border/40 bg-surface-container-low p-3 text-sm";
const pill = "shrink-0 rounded-full px-4 py-2 text-xs font-semibold";

/** Stitch "Add a Friend": a dialog on wide screens, a bottom sheet on phones. */
export function AddFriendSheet({
  triggerClassName = "inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-card-rest",
  initialQuery = "",
}: {
  triggerClassName?: string;
  /** Opens the sheet already looking this up, e.g. from a scanned profile QR code. */
  initialQuery?: string;
}) {
  const [open, setOpen] = useState(Boolean(initialQuery));
  const [draft, setDraft] = useState(initialQuery);
  // Looked up on submit, not per keystroke: each lookup spends the hourly friend-lookup budget.
  const [query, setQuery] = useState(initialQuery);
  const lookup = useQuery({ ...friendLookupQueryOptions(query), enabled: open });
  const add = useAddFriend();
  const [done, setDone] = useState("");

  function search(event: FormEvent) {
    event.preventDefault();
    setDone("");
    add.reset();
    setQuery(draft.trim());
  }

  function send() {
    add.mutate(query, {
      onSuccess: (result) =>
        setDone(
          result.status === "invited"
            ? `We emailed ${query} an invite.`
            : result.status === "accepted"
              ? `You're now friends with ${result.friend.name}.`
              : `Friend request sent to ${result.friend.name}.`,
        ),
    });
  }

  return (
    <AdaptiveSheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setDraft("");
          setQuery("");
          setDone("");
          add.reset();
        }
      }}
    >
      <AdaptiveSheetTrigger className={triggerClassName}>
        <UserPlus aria-hidden="true" size={16} />
        Add friend
      </AdaptiveSheetTrigger>
      <AdaptiveSheetContent>
        <AdaptiveSheetHeader>
          <AdaptiveSheetTitle className="font-display text-xl font-bold max-md:text-left">
            Add a friend
          </AdaptiveSheetTitle>
        </AdaptiveSheetHeader>
        <AdaptiveSheetBody className="grid content-start gap-3 pb-6">
          <form onSubmit={search} className="relative">
            <label htmlFor="add-friend-query" className="sr-only">
              Friend's @handle or email
            </label>
            <input
              id="add-friend-query"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="@handle or email"
              maxLength={254}
              autoComplete="off"
              className="min-h-12 w-full rounded-2xl border border-border/45 bg-surface-container-low pr-12 pl-4 text-sm"
            />
            <button
              type="submit"
              aria-label="Look up"
              disabled={draft.trim().length < 2}
              className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted-foreground disabled:opacity-50"
            >
              <Search aria-hidden="true" size={18} />
            </button>
          </form>
          {lookup.isFetching && (
            <p role="status" className="text-sm text-muted-foreground">
              Looking up {query}…
            </p>
          )}
          {lookup.isError && (
            <p role="alert" className="text-sm text-destructive">
              {lookup.error.message}
            </p>
          )}
          {lookup.data && !lookup.isFetching && (
            <Result
              lookup={lookup.data}
              query={query}
              done={done}
              pending={add.isPending}
              onSend={send}
            />
          )}
          {add.error && (
            <p role="alert" className="text-sm text-destructive">
              {add.error.message}
            </p>
          )}
        </AdaptiveSheetBody>
      </AdaptiveSheetContent>
    </AdaptiveSheet>
  );
}

function Result({
  lookup,
  query,
  done,
  pending,
  onSend,
}: {
  lookup: FriendLookup;
  query: string;
  done: string;
  pending: boolean;
  onSend: () => void;
}) {
  const action = (label: string) =>
    done ? (
      <span className={`${pill} bg-success/15 text-success`}>Sent</span>
    ) : (
      <button
        type="button"
        disabled={pending}
        onClick={onSend}
        className={`${pill} bg-primary text-primary-foreground disabled:opacity-60`}
      >
        {pending ? "Sending…" : label}
      </button>
    );

  const body = (() => {
    switch (lookup.status) {
      case "not_found":
        return <p className={row}>No one on Tabby has the handle {query}.</p>;
      case "self":
        return <p className={row}>That's you.</p>;
      case "email":
        // Whether this email has an account only shows after sending: a request or an invite.
        return (
          <div className={row}>
            <span className="min-w-0 flex-1 break-words">
              {query}
              <span className="block text-xs text-muted-foreground">
                We'll send a friend request, or an invite if they're not on Tabby yet.
              </span>
            </span>
            {action("Send")}
          </div>
        );
      default: {
        const { person } = lookup;
        const trailing =
          lookup.status === "friends" ? (
            <span className={`${pill} bg-surface-container-high`}>Friends</span>
          ) : lookup.status === "requested" ? (
            <span className={`${pill} bg-surface-container-high`}>Request sent</span>
          ) : (
            action(lookup.status === "incoming" ? "Accept request" : "Send request")
          );
        return (
          <div className={row}>
            <InitialsAvatar name={person.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{person.name}</span>
              {lookup.status === "friends" ? (
                <span className="block text-xs text-muted-foreground">
                  You're already friends with {person.name.split(" ")[0]}
                </span>
              ) : (
                person.handle && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {person.handle}
                  </span>
                )
              )}
            </span>
            {trailing}
          </div>
        );
      }
    }
  })();

  return (
    <>
      {body}
      {done && (
        <p role="status" className="text-sm font-semibold text-success">
          {done}
        </p>
      )}
    </>
  );
}
