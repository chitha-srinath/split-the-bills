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
  back = { to: "/auth", label: "Back to login" },
}: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Where the phone/tablet back pill goes; the label shows from tablet up, phones read "Back". */
  back?: { to: "/auth" | "/forgot-password"; label: string };
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 p-4 md:max-w-3xl md:p-6 lg:max-w-5xl lg:gap-3 lg:py-4">
      <header className="flex items-center justify-between gap-3">
        <Link
          to={back.to}
          aria-label={back.label}
          className="inline-flex min-h-11 items-center gap-1 rounded-full bg-surface-container px-3 text-xs font-medium lg:hidden"
        >
          <ArrowLeft aria-hidden="true" size={18} />
          <span className="md:hidden">Back</span>
          <span className="max-md:hidden">{back.label}</span>
        </Link>
        <Link to="/auth" className="flex items-center gap-2 max-lg:hidden">
          <span className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground">
            <ReceiptText aria-hidden="true" size={18} />
          </span>
          <span className="font-display text-xl font-bold">Tabby</span>
        </Link>
        <ModeToggle />
      </header>
      <section className="m-auto flex w-full flex-col gap-4 rounded-3xl border border-border/45 bg-card p-6 shadow-card-elevated md:max-w-lg lg:max-w-md">
        <span className="grid size-14 place-items-center rounded-2xl bg-surface-variant text-primary">
          <Icon aria-hidden="true" size={28} />
        </span>
        <div className="space-y-1">
          <h1 className="font-display text-2xl leading-[30px] font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        {children}
        {footer && (
          <div className="flex items-center justify-between gap-2 border-t border-border/30 pt-1 text-xs font-medium md:pt-2">
            {footer}
          </div>
        )}
      </section>
    </main>
  );
}

export const authFieldClass =
  "mt-1 min-h-11 w-full rounded-2xl border-0 bg-surface-container-low px-4 text-sm font-normal text-foreground focus:ring-2 focus:ring-primary lg:min-h-9 lg:px-3";
export const authLabelClass = "block text-xs font-medium text-muted-foreground";
export const authSubmitClass =
  "inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-semibold text-primary-foreground shadow-card-rest disabled:opacity-60 lg:min-h-9";

/** Auth client calls reject (instead of returning `error`) when the request never reaches the server. */
export const offlineAuthError = () => ({
  error: { message: "Couldn't reach Tabby. Check your connection and try again." },
});

/** The green confirmation strip the 1a/1b screens show once the email is sent or the password is saved. */
export const authSuccessBannerClass =
  "flex items-center justify-between gap-2 rounded-3xl border border-success/30 bg-success/15 p-3 text-xs font-medium text-success";
