import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleAlert, CircleCheck, CloudOff, Lock, RefreshCw, WifiOff, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { dismissToast, useToastStore } from "../lib/toast";

/** One shimmering placeholder block. */
export function Bone({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`shimmer-box ${className}`} />;
}

/** Announces the loading state once; the bones inside are decorative. */
export function LoadingState({ label, children }: { label: string; children: ReactNode }) {
  return (
    <main role="status" aria-busy="true" className="mx-auto max-w-5xl space-y-6 pb-24 md:space-y-4">
      <span className="sr-only">{label}</span>
      {children}
    </main>
  );
}

export function GroupCardSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-3xl border border-border/30 bg-surface-container-low p-3 md:p-4">
      <div className="flex items-center justify-between">
        <Bone className="h-5 w-14 rounded-full" />
        <Bone className="size-5 rounded-full" />
      </div>
      <div className="space-y-1">
        <Bone className="h-5 w-28 max-w-full rounded-md" />
        <Bone className="h-4 w-20 rounded-md" />
      </div>
      <div className="flex -space-x-1">
        <Bone className="size-7 rounded-full ring-2 ring-surface-container-low" />
        <Bone className="size-7 rounded-full ring-2 ring-surface-container-low" />
      </div>
    </div>
  );
}

export function GroupGridSkeleton({ count, className }: { count: number; className: string }) {
  return (
    <div className={`grid grid-cols-2 gap-3 ${className}`}>
      {Array.from({ length: count }, (_, index) => (
        <GroupCardSkeleton key={index} />
      ))}
    </div>
  );
}

/** Full-width failure card: says what failed and offers the one fix the user has. */
export function ErrorState({
  title,
  onRetry,
  retrying,
}: {
  title: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <section
      role="alert"
      className="mx-auto flex max-w-5xl flex-col items-center gap-3 rounded-3xl border border-destructive/35 bg-card p-6 text-center shadow-card-rest"
    >
      <span className="grid size-14 place-items-center rounded-2xl bg-destructive/10 text-destructive md:size-16">
        <CloudOff aria-hidden="true" className="size-7 md:size-8" />
      </span>
      <div className="max-w-xs space-y-1 md:max-w-md">
        <h1 className="font-display text-xl font-bold">{title}</h1>
        <p className="text-sm text-muted-foreground">
          Check your connection and try again. Nothing you saved was lost.
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className="inline-flex min-h-11 items-center gap-1 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground disabled:opacity-60"
      >
        <RefreshCw size={18} aria-hidden="true" className={retrying ? "animate-spin" : ""} />
        {retrying ? "Retrying…" : "Try again"}
      </button>
    </section>
  );
}

/** Empty screen as an invitation to act: icon, what is missing, and the actions that fill it. */
export function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: ReactNode;
  title: string;
  body: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex min-h-[50dvh] flex-col items-center justify-center gap-4 rounded-3xl border border-border/40 bg-card p-6 text-center shadow-card-rest">
      <span className="grid size-16 place-items-center rounded-2xl bg-surface-container-high text-primary">
        {icon}
      </span>
      <div className="max-w-xs space-y-1 md:max-w-md">
        <h2 className="font-display text-xl font-bold">{title}</h2>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
      <div className="flex w-full max-w-sm flex-col gap-2 sm:flex-row sm:justify-center">
        {children}
      </div>
    </section>
  );
}

/** For a 404: trying again won't help, so it offers the way back instead of a retry. */
export function NoAccess({ title, body }: { title: string; body: string }) {
  return (
    <div role="alert" className="mx-auto max-w-5xl">
      <EmptyState icon={<Lock size={32} aria-hidden="true" />} title={title} body={body}>
        <Link
          to="/groups"
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground"
        >
          All groups
        </Link>
      </EmptyState>
    </div>
  );
}

export function GroupNoAccess() {
  return (
    <NoAccess
      title="Can't open this group"
      body="You no longer have access to this group, or it doesn't exist."
    />
  );
}

/**
 * Stitch toasts sit on the inverse surface. The `dark` class scopes dark-theme tokens onto the toast,
 * so in light mode it is a dark card with the light-on-dark error/success/primary tints.
 */
const TOAST =
  "dark fixed inset-x-4 bottom-24 z-40 mx-auto flex max-w-xl items-center gap-2 rounded-3xl border-l-4 bg-surface-container-highest p-3 text-foreground shadow-card-elevated md:inset-x-auto md:top-6 md:right-6 md:bottom-auto md:w-80 lg:w-96";

