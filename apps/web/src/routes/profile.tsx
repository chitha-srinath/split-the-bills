import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, CreditCard, LogOut, Moon, QrCode, Sun, Wallet } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  SUPPORTED_CURRENCIES,
  updateProfileSchema,
  type Bill,
  type ProfileResponse,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@bill-splitter/ui/components/dialog";
import { isSupportedCurrency, useCurrency } from "../hooks/use-currency";
import { billsQueryOptions, profileQueryOptions, useUpdateProfile } from "../lib/api-client";
import { authClient } from "../lib/auth-client";
import { QrCodeSvg } from "../lib/qr";
import { useThemeStore } from "../stores/theme-store";

export const Route = createFileRoute("/profile")({ component: ProfilePage });

export function profileInitials(
  identity: Pick<ProfileResponse, "name" | "email" | "handle">,
): string {
  const nameParts = identity.name?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (nameParts.length > 0) {
    return nameParts
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }
  const cleanHandle = identity.handle?.trim().replace(/^@+/, "");
  return (identity.email?.trim()[0] ?? cleanHandle?.[0] ?? "S").toUpperCase();
}

export function normalizeProfileHandle(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
}

/** Full public link for a bill's share token, or null when the token is missing. */
export function shareLinkForToken(
  shareToken: string | null | undefined,
  origin: string,
): string | null {
  const token = shareToken?.trim();
  return token ? `${origin}/shared/${encodeURIComponent(token)}` : null;
}

