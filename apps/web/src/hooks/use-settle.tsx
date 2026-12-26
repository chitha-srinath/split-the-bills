import { useQueryClient } from "@tanstack/react-query";
import { ErrorToast } from "../components/state-views";
import { ApiError, useSettleBill, type SettleBillVariables } from "../lib/api-client";
import { dismissToast, showToast } from "../lib/toast";

/** Marks a share as paid (with Undo) or unpaid. Render `errorToast` on the page that uses it. */
export function useSettle() {
  const client = useQueryClient();
  const mutation = useSettleBill();
  const isRefusal = (error: unknown) => error instanceof ApiError && error.status < 500;
  const settle = (share: SettleBillVariables) =>
    mutation.mutate(share, {
      onSuccess: () => {
        if (share.settled)
          showToast("Marked as paid", {
            label: "Undo",
            onClick: () => settle({ ...share, settled: false }),
          });
      },
      onError: (error) => {
        // An earlier "Marked as paid" sits in the same spot and would hide the error.
        dismissToast();
        // The bill was edited or deleted elsewhere: show it as it is now.
        if (isRefusal(error))
          for (const queryKey of [["bills"], ["groups"]])
            void client.invalidateQueries({ queryKey });
      },
    });
  const { error, variables } = mutation;
  const refused = isRefusal(error);
  return {
    settle,
    settling: mutation.isPending,
    errorToast: error && (
      <ErrorToast
        title={variables?.settled ? "Settle failed" : "Undo failed"}
        message={
          refused
            ? error.message
            : `Could not ${variables?.settled ? "settle" : "reopen"} this bill. Check your connection.`
        }
        // Sending the same thing again would be refused again.
        onRetry={refused ? undefined : () => variables && settle(variables)}
        onDismiss={() => mutation.reset()}
      />
    ),
  };
}
