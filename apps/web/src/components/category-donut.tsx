interface CategoryDonutProps {
  dining: number;
  transit: number;
  staysOther: number;
  className?: string;
}

const RADIUS = 40;
const STROKE = 12;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function CategoryDonut({ dining, transit, staysOther, className }: CategoryDonutProps) {
  const total = dining + transit + staysOther;

  if (total === 0 || !Number.isFinite(total)) {
    return (
      <div className={className} role="img" aria-label="No spending data">
        <svg viewBox="0 0 100 100" className="w-32 h-32">
          <title>Category breakdown - No data</title>
          <circle
            cx="50"
            cy="50"
            r={RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={STROKE}
            opacity="0.1"
          />
        </svg>
        <div className="text-sm text-muted-foreground mt-2">No spending yet</div>
      </div>
    );
  }

  const segments = [
    { label: "Dining & Boba", value: dining, color: "var(--primary)", swatch: "bg-primary" },
    { label: "Transit & Rail", value: transit, color: "var(--success)", swatch: "bg-success" },
    {
      label: "Stays, bills & other",
      value: staysOther,
      color: "var(--color-chart-3)",
      swatch: "bg-chart-3",
    },
  ].map((segment) => ({ ...segment, percent: (segment.value / total) * 100 }));

  let start = 0;
  // Rounding the running total, not each share, keeps the shown percentages adding up to 100.
  let shown = 0;
  const wholePercent = (percent: number) => {
    const before = Math.round(shown);
    shown += percent;
    return Math.round(shown) - before;
  };
  return (
    <div className={className} role="img" aria-label="Category spending breakdown">
      <svg viewBox="0 0 100 100" className="w-32 h-32">
        <title>Category breakdown</title>
        <desc>{segments.map((s) => `${s.label}: ${s.percent.toFixed(1)}%`).join(", ")}</desc>
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          fill="none"
          stroke="var(--surface-container-high)"
          strokeWidth={STROKE}
        />
        {segments.map((s) => {
          const length = (s.percent / 100) * CIRCUMFERENCE;
          // Each arc starts where the previous ended; rotate(-90) puts the first one at 12 o'clock.
          const offset = -start;
          start += length;
          return (
            <circle
              key={s.label}
              cx="50"
              cy="50"
              r={RADIUS}
              fill="none"
              stroke={s.color}
              strokeWidth={STROKE}
              strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
              strokeDashoffset={offset}
              transform="rotate(-90 50 50)"
            />
          );
        })}
      </svg>
      <ul className="grid min-w-48 gap-2 text-sm md:max-lg:gap-3">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-1">
            <span className={`size-3 shrink-0 rounded-full ${s.swatch}`} aria-hidden="true" />
            <span className="flex-1">{s.label}</span>
            <span className="font-mono font-medium tabular-nums">{wholePercent(s.percent)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