/** Floating error toast: above the dock on mobile, top-right once the side rail replaces the dock. */
export function ErrorToast({
  title,
  message,
  onRetry,
  onDismiss,
}: {
  title?: string;
  message: string;
  /** Left out when trying again can't help. */
  onRetry?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div role="alert" className={`${TOAST} border-destructive`}>
      <CircleAlert size={20} aria-hidden="true" className="shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        {title && <p className="hidden text-xs font-medium md:block">{title}</p>}
        <p className="text-sm">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-9 shrink-0 rounded-full px-2 text-xs font-medium text-primary underline-offset-2 hover:underline"
        >
          Retry
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="grid size-9 shrink-0 place-items-center rounded-full opacity-80 hover:opacity-100"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Stitch "Offline mode" and "Balances synced" toasts. Offline lasts until the connection returns;
 * then everything is refetched and a success toast confirms it.
 */
export function ConnectionToasts() {
  const client = useQueryClient();
  const [offline, setOffline] = useState(() => !navigator.onLine);
  const [synced, setSynced] = useState<number | null>(null);
  useEffect(() => {
    const goOffline = () => {
      setSynced(null);
      setOffline(true);
    };
    const goOnline = () => {
      setOffline(false);
      void client.refetchQueries({ type: "active" }).then(() => {
        const groups = client.getQueriesData<unknown[]>({ queryKey: ["groups", "list"] });
        setSynced(
          Math.max(0, ...groups.map(([, data]) => (Array.isArray(data) ? data.length : 0))),
        );
      });
    };
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, [client]);
  useEffect(() => {
    if (synced === null) return;
    const timer = setTimeout(() => setSynced(null), 4000);
    return () => clearTimeout(timer);
  }, [synced]);
  if (offline)
    return (
      <div role="status" className={`${TOAST} border-warning`}>
        <WifiOff size={20} aria-hidden="true" className="shrink-0 text-warning" />
        <p className="flex-1 text-sm">
          Offline mode · nothing can be saved until you&apos;re back online
        </p>
        <button
          type="button"
          onClick={() => setOffline(false)}
          aria-label="Dismiss"
          className="grid size-9 shrink-0 place-items-center rounded-full opacity-80 hover:opacity-100"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    );
  if (synced !== null)
    return (
      <div role="status" className={`${TOAST} border-success`}>
        <CircleCheck size={20} aria-hidden="true" className="shrink-0 text-success" />
        <p className="flex-1 text-sm">
          {synced > 0
            ? `Balances synced across ${synced} ${synced === 1 ? "group" : "groups"}`
            : "Back online · balances synced"}
        </p>
        <button
          type="button"
          onClick={() => setSynced(null)}
          aria-label="Dismiss"
          className="grid size-9 shrink-0 place-items-center rounded-full opacity-80 hover:opacity-100"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    );
  return null;
}

/**
 * Success toast for completed actions (group created, bill saved…); hides itself after 3s, or 8s with
 * an action to press. An error stays until it is dismissed.
 */
export function Toasts() {
  const toast = useToastStore((state) => state.toast);
  useEffect(() => {
    if (!toast || toast.errorTitle) return;
    const timer = setTimeout(dismissToast, toast.action ? 8000 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  if (!toast) return null;
  const { action } = toast;
  const act =
    action &&
    (() => {
      action.onClick();
      dismissToast();
    });
  if (toast.errorTitle)
    return (
      <ErrorToast
        title={toast.errorTitle}
        message={toast.message}
        onRetry={act}
        onDismiss={dismissToast}
      />
    );
  return (
    <div role="status" className={`${TOAST} border-success`}>
      <CircleCheck size={20} aria-hidden="true" className="shrink-0 text-success" />
      <p className="flex-1 text-sm">{toast.message}</p>
      {action && (
        <button
          type="button"
          onClick={act}
          className="min-h-9 shrink-0 rounded-full px-2 text-xs font-medium text-primary underline-offset-2 hover:underline"
        >
          {action.label}
        </button>
      )}
      <button
        type="button"
        onClick={dismissToast}
        aria-label="Dismiss"
        className="grid size-9 shrink-0 place-items-center rounded-full opacity-80 hover:opacity-100"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
