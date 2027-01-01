import { useQueryClient } from "@tanstack/react-query";
import { ApiError, useSettleBill, type SettleBillVariables } from "../lib/api-client";
import { dismissToast, showToast } from "../lib/toast";

/** Marks a share as paid (with Undo) or unpaid, and says how it went in the toast. */
export function useSettle() {
  const client = useQueryClient();
  const mutation = useSettleBill();
  const settle = (share: SettleBillVariables) => {
    // An error from an earlier try stays until dismissed.
    dismissToast();
    // mutateAsync: Undo must still report after the user has left the page it was settled on.
    void mutation.mutateAsync(share).then(
      () => {
        if (share.settled)
          showToast("Marked as paid", {
            label: "Undo",
            onClick: () => settle({ ...share, settled: false }),
          });
      },
      (error: Error) => {
        const title = share.settled ? "Settle failed" : "Undo failed";
        if (error instanceof ApiError && error.status < 500) {
          // The bill was edited or deleted elsewhere: show it as it is now. Retrying can't help.
          for (const queryKey of [["bills"], ["groups"]])
            void client.invalidateQueries({ queryKey });
          return showToast(error.message, undefined, title);
        }
        showToast(
          `Could not ${share.settled ? "settle" : "reopen"} this bill. Check your connection.`,
          { label: "Retry", onClick: () => settle(share) },
          title,
        );
      },
    );
  };
  return { settle, settling: mutation.isPending };
}
