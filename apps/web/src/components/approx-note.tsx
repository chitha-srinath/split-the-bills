/** Says a total mixes currencies: those are converted at fixed rates (REFERENCE_FX_RATES), not today's. */
export function ApproxNote({
  currencies,
  currency,
  className = "text-xs",
}: {
  currencies: readonly (string | undefined)[];
  /** The currency the total is shown in. */
  currency: string;
  className?: string;
}) {
  if (currencies.every((code) => !code || code === currency)) return null;
  return <p className={className}>Totals are approx.: other currencies use fixed rates.</p>;
}
