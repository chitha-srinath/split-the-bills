interface CategoryDonutProps {
  dining: number;
  transit: number;
  staysOther: number;
  className?: string;
}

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
            r="40"
            fill="none"
            stroke="currentColor"
            strokeWidth="20"
            opacity="0.1"
          />
        </svg>
        <div className="text-sm text-muted-foreground mt-2">No spending yet</div>
      </div>
    );
  }

  const diningPercent = (dining / total) * 100;
  const transitPercent = (transit / total) * 100;
  const staysPercent = (staysOther / total) * 100;

  const radius = 40;
  const circumference = 2 * Math.PI * radius;

  const diningLength = (diningPercent / 100) * circumference;
  const transitLength = (transitPercent / 100) * circumference;
  const staysLength = (staysPercent / 100) * circumference;

  return (
    <div className={className} role="img" aria-label="Category spending breakdown">
      <svg viewBox="0 0 100 100" className="w-32 h-32">
        <title>Category breakdown</title>
        <desc>
          Dining: {diningPercent.toFixed(1)}%, Transit: {transitPercent.toFixed(1)}%, Stays/Other:{" "}
          {staysPercent.toFixed(1)}%
        </desc>
        {/* Dining segment */}
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="20"
          strokeDasharray={`${diningLength} ${circumference - diningLength}`}
          strokeDashoffset={circumference / 4}
          transform="rotate(-90 50 50)"
        />
        {/* Transit segment */}
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="hsl(var(--accent))"
          strokeWidth="20"
          strokeDasharray={`${transitLength} ${circumference - transitLength}`}
          strokeDashoffset={circumference / 4 - diningLength}
          transform="rotate(-90 50 50)"
        />
        {/* Stays/Other segment */}
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="hsl(var(--muted))"
          strokeWidth="20"
          strokeDasharray={`${staysLength} ${circumference - staysLength}`}
          strokeDashoffset={circumference / 4 - diningLength - transitLength}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="flex flex-col gap-1 mt-2 text-sm">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-primary" />
          <span>Dining: {diningPercent.toFixed(1)}%</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-accent" />
          <span>Transit: {transitPercent.toFixed(1)}%</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-sm bg-muted" />
          <span>Stays/Other: {staysPercent.toFixed(1)}%</span>
        </div>
      </div>
    </div>
  );
}
