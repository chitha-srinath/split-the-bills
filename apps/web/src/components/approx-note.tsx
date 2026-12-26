import type { GroupSummary } from "@bill-splitter/core";

/** Currencies still owed in groups with an open balance: settled bills add nothing to a total. */
export const openCurrencies = (groups: readonly GroupSummary[]) =>
  groups
    .filter((group) => group.netBalanceDisplay !== 0)
    .flatMap((group) => group.transfers.map((transfer) => transfer.currency));

/** Says a total mixes currencies: those are converted at fixed rates (REFERENCE_FX_RATES), not today's. */
export function ApproxNote({
  currencies,
  currency,
  className = "text-xs",
}: {
  /** Currencies of the amounts that make up the total. */
  currencies: readonly (string | undefined)[];
  /** The currency the total is shown in. */
  currency: string;
  className?: string;
}) {
  if (currencies.every((code) => !code || code === currency)) return null;
  return <p className={className}>Totals are approx.: other currencies use fixed rates.</p>;
}
