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
  "flex min-h-14 items-center gap-2 rounded-3xl border border-border/40 bg-surface-container-low p-3 text-sm";
const pill = "shrink-0 rounded-full px-3 py-2 text-xs font-medium";

/** Stitch "Add a Friend": a dialog on wide screens, a bottom sheet on phones. */
export function AddFriendSheet({
  triggerClassName = "inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-card-rest",
  initialQuery = "",
  showIcon = true,
}: {
  triggerClassName?: string;
  /** Stitch's empty-state button is text only. */
  showIcon?: boolean;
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
        {showIcon && <UserPlus aria-hidden="true" size={16} />}
        Add friend
      </AdaptiveSheetTrigger>
      <AdaptiveSheetContent side="center">
        <AdaptiveSheetHeader>
          <AdaptiveSheetTitle className="font-display text-xl font-bold max-md:text-left">
            Add a friend
          </AdaptiveSheetTitle>
        </AdaptiveSheetHeader>
        <AdaptiveSheetBody className="grid content-start gap-3 pb-6">
          {/* Stitch shows no submit button; a small inset one keeps lookup discoverable without Enter. */}
          <form onSubmit={search} className="relative">
            <label htmlFor="add-friend-query" className="sr-only">
              Friend's @handle or email
            </label>
            <Search
              aria-hidden="true"
              size={18}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
            />
            <input
              id="add-friend-query"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="@handle or email"
              maxLength={254}
              autoComplete="off"
              enterKeyHint="search"
              className="min-h-12 w-full rounded-2xl border border-border/45 bg-surface-container-low pr-24 pl-10 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
            />
            <button
              type="submit"
              className="absolute top-1/2 right-1.5 min-h-9 -translate-y-1/2 rounded-xl px-3 text-sm font-semibold text-primary hover:bg-surface-container-high focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
            >
              Look up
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
        className={`${pill} bg-primary text-primary-foreground shadow-card-rest disabled:opacity-60`}
      >
        {pending ? "Sending…" : label}
      </button>
    );

  const body = (() => {
    switch (lookup.status) {
      case "not_found":
        return <p className={row}>No one on Splinzu has the handle {query}.</p>;
      case "self":
        return <p className={row}>That's you.</p>;
      case "email":
        // Whether this email has an account only shows after sending: a request or an invite.
        return (
          <div className={row}>
            <span className="min-w-0 flex-1 break-words">
              {query}
              <span className="block text-xs text-muted-foreground">
                We'll send a friend request, or an invite if they're not on Splinzu yet.
              </span>
            </span>
            {action("Send")}
          </div>
        );
      default: {
        const { person } = lookup;
        if (lookup.status === "friends")
          return (
            <div className={row}>
              <span className="min-w-0 flex-1 text-muted-foreground">
                You're already friends with {person.name.split(" ")[0]}
              </span>
              <span className={`${pill} bg-surface-container-highest text-muted-foreground`}>
                Friends
              </span>
            </div>
          );
        const trailing =
          lookup.status === "requested" ? (
            <span className={`${pill} bg-surface-container-high`}>Request sent</span>
          ) : (
            action(lookup.status === "incoming" ? "Accept request" : "Send request")
          );
        return (
          <div className={row}>
            <InitialsAvatar name={person.name} className="size-10 text-xs" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-base font-semibold">
                {person.name}
              </span>
              {person.handle && (
                <span className="block truncate text-xs text-muted-foreground">
                  {person.handle}
                </span>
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
