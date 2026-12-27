import { useQueryClient } from "@tanstack/react-query";
import { useSettleBill, type SettleBillVariables } from "../lib/api";
import { ApiError } from "../lib/http";
import { showToast } from "../lib/toast";

/** Marks a share as paid (with Undo) or unpaid, and says how it went in the toast. */
export function useSettle() {
  const client = useQueryClient();
  const mutation = useSettleBill();
  const settle = (share: SettleBillVariables) =>
    // mutateAsync: Undo must still report when the bill's row has already left the screen.
    void mutation.mutateAsync(share).then(
      () => {
        if (share.settled)
          showToast("Marked as paid", {
            label: "Undo",
            onClick: () => settle({ ...share, settled: false }),
          });
      },
      (error: Error) => {
        if (error instanceof ApiError && error.status < 500) {
          // The bill was edited or deleted elsewhere: show it as it is now. Retrying can't help.
          for (const queryKey of [["bills"], ["groups"]])
            void client.invalidateQueries({ queryKey });
          return showToast(error.message, undefined, true);
        }
        showToast(
          `Could not ${share.settled ? "settle" : "reopen"} this bill. Check your connection.`,
          { label: "Retry", onClick: () => settle(share) },
          true,
        );
      },
    );
  return { settle, settling: mutation.isPending };
}
