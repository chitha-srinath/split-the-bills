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
