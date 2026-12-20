import type { GroupSummary } from "@bill-splitter/core";
import { useNavigate } from "@tanstack/react-router";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@bill-splitter/ui/components/dropdown-menu";
import { Info, LogOut, MoreHorizontal } from "lucide-react";
import { useUnlinkGroupMember } from "../lib/api-client";
import { authClient } from "../lib/auth-client";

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
