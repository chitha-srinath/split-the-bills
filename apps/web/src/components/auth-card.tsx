import { Link } from "@tanstack/react-router";
import { ArrowLeft, ReceiptText, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ModeToggle } from "./mode-toggle";

/** The centered card shared by the Stitch "1a/1b/1c" screens: forgot, reset, and code sign-in. */
export function AuthCard({
  icon: Icon,
  title,
  description,
  children,
  footer,
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col p-4 sm:p-6">
      <header className="flex items-center justify-between">
        <Link
          to="/auth"
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface-container px-4 text-sm font-semibold md:hidden"
        >
          <ArrowLeft aria-hidden="true" size={18} />
          Back
        </Link>
        <Link to="/auth" className="flex items-center gap-2 max-md:hidden">
          <span className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground">
            <ReceiptText aria-hidden="true" size={18} />
          </span>
          <span className="font-display text-xl font-bold">Tabby</span>
        </Link>
        <ModeToggle />
      </header>
      <section className="m-auto w-full max-w-md rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated">
        <span className="mb-4 grid size-14 place-items-center rounded-2xl bg-primary/12 text-primary">
          <Icon aria-hidden="true" size={26} />
        </span>
        <h1 className="font-display text-2xl font-bold tracking-tight">{title}</h1>
        <p className="mt-1 mb-5 text-sm text-muted-foreground">{description}</p>
        {children}
        {footer && (
          <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/40 pt-4 text-xs font-semibold">
            {footer}
          </div>
        )}
      </section>
    </main>
  );
}

export const authFieldClass =
  "mt-1 min-h-11 w-full rounded-2xl border-0 bg-surface-container-low px-4 text-sm font-normal text-foreground focus:ring-2 focus:ring-primary";
export const authLabelClass = "block text-xs font-medium text-muted-foreground";
export const authSubmitClass =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground shadow-card-rest disabled:opacity-60";

/** Auth client calls reject (instead of returning `error`) when the request never reaches the server. */
export const offlineAuthError = () => ({
  error: { message: "Couldn't reach Tabby. Check your connection and try again." },
});
