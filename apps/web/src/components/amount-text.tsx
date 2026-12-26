import type { ComponentProps } from "react";

interface AmountTextProps extends ComponentProps<"span"> {
  children: React.ReactNode;
}

export function AmountText({ children, className, ...props }: AmountTextProps) {
  return (
    <span className={`tabular-nums font-mono ${className || ""}`} {...props}>
      {children}
    </span>
  );
}

/** Shrinks a long amount to fit its card (an `@container`) on one line. Characters average at most 0.6em wide. */
export function FittedAmount({ children }: { children: string }) {
  return (
    <span
      className="whitespace-nowrap"
      style={{ fontSize: `min(1em, calc(100cqi / ${children.length * 0.6}))` }}
    >
      {children}
    </span>
  );
}
