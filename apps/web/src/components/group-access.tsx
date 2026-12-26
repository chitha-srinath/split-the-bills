import { sameName, type GroupSummary } from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  AdaptiveSheet,
  AdaptiveSheetBody,
  AdaptiveSheetContent,
  AdaptiveSheetDescription,
  AdaptiveSheetHeader,
  AdaptiveSheetTitle,
  AdaptiveSheetTrigger,
} from "@bill-splitter/ui/components/adaptive-sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@bill-splitter/ui/components/dropdown-menu";
import { Info, LogOut, MoreHorizontal, UserPlus } from "lucide-react";
import { useState } from "react";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { friendsQueryOptions, useLinkGroupMember, useUnlinkGroupMember } from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { InitialsAvatar } from "./initials-avatar";

const field =
  "min-h-11 w-full min-w-0 rounded-2xl border border-input bg-surface-container-low px-3 text-sm font-normal text-foreground";

/** Owner view: gives friends access to this group, as a new or existing member, and takes it away. */
export function AddMemberSheet({ group }: { group: GroupSummary }) {
  const { data: session } = authClient.useSession();
  const { isSelf } = useSelfAliases();
  const [open, setOpen] = useState(false);
  const [friendId, setFriendId] = useState("");
  // null until the user picks; "" means a new member.
  const [pickedName, setPickedName] = useState<string | null>(null);
  const friends = useQuery(friendsQueryOptions(open ? session?.user?.id : undefined));
  const link = useLinkGroupMember();
  const unlink = useUnlinkGroupMember();
  const links = group.memberLinks ?? [];
  const available = (friends.data?.friends ?? []).filter(
    (friend) => !links.some((l) => l.userId === friend.userId),
  );
  // Names already tied to an account can't stand for this friend.
  const isTaken = (name: string) => isSelf(name) || links.some((l) => sameName(l.name, name));
  const freeMembers = group.members.filter((name) => !isTaken(name));
  const friend = available.find((f) => f.userId === friendId);
  const memberName =
    pickedName ?? freeMembers.find((name) => friend && sameName(name, friend.name)) ?? "";

  function reset() {
    setFriendId("");
    setPickedName(null);
    link.reset();
    unlink.reset();
  }

  return (
    <AdaptiveSheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <AdaptiveSheetTrigger
        aria-label="Add friend to group"
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-full bg-surface-container-high text-sm font-semibold lg:min-h-10 lg:px-4"
      >
        <UserPlus size={18} aria-hidden="true" />
        <span className="max-lg:hidden">Add friend</span>
      </AdaptiveSheetTrigger>
      <AdaptiveSheetContent>
        <AdaptiveSheetHeader>
          <AdaptiveSheetTitle>Add a friend to {group.name}</AdaptiveSheetTitle>
          <AdaptiveSheetDescription>
            They can see every bill in this group and add their own.
          </AdaptiveSheetDescription>
        </AdaptiveSheetHeader>
        <AdaptiveSheetBody className="pb-6">
          {friends.isError ? (
            <p role="alert" className="text-sm text-destructive">
              Could not load your friends: {friends.error.message}
            </p>
          ) : !friends.data ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading your friends…
            </p>
          ) : available.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {friends.data.friends.length ? "All your friends are in this group. " : ""}
              <Link to="/friends" className="font-semibold text-primary underline">
                Add friends
              </Link>{" "}
              to share this group with them.
            </p>
          ) : (
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!friend || link.isPending) return;
                const newName = isTaken(friend.name)
                  ? `${friend.name} (${friend.handle ?? friend.userId})`
                  : friend.name;
                link.mutate(
                  { groupId: group.id, userId: friend.userId, name: memberName || newName },
                  { onSuccess: () => setOpen(false) },
                );
              }}
            >
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                Friend
                <select
                  value={friendId}
                  onChange={(event) => {
                    setFriendId(event.target.value);
                    setPickedName(null);
                  }}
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
              </label>
              {friend && freeMembers.length > 0 && (
                <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                  Who are they in this group?
                  <select
                    value={memberName}
                    onChange={(event) => setPickedName(event.target.value)}
                    className={field}
                  >
                    <option value="">A new member</option>
                    {freeMembers.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                disabled={!friend || link.isPending}
                className="min-h-11 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {link.isPending ? "Adding…" : "Add to group"}
              </button>
              {link.error && (
                <p role="alert" className="text-sm text-destructive">
                  {link.error.message}
                </p>
              )}
            </form>
          )}
          {links.length > 0 && (
            <section className="mt-6 space-y-2">
              <h3 className="font-display text-base font-semibold">Friends in this group</h3>
              <ul className="space-y-2">
                {links.map((member) => (
                  <li
                    key={member.userId}
                    className="flex items-center gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-3"
                  >
                    <InitialsAvatar
                      name={member.name}
                      photo={friends.data?.friends.find((f) => f.userId === member.userId)?.avatar}
                      className="size-9 text-xs"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                      {member.name}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove from group: ${member.name}`}
                      disabled={unlink.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remove ${member.name} from ${group.name}? They'll be notified and lose access to its bills, and you take over any they added. Their name stays on the bills.`,
                          )
                        )
                          unlink.mutate({ groupId: group.id, userId: member.userId });
                      }}
                      className="min-h-11 shrink-0 rounded-full border border-destructive px-3 text-xs font-semibold text-destructive disabled:opacity-50"
                    >
                      Remove from group
                    </button>
                  </li>
                ))}
              </ul>
              {unlink.error && (
                <p role="alert" className="text-sm text-destructive">
                  {unlink.error.message}
                </p>
              )}
            </section>
          )}
        </AdaptiveSheetBody>
      </AdaptiveSheetContent>
    </AdaptiveSheet>
  );
}

/** Member view: who runs the group. */
export function SharedGroupBanner({ group }: { group: GroupSummary }) {
  return (
    <p className="flex items-center gap-2 rounded-2xl border border-border/40 bg-surface-container-low px-3 py-2 text-sm text-muted-foreground">
      <Info size={18} aria-hidden="true" className="shrink-0" />
      <span>
        {group.ownerName ?? "A friend"} manages this group. You can add bills and change the ones
        you added.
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
            variant="destructive"
            className="min-h-11 gap-2"
            onClick={() => {
              if (
                !session ||
                !confirm(
                  `Leave ${group.name}? You'll lose access to its bills, and ${group.ownerName ?? "the group's owner"} takes over any you added.`,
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
        <p role="alert" className="max-w-48 text-right text-xs text-destructive">
          {leave.error.message}
        </p>
      )}
    </div>
  );
}
