import { describeUserAgent } from "@bill-splitter/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, Smartphone, Tablet } from "lucide-react";
import { authClient } from "../lib/auth-client";
import { reportUnauthorized } from "../lib/http";
import { offlineAuthError } from "./auth-card";

const deviceIcon = (userAgent?: string | null) =>
  /iPad|Tablet/.test(userAgent ?? "")
    ? Tablet
    : /iPhone|Android.*Mobile|Mobile Safari/.test(userAgent ?? "")
      ? Smartphone
      : Laptop;

function failWith(error: { message?: string; status?: number }, fallback: string): never {
  reportUnauthorized(error.status);
  throw new Error(error.message ?? fallback);
}

/** Stitch "Active sessions": every signed-in browser, with sign-out per device or for all others. */
export function ActiveSessions({ currentToken }: { currentToken: string }) {
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => {
      const result = await authClient.listSessions().catch(offlineAuthError);
      if (result.error) return failWith(result.error, "Couldn't load sessions");
      return result.data;
    },
  });
  const revoke = useMutation({
    mutationFn: async (token: string | null) => {
      const result = await (
        token ? authClient.revokeSession({ token }) : authClient.revokeOtherSessions()
      ).catch(offlineAuthError);
      if (result.error) failWith(result.error, "Couldn't sign out");
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["sessions"] }),
  });
  const list = [...(sessions.data ?? [])].sort(
    (a, b) =>
      Number(b.token === currentToken) - Number(a.token === currentToken) ||
      new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );

  return (
    <section id="sessions" className="grid gap-3 lg:gap-2" aria-label="Active sessions">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold">Active sessions</h2>
        {list.length > 1 && (
          <button
            type="button"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(null)}
            aria-label="Sign out all other devices"
            className="text-xs font-medium text-destructive disabled:opacity-60"
          >
            <span className="md:hidden">Sign out others</span>
            <span className="max-md:hidden">Sign out all other devices</span>
          </button>
        )}
      </div>
      <div className="grid gap-3 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest">
        {sessions.isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
        {sessions.isError && (
          <p role="alert" className="text-sm text-destructive">
            {sessions.error.message}
          </p>
        )}
        {list.map((item) => {
          const current = item.token === currentToken;
          const Icon = deviceIcon(item.userAgent);
          return (
            <div
              key={item.id}
              className="flex items-center gap-2 border-border/30 [&:not(:first-child)]:border-t [&:not(:first-child)]:pt-2"
            >
              <Icon
                aria-hidden="true"
                size={20}
                className={`shrink-0 ${current ? "text-primary" : "text-muted-foreground"}`}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {describeUserAgent(item.userAgent)}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {current
                    ? "Active now"
                    : `Last active ${new Date(item.updatedAt).toLocaleDateString()}`}
                </p>
              </div>
              {current ? (
                <span className="shrink-0 rounded-full bg-success/15 px-2 py-1 text-xs font-medium text-success md:px-3">
                  Current
                </span>
              ) : (
                <button
                  type="button"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(item.token)}
                  aria-label={`Sign out ${describeUserAgent(item.userAgent)}`}
                  className="shrink-0 rounded-full bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive disabled:opacity-60 md:px-3"
                >
                  Sign out
                </button>
              )}
            </div>
          );
        })}
      </div>
      {revoke.isError && (
        <p role="alert" className="text-sm text-destructive">
          {revoke.error.message}
        </p>
      )}
    </section>
  );
}
