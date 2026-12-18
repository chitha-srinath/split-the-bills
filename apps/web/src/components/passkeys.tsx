import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fingerprint, Plus, X } from "lucide-react";
import { authClient } from "../lib/auth-client";
import { describeUserAgent } from "@bill-splitter/core";

const KEY = ["passkeys"] as const;

/** True where the browser can create a passkey (Face ID, Touch ID, Windows Hello, a security key). */
export const passkeysSupported = () =>
  typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";

async function unwrap<T>(result: Promise<{ data: T | null; error: { message?: string } | null }>) {
  const { data, error } = await result;
  if (error) throw new Error(error.message ?? "Something went wrong");
  return data as T;
}

/** Profile "Face ID & passkeys": set up "Log in with Face ID" for this account, or remove it. */
export function Passkeys() {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => unwrap(authClient.passkey.listUserPasskeys()),
  });
  const refresh = () => client.invalidateQueries({ queryKey: KEY });
  const add = useMutation({
    mutationFn: () =>
      unwrap(authClient.passkey.addPasskey({ name: describeUserAgent(navigator.userAgent) })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrap(authClient.passkey.deletePasskey({ id })),
    onSuccess: refresh,
  });
  if (!passkeysSupported()) return null;
  const error = add.error ?? remove.error ?? list.error;
  return (
    <section className="grid gap-3 lg:gap-2" aria-labelledby="passkeys-title">
      <h2 id="passkeys-title" className="font-display text-base font-semibold">
        Face ID &amp; passkeys
      </h2>
      <div className="grid gap-2 rounded-3xl border border-border/40 bg-surface-container-low p-4 shadow-card-rest">
        {list.data?.length ? (
          list.data.map((key) => (
            <div key={key.id} className="flex min-h-11 items-center gap-3">
              <Fingerprint size={18} aria-hidden="true" className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {key.name || "Passkey"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  Added {new Date(key.createdAt).toLocaleDateString()}
                </span>
              </span>
              <button
                type="button"
                aria-label={`Remove ${key.name || "passkey"}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(key.id)}
                className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-surface-container"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">
            Log in with Face ID, Touch ID or your device's screen lock instead of a password.
          </p>
        )}
        <button
          type="button"
          disabled={add.isPending}
          onClick={() => add.mutate()}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-surface-container-high px-4 text-sm font-semibold disabled:opacity-60"
        >
          <Plus size={16} aria-hidden="true" />
          {add.isPending ? "Waiting for your device…" : "Set up Face ID on this device"}
        </button>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.message}
          </p>
        )}
      </div>
    </section>
  );
}
