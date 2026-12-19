import type { GroupSummary } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@bill-splitter/ui/components/dropdown-menu";
import { Info, LogOut, MoreHorizontal, X } from "lucide-react";
import { useState } from "react";
import {
  friendsQueryOptions,
  useLinkGroupMember,
  useUnlinkGroupMember,
} from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { InitialsAvatar } from "./initials-avatar";

const NEW_MEMBER = "";
const field =
  "min-h-11 min-w-0 flex-1 rounded-2xl border border-border/45 bg-card px-3 text-sm shadow-card-rest";

/** Owner view: which friends can see this group, and linking a friend to a member name. */
export function GroupAccess({ group }: { group: GroupSummary }) {
  const { data: session } = authClient.useSession();
  const friends = useQuery(friendsQueryOptions(session?.user?.id));
  const link = useLinkGroupMember();
  const unlink = useUnlinkGroupMember();
  const links = group.memberLinks ?? [];
  const linkedIds = new Set(links.map((l) => l.userId));
  const available = (friends.data?.friends ?? []).filter(
    (f) => !linkedIds.has(f.userId),
  );
  const linkedNames = new Set(links.map((l) => l.name));
  const unlinkedMembers = group.members.filter(
    (name) => !linkedNames.has(name),
  );
  const [friendId, setFriendId] = useState("");
  const [asName, setAsName] = useState(NEW_MEMBER);
  const chosen = available.find((f) => f.userId === friendId);

  return (
    <section className="space-y-2">
      <h2 className="font-display text-xl font-bold">Friends with access</h2>
      {links.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Only you can see this group. Add a friend to let them view its bills
          and balances.
        </p>
      )}
      {links.map((member) => (
        <div
          key={member.userId}
          className="flex items-center gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-3 shadow-card-rest"
        >
          <InitialsAvatar name={member.name} className="size-9 text-xs" />
          <span className="flex-1 font-display font-semibold">
            {member.name}
          </span>
          <button
            aria-label={`Remove ${member.name}'s access`}
            title={`Remove ${member.name}'s access`}
            disabled={unlink.isPending}
            onClick={() =>
              unlink.mutate({ groupId: group.id, userId: member.userId })
            }
            className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-surface-container"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
      {available.length > 0 ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!chosen) return;
            link.mutate(
              {
                groupId: group.id,
                userId: chosen.userId,
                name: asName || chosen.name,
              },
              { onSuccess: () => (setFriendId(""), setAsName(NEW_MEMBER)) },
            );
          }}
        >
          <select
            aria-label="Friend to add"
            value={friendId}
            onChange={(e) => setFriendId(e.target.value)}
            className={field}
          >
            <option value="">Choose a friend…</option>
            {available.map((f) => (
              <option key={f.userId} value={f.userId}>
                {f.name}
                {f.handle ? ` (${f.handle})` : ""}
              </option>
            ))}
          </select>
          {unlinkedMembers.length > 0 && (
            <select
              aria-label="Member name in this group's bills"
              value={asName}
              onChange={(e) => setAsName(e.target.value)}
              className={field}
            >
              <option value={NEW_MEMBER}>as a new member</option>
              {unlinkedMembers.map((name) => (
                <option key={name} value={name}>
                  as “{name}”
                </option>
              ))}
            </select>
          )}
          <button
            disabled={!chosen || link.isPending}
            className="min-h-11 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            Add
          </button>
        </form>
      ) : (
        friends.data && (
          <p className="text-sm text-muted-foreground">
            <Link
              to="/friends"
              className="font-semibold text-primary underline"
            >
              Add friends
            </Link>{" "}
            to share this group with them.
          </p>
        )
      )}
      {(link.error ?? unlink.error) && (
        <p role="alert" className="text-sm text-destructive">
          {(link.error ?? unlink.error)!.message}
        </p>
      )}
    </section>
  );
}

/** Member view: who runs the group. */
export function SharedGroupBanner({ group }: { group: GroupSummary }) {
  return (
    <p className="flex items-center gap-2 rounded-2xl border border-border/40 bg-surface-container-low px-3 py-2 text-sm text-muted-foreground">
      <Info size={18} aria-hidden="true" className="shrink-0" />
      <span>
        {group.ownerName ?? "A friend"} manages this group. You can view bills
        and balances.
      </span>
    </p>
  );
}

/** Member view: the ⋯ menu with "Leave group". */
export function LeaveGroupMenu({ group }: { group: GroupSummary }) {
  const { data: session } = authClient.useSession();
  const leave = useUnlinkGroupMember();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col items-end">
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Group options"
          className="grid size-11 place-items-center rounded-full bg-surface-container"
        >
          <MoreHorizontal size={18} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            disabled={leave.isPending || !session}
            className="min-h-11 gap-2 text-destructive"
            onClick={() => {
              if (
                !session ||
                !confirm(
                  `Leave ${group.name}? You'll lose access to its bills.`,
                )
              )
                return;
              // mutateAsync, not mutate's onSuccess: the refetch after leaving 404s this group and
              // unmounts the menu, which would drop a per-call onSuccess before it navigates.
              leave
                .mutateAsync({ groupId: group.id, userId: session.user.id })
                .then(() => navigate({ to: "/groups" }))
                .catch(() => {}); // the error renders from leave.error below
            }}
          >
            <LogOut size={16} aria-hidden="true" />
            Leave group
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {leave.error && (
        <p
          role="alert"
          className="max-w-48 text-right text-xs text-destructive"
        >
          {leave.error.message}
        </p>
      )}
    </div>
  );
}