export function ProfilePage() {
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const queryClient = useQueryClient();
  const query = useQuery({ ...profileQueryOptions(session?.user?.id) });
  const updateProfile = useUpdateProfile();
  const { setCurrency, hydrateDefaultCurrency } = useCurrency();
  const { theme, setTheme } = useThemeStore();

  const [handle, setHandle] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState<SupportedCurrencyCode>("USD");
  const [autoSplitTaxTip, setAutoSplitTaxTip] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!query.data) return;
    setHandle(query.data.handle ?? "");
    setDefaultCurrency(query.data.defaultCurrency);
    setAutoSplitTaxTip(query.data.autoSplitTaxTip);
    hydrateDefaultCurrency(query.data.defaultCurrency);
  }, [query.data, hydrateDefaultCurrency]);

  if (sessionPending) {
    return (
      <main aria-busy="true" aria-label="Loading profile" className="mx-auto max-w-3xl p-6">
        Loading profile…
      </main>
    );
  }

  if (!session?.user?.id) {
    return (
      <main role="status" className="mx-auto max-w-3xl rounded-3xl border bg-card p-6 text-center">
        <h1 className="text-2xl font-black">User Profile &amp; Settings</h1>
        <p className="mt-2 text-muted-foreground">Sign in to manage your Splitly profile.</p>
      </main>
    );
  }

  if (query.isPending) {
    return (
      <main aria-busy="true" aria-label="Loading profile" className="mx-auto max-w-3xl p-6">
        Loading profile…
      </main>
    );
  }

  if (query.isError || !query.data) {
    return (
      <main
        role="alert"
        className="mx-auto max-w-3xl rounded-3xl bg-destructive/10 p-6 text-destructive"
      >
        We couldn’t load your profile.
      </main>
    );
  }

  const profile: ProfileResponse = query.data;
  const cachedBills = queryClient.getQueryData<Bill[]>(billsQueryOptions(session.user.id).queryKey);
  const cachedShareToken = cachedBills?.find(
    (bill) => typeof bill.shareToken === "string" && bill.shareToken.trim().length > 0,
  )?.shareToken;
  const shareTarget = shareLinkForToken(cachedShareToken, window.location.origin);

  function save(event: FormEvent) {
    event.preventDefault();
    setSavedMessage(null);
    setErrorMessage(null);

    const payload = {
      handle: normalizeProfileHandle(handle),
      defaultCurrency,
      autoSplitTaxTip,
    };

    const parsed = updateProfileSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(
        "Handle must be 2–30 letters, numbers, or underscores (optionally starting with @).",
      );
      return;
    }

    updateProfile.mutate(parsed.data, {
      onSuccess: (updated) => {
        const nextCurrency =
          updated?.defaultCurrency ?? parsed.data.defaultCurrency ?? defaultCurrency;
        setCurrency(nextCurrency);
        setSavedMessage("Profile saved");
      },
      onError: (error) => {
        setErrorMessage(error instanceof Error ? error.message : "Could not save profile");
      },
    });
  }

  async function copyShareLink() {
    if (!shareTarget) return;
    try {
      await navigator.clipboard.writeText(shareTarget);
      setCopiedLink(true);
    } catch {
      // Clipboard access can be denied in restricted environments.
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-3xl font-black tracking-tight">Profile &amp; Settings</h1>
        <p className="mt-1 hidden text-muted-foreground lg:block">
          Manage your @handle, payout rails, and appearance
        </p>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[5fr_7fr] lg:grid-rows-[auto_1fr]">
        <section className="flex flex-wrap items-center gap-4 rounded-3xl bg-card p-5 shadow-sm lg:flex-col lg:items-start lg:p-7">
          <span
            aria-hidden="true"
            className="grid size-16 shrink-0 place-items-center rounded-full bg-primary text-xl font-black text-primary-foreground"
          >
            {profileInitials(profile)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-black">
              {profile.name ?? profile.handle ?? "Splitly member"}
            </h1>
            <p className="font-mono text-sm">
              {[profile.handle, profile.defaultCurrency].filter(Boolean).join(" · ")}
            </p>
            <p className="truncate text-muted-foreground">{profile.email ?? "Email unavailable"}</p>
          </div>

          {shareTarget && (
            <Dialog>
              <DialogTrigger className="flex min-h-11 items-center justify-between gap-3 rounded-full bg-secondary p-4 text-left font-semibold">
                <span>Share bill QR</span>
                <QrCode className="size-4 text-primary" aria-hidden="true" />
              </DialogTrigger>
              <DialogContent>
                <DialogTitle>Share a split</DialogTitle>
                <DialogDescription>Anyone with this link can view the bill.</DialogDescription>
                <QrCodeSvg value={shareTarget} className="mx-auto" />
                <code className="block truncate rounded-lg bg-muted px-3 py-2 text-center text-xs">
                  {shareTarget}
                </code>
                <button
                  type="button"
                  onClick={() => void copyShareLink()}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold"
                >
                  {copiedLink ? (
                    <>
                      <Check className="size-4" aria-hidden="true" />
                      <span>Copied link</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-4" aria-hidden="true" />
                      <span>Copy link</span>
                    </>
                  )}
                </button>
              </DialogContent>
            </Dialog>
          )}
        </section>
        <div className="space-y-5 lg:col-start-2 lg:row-span-2">
          <section className="grid grid-cols-2 gap-3" aria-label="Payout rails">
            <h2 className="col-span-2 text-xl font-bold">Payout rails</h2>

            {(
              [
                { name: "Apple Pay", Icon: CreditCard },
                { name: "Wise", Icon: Wallet },
              ] as const
            ).map(({ name, Icon }) => (
              <button
                key={name}
                type="button"
                disabled
                aria-disabled="true"
                className="flex min-h-11 flex-wrap items-center justify-between gap-1 rounded-2xl bg-card p-3 text-left opacity-70"
              >
                <span className="flex items-center gap-2 font-bold">
                  <Icon className="size-4" aria-hidden="true" />
                  {name}
                </span>
                <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                  Coming soon
                </span>
              </button>
            ))}
          </section>
          <section className="grid gap-3" aria-label="Preferences">
            <h2 className="text-xl font-bold">Preferences</h2>
            <button
              type="button"
              aria-pressed={theme === "dark"}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="flex min-h-11 items-center justify-between rounded-2xl border bg-card p-4 text-left font-semibold"
            >
              <span>
                Dark appearance <span className="sr-only">theme</span>
              </span>
              <span className="ml-auto mr-2 capitalize text-muted-foreground">{theme}</span>
              {theme === "dark" ? (
                <Moon className="size-4 text-primary" aria-hidden="true" />
              ) : (
                <Sun className="size-4 text-primary" aria-hidden="true" />
              )}
            </button>

            <form onSubmit={save} className="bento-card space-y-5 rounded-3xl bg-card p-5">
              <label className="grid gap-2 font-semibold">
                <span>@handle</span>
                <input
                  name="handle"
                  value={handle}
                  onChange={(event) => setHandle(event.target.value)}
                  placeholder="@alex"
                  className="min-h-11 rounded-xl border bg-background px-3"
                />
              </label>

              <label className="grid gap-2 font-semibold">
                <span>Default currency</span>
                <select
                  name="defaultCurrency"
                  value={defaultCurrency}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (isSupportedCurrency(value)) {
                      setDefaultCurrency(value);
                    }
                  }}
                  className="min-h-11 rounded-xl border bg-background px-3"
                >
                  {Object.values(SUPPORTED_CURRENCIES).map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.code} · {item.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex min-h-11 items-center gap-3 font-medium">
                <input
                  type="checkbox"
                  checked={autoSplitTaxTip}
                  onChange={(event) => setAutoSplitTaxTip(event.target.checked)}
                />
                <span>Automatically split tax and tip</span>
              </label>

              <button
                type="submit"
                disabled={updateProfile.isPending}
                className="min-h-11 rounded-full bg-primary px-5 font-bold text-primary-foreground disabled:opacity-60"
              >
                {updateProfile.isPending ? "Saving…" : "Save profile"}
              </button>

              {errorMessage && (
                <p role="alert" className="text-sm font-semibold text-destructive">
                  {errorMessage}
                </p>
              )}
              {savedMessage && (
                <p role="status" className="text-sm font-semibold text-primary">
                  {savedMessage}
                </p>
              )}
            </form>
          </section>
        </div>
        <button
          type="button"
          onClick={() => void authClient.signOut()}
          className="order-last inline-flex w-fit min-h-11 lg:col-start-1 lg:row-start-2 items-center gap-2 rounded-full border px-5 font-bold"
        >
          <LogOut className="size-4" aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </main>
  );
}
