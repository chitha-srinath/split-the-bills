import { describeUserAgent } from "@bill-splitter/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, Smartphone, Tablet } from "lucide-react";
import { authClient } from "../lib/auth-client";

const deviceIcon = (userAgent?: string | null) =>
  /iPad|Tablet/.test(userAgent ?? "")
    ? Tablet
    : /iPhone|Android.*Mobile|Mobile Safari/.test(userAgent ?? "")
      ? Smartphone
      : Laptop;

/** Stitch "Active sessions": every signed-in browser, with sign-out per device or for all others. */
export function ActiveSessions({ currentToken }: { currentToken: string }) {
  const client = useQueryClient();
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => {
      const result = await authClient.listSessions();
      if (result.error) throw new Error(result.error.message ?? "Couldn't load sessions");
      return result.data;
    },
  });
  const revoke = useMutation({
    mutationFn: async (token: string | null) => {
      const result = token
        ? await authClient.revokeSession({ token })
        : await authClient.revokeOtherSessions();
      if (result.error) throw new Error(result.error.message ?? "Couldn't sign out");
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
            className="text-xs font-semibold text-destructive disabled:opacity-60"
          >
            Sign out all other devices
          </button>
        )}
      </div>
      <div className="divide-y divide-border/40 rounded-3xl border border-border/40 bg-surface-container-low px-4 shadow-card-rest">
        {sessions.isPending && <p className="py-4 text-sm text-muted-foreground">Loading…</p>}
        {sessions.isError && (
          <p role="alert" className="py-4 text-sm text-destructive">
            {sessions.error.message}
          </p>
        )}
        {list.map((item) => {
          const current = item.token === currentToken;
          const Icon = deviceIcon(item.userAgent);
          return (
            <div key={item.id} className="flex items-center gap-3 py-3">
              <Icon aria-hidden="true" size={20} className="shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {describeUserAgent(item.userAgent)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {current
                    ? "Active now"
                    : `Last active ${new Date(item.updatedAt).toLocaleDateString()}`}
                </p>
              </div>
              {current ? (
                <span className="rounded-full bg-success/15 px-3 py-1 text-xs font-semibold text-success">
                  Current
                </span>
              ) : (
                <button
                  type="button"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(item.token)}
                  aria-label={`Sign out ${describeUserAgent(item.userAgent)}`}
                  className="rounded-full bg-destructive/10 px-3 py-1 text-xs font-semibold text-destructive disabled:opacity-60"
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
